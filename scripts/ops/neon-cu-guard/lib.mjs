// Pure decision logic for the Neon CU guard (no network, no secrets) - unit-tested in lib.test.mjs.
// Owner directive 15 Nov 2026: watch Neon compute (CU-hours) every day and, when the live project
// passes 90% of its monthly allowance, move production to the other FastQue project between
// 00:00 and 06:00 IST - safely, unattended. Owner (24 Nov): window widened to 00:00-06:00 IST because
// GitHub runs scheduled jobs hours late and skips most of them; and if the allowance would run out
// before the next window could be used, switch at once (urgent) instead of waiting.

export const QUOTA_CU_HOURS = 100; // Neon Free plan, per project per billing period
export const SWITCH_AT = 0.9; // owner threshold
export const TARGET_MAX_START = 0.5; // never switch onto a project that is already half used
export const IST_OFFSET_MIN = 330;
export const WINDOW_START_MIN = 0; // 00:00 IST
export const WINDOW_LAST_START_MIN = 5 * 60 + 30; // a switch must START by 05:30 IST to end before 06:00
// GitHub may skip a whole night of scheduled runs: plan as if the next usable window is a day later.
export const MISSED_NIGHT_HOURS = 24;
// Outside the window, switch immediately when the allowance would run out within this many hours
// of the next window opening (late or skipped runs would otherwise let production stop).
export const URGENT_MARGIN_HOURS = 6;
export const GUARD_DB_PREFIX = "fq_guard_";
export const AUTO_PROJECT_PREFIX = "FastQue Prod Auto "; // projects the guard itself created
export const MAX_PROJECTS = 100; // Neon Free plan

/** Minutes since IST midnight for a UTC Date. */
export function istMinutes(now) {
  const m = now.getUTCHours() * 60 + now.getUTCMinutes() + IST_OFFSET_MIN;
  return ((m % 1440) + 1440) % 1440;
}

/** "YYYY-MM-DD" of the IST calendar day for a UTC Date. */
export function istDay(now) {
  return new Date(now.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);
}

export function inSwitchWindow(now) {
  const m = istMinutes(now);
  return m >= WINDOW_START_MIN && m < WINDOW_LAST_START_MIN;
}

/** Hours from `now` until the next window START (00:00 IST); 0 while inside the window. */
export function hoursUntilNextWindowStart(now) {
  if (inSwitchWindow(now)) return 0;
  const m = istMinutes(now);
  return ((WINDOW_START_MIN - m + 1440) % 1440) / 60;
}

/** Hours from `now` until the end of the NEXT day's switch window (tomorrow 05:30 IST or later). */
export function hoursUntilNextWindowEnd(now) {
  const m = istMinutes(now);
  let minutes = WINDOW_LAST_START_MIN - m;
  if (minutes <= 0) minutes += 1440; // already past today's window end
  if (inSwitchWindow(now)) minutes += 1440; // switching now; the next chance is tomorrow
  return minutes / 60;
}

/**
 * Usage snapshot from a Neon project object (GET /projects/{id}).project.
 * compute_time_seconds = CU-seconds this billing period; consumption_period_start = period start.
 */
export function usageOf(project, now, quota = QUOTA_CU_HOURS) {
  const cuSeconds = Number(project.compute_time_seconds);
  if (!Number.isFinite(cuSeconds) || cuSeconds < 0) throw new Error(`project ${project.id}: compute_time_seconds missing`);
  const start = new Date(project.consumption_period_start);
  if (Number.isNaN(start.getTime())) throw new Error(`project ${project.id}: consumption_period_start missing`);
  const next = nextPeriodStart(start, project.quota_reset_at);
  const cuHours = cuSeconds / 3600;
  const hoursElapsed = Math.max(1, (now.getTime() - start.getTime()) / 3_600_000);
  return {
    id: project.id,
    name: project.name,
    cuHours,
    pct: cuHours / quota,
    burnPerHour: cuHours / hoursElapsed,
    periodStart: start.toISOString(),
    resetAt: next.toISOString(),
    hoursToReset: Math.max(0, (next.getTime() - now.getTime()) / 3_600_000),
  };
}

function nextPeriodStart(start, quotaResetAt) {
  const r = quotaResetAt ? new Date(quotaResetAt) : null;
  if (r && !Number.isNaN(r.getTime()) && r > start) return r;
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
}

/**
 * Decide what to do. `active` is the live project's usage, `other` the standby project's usage.
 * Returns { action: 'ok' | 'warn' | 'switch' | 'wait-window' | 'blocked', reasons: string[] }.
 */
/** The standby with the most headroom (lowest usage), or null when there is none. */
export function pickStandby(candidates) {
  return [...candidates].sort((a, b) => a.pct - b.pct)[0] || null;
}

/** Name for a project the guard creates, e.g. "FastQue Prod Auto 2026-11-21". */
export function autoProjectName(now) {
  return AUTO_PROJECT_PREFIX + istDay(now);
}

/**
 * `other` = best standby (may be null). When no standby has headroom (< 50% used) the switch
 * targets a NEW project ("target: 'new'") if `allowNewProject`, else it is blocked.
 */
export function decide({ active, other, now, autoswitch, quota = QUOTA_CU_HOURS, allowNewProject = true }) {
  const reasons = [];
  const horizon = hoursUntilNextWindowEnd(now) + MISSED_NIGHT_HOURS;
  const projectedNextWindow = active.cuHours + active.burnPerHour * horizon;
  const hoursToRunOut = active.burnPerHour > 0 ? (quota * 0.98 - active.cuHours) / active.burnPerHour : Infinity;
  const projectedAtReset = active.cuHours + active.burnPerHour * active.hoursToReset;
  const overThreshold = active.pct >= SWITCH_AT;
  const wouldRunOut = projectedNextWindow >= quota * 0.98;
  if (!overThreshold && !wouldRunOut) {
    const warn = active.pct >= 0.75;
    if (warn) reasons.push(`live project at ${(active.pct * 100).toFixed(1)}% - not yet at ${SWITCH_AT * 100}%`);
    return { action: warn ? "warn" : "ok", reasons, projectedNextWindow, projectedAtReset };
  }
  if (projectedAtReset < quota * 0.97) {
    reasons.push(`over threshold but the allowance resets at ${active.resetAt} before it can run out (projected ${projectedAtReset.toFixed(1)} CU-h)`);
    return { action: "warn", reasons, projectedNextWindow, projectedAtReset };
  }
  reasons.push(overThreshold
    ? `live project at ${(active.pct * 100).toFixed(1)}% (>= ${SWITCH_AT * 100}%)`
    : `live project would reach ${projectedNextWindow.toFixed(1)} CU-h before the next window ends`);
  let target = "existing";
  if (!other || other.pct >= TARGET_MAX_START) {
    reasons.push(other
      ? `standby project ${other.name} is already ${(other.pct * 100).toFixed(1)}% used and has not reset`
      : "no standby project is available");
    if (!allowNewProject) return { action: "blocked", target: null, reasons, projectedNextWindow, projectedAtReset };
    target = "new";
    reasons.push("a NEW Neon project will be created for the switch");
  }
  // A short-lived standby is still better than running out: switch, but say so loudly.
  const otherAtReset = target === "existing" ? other.cuHours + active.burnPerHour * other.hoursToReset : 0;
  if (target === "existing" && otherAtReset >= quota * SWITCH_AT) {
    reasons.push(`WARNING: at this burn rate ${other.name} also passes ${SWITCH_AT * 100}% before its reset (projected ${otherAtReset.toFixed(1)} CU-h) - cut usage or upgrade the Neon plan`);
  }
  const urgent = !inSwitchWindow(now) && hoursToRunOut <= hoursUntilNextWindowStart(now) + URGENT_MARGIN_HOURS;
  if (!inSwitchWindow(now) && !urgent) {
    reasons.push("outside 00:00-05:30 IST - will switch in the next window");
    return { action: "wait-window", target, reasons, projectedNextWindow, projectedAtReset };
  }
  if (urgent) reasons.push(`URGENT: the allowance would run out in about ${Math.max(0, hoursToRunOut).toFixed(1)} h, before the next window can be used - switching now, outside the night window`);
  if (!autoswitch) {
    reasons.push("auto-switch is OFF (repository variable NEON_GUARD_AUTOSWITCH != on) - alert only");
    return { action: "blocked", target, reasons, projectedNextWindow, projectedAtReset };
  }
  return { action: "switch", target, urgent, reasons, projectedNextWindow, projectedAtReset };
}

/** New target database name, e.g. fq_guard_202611152045 (UTC). */
export function newDatabaseName(now) {
  const s = now.toISOString().replace(/[-:T]/g, "").slice(0, 12);
  return GUARD_DB_PREFIX + s;
}

/**
 * Old guard-made copies to delete in one project: keep the live one and the newest other guard
 * copy (one previous backup); delete older guard copies. NEVER returns a name without the
 * fq_guard_ prefix, the live database, or anything when the live name is unknown.
 */
export function cleanupPlan(databaseNames, liveName) {
  if (!liveName) return [];
  const guard = databaseNames.filter((n) => /^fq_guard_\d{12}$/.test(n) && n !== liveName).sort().reverse();
  return guard.slice(1);
}

/**
 * host / endpoint / database / user from a postgres URL (no password returned). The backend reads through Neon's
 * connection pooler ("ep-x-pooler"), which is the same compute as "ep-x", so both give the endpoint id "ep-x".
 */
export function describeDbUrl(url) {
  const m = /^postgres(?:ql)?:\/\/([^:@/]*)(?::[^@/]*)?@([^/:?]+)(?::\d+)?\/([^?]*)/.exec(String(url || ""));
  if (!m) return null;
  const host = m[2];
  return { user: decodeURIComponent(m[1]), host, endpoint: host.split(".")[0].replace(/-pooler$/, ""), database: decodeURIComponent(m[3]) };
}

/** Prisma-ready DIRECT URL with sslmode=require (Neon connection_uri may carry other params). */
export function prismaUrl(uri) {
  const u = new URL(uri);
  if (u.hostname.split(".")[0].endsWith("-pooler")) throw new Error("refusing a pooled host");
  u.search = "?sslmode=require";
  return u.toString();
}

/** One-line markdown summary row. */
export function usageRow(u, live) {
  return `| ${live ? "**LIVE** " : ""}${u.name} | ${u.cuHours.toFixed(2)} | ${(u.pct * 100).toFixed(1)}% | ${(u.burnPerHour * 24).toFixed(2)} | ${u.resetAt.slice(0, 10)} |`;
}

// ---- Quiet the source database after the freeze (14 Dec 2026 fix) -------------------------------
// The backend is stopped, but Neon's pooler (pgbouncer) keeps its idle server connections open for minutes,
// so "zero client sessions" never happened and every switch attempt rolled back after a 3-minute wait while the
// site showed the maintenance screen. Real in-flight work (active / idle in transaction) must still finish
// by itself; connections that are plain idle cannot be used by anyone any more, so they are closed.
export const SESSION_FILTER = "datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend' and coalesce(usename,'') <> 'cloud_admin'";
export const COUNT_ALL_SQL = `select count(*) from pg_stat_activity where ${SESSION_FILTER}`;
export const COUNT_BUSY_SQL = `select count(*) from pg_stat_activity where ${SESSION_FILTER} and state <> 'idle'`;
export const TERMINATE_IDLE_SQL = `select count(*) from (select pg_terminate_backend(pid) from pg_stat_activity where ${SESSION_FILTER} and state = 'idle') t`;

/** sql(query) -> string; sleep(ms). Throws unless the database ends with zero client sessions. */
export async function quiesceSessions(sql, sleep, { busyTries = 18, busyWaitMs = 10000, settleTries = 6, settleWaitMs = 5000 } = {}) {
  let busy = -1;
  for (let i = 0; i < busyTries; i++) {
    busy = Number(await sql(COUNT_BUSY_SQL));
    if (busy === 0) break;
    await sleep(busyWaitMs);
  }
  if (busy !== 0) throw new Error(`source still has ${busy} busy client session(s) (active or in a transaction) after the freeze`);
  let ended = 0;
  let left = -1;
  for (let j = 0; j < settleTries; j++) {
    ended += Number(await sql(TERMINATE_IDLE_SQL));
    left = Number(await sql(COUNT_ALL_SQL));
    if (left === 0) break;
    await sleep(settleWaitMs);
  }
  if (left !== 0) throw new Error(`source still has ${left} client session(s) after the freeze`);
  return { endedIdle: ended };
}

// ---- Tracking issue (reports and alerts) --------------------------------------------------------
// `gh(method, path, body)` is the GitHub API call, passed in so that these are testable without a network.
export const ISSUE_LABEL = "neon-cu-guard";
// GitHub refuses comment number 2501 on an issue (403). Issue #421 got there on 23 Dec 2026.
export const ISSUE_FULL_AT = 2400;

/** Open tracking issues, newest first. The endpoint also returns pull requests; those are left out. */
async function openIssues(gh, repo) {
  const found = await gh("GET", `/repos/${repo}/issues?state=open&labels=${ISSUE_LABEL}&sort=created&direction=desc&per_page=100`);
  return found.filter((i) => !i.pull_request);
}

/**
 * Number of the issue to post in: the newest open one, or a new one when there is none or it is nearly
 * full. Full issues are closed after their successor exists; if closing fails, the report still goes out.
 */
export async function trackingIssue(gh, repo, log) {
  const open = await openIssues(gh, repo);
  let current = open[0];
  if (!current || current.comments >= ISSUE_FULL_AT) {
    current = await gh("POST", `/repos/${repo}/issues`, {
      title: "Neon CU guard - daily usage and automatic database switches",
      body: "Automated report from `.github/workflows/neon-cu-guard.yml`. Daily Neon compute usage, warnings, and every automatic switch (or refusal) are posted here."
        + (current ? `\n\nContinues #${current.number}, which has reached GitHub's limit of 2500 comments.` : ""),
      labels: [ISSUE_LABEL], assignees: [repo.split("/")[0]],
    });
  }
  for (const full of open.filter((i) => i.number !== current.number && i.comments >= ISSUE_FULL_AT)) {
    try {
      await gh("PATCH", `/repos/${repo}/issues/${full.number}`, { state: "closed" });
    } catch (e) {
      log(`could not close the full issue #${full.number}:`, e.message);
    }
  }
  return current.number;
}

/**
 * True when the daily report of this IST day is already in the newest open issue. GitHub ignores sort and
 * direction for the comments of one issue (oldest first, always), so today's are asked for with `since`.
 */
export async function reportedToday(gh, repo, now) {
  const [issue] = await openIssues(gh, repo);
  if (!issue) return false;
  const today = istDay(now);
  const since = new Date(`${today}T00:00:00+05:30`).toISOString();
  for (let page = 1; ; page++) {
    const comments = await gh("GET", `/repos/${repo}/issues/${issue.number}/comments?since=${since}&per_page=100&page=${page}`);
    // `since` looks at the last change, so an old comment that was edited today comes back too.
    if (comments.some((c) => istDay(new Date(c.created_at)) === today && /Daily Neon usage/.test(c.body || ""))) return true;
    if (comments.length < 100) return false;
  }
}
