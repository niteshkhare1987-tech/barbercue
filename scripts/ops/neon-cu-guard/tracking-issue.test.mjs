import test from "node:test";
import assert from "node:assert/strict";
import { ISSUE_FULL_AT, reportedToday, trackingIssue } from "./lib.mjs";

const REPO = "owner/repo";
const NOW = new Date("2026-12-25T03:30:00Z"); // 09:00 IST
const quiet = () => {};

/** GitHub as it really answers: comments oldest first (sort and direction ignored), `since`, 100 a page, 403 when full. */
function github(issues, { failPatch = false } = {}) {
  const calls = [];
  const gh = async (method, path, body) => {
    calls.push({ method, path, body });
    const url = new URL(path, "https://api.github.com");
    const n = Number(url.pathname.split("/")[5]);
    const issue = issues.find((i) => i.number === n);
    const view = (i) => ({ number: i.number, comments: i.list.length, ...(i.pull_request ? { pull_request: {} } : {}) });
    if (method === "GET" && !n) return issues.filter((i) => i.state === "open").sort((a, b) => b.number - a.number).map(view);
    if (method === "GET") {
      const size = Math.min(100, Number(url.searchParams.get("per_page") || 30));
      const page = Number(url.searchParams.get("page") || 1);
      const since = new Date(url.searchParams.get("since") || 0);
      return issue.list.filter((c) => new Date(c.updated_at || c.created_at) >= since).slice((page - 1) * size, page * size);
    }
    if (method === "PATCH") {
      if (failPatch) throw new Error("GitHub PATCH -> 403");
      return view(Object.assign(issue, body));
    }
    const created = { number: Math.max(0, ...issues.map((i) => i.number)) + 1, state: "open", list: [], ...body };
    issues.push(created);
    return view(created);
  };
  return { gh, calls, issues, posted: () => calls.filter((c) => c.method === "POST") };
}
const comment = (created_at, body = "### 🟢 Daily Neon usage", more = {}) => ({ created_at, body, ...more });
const many = (n, created_at = "2026-12-01T00:00:00Z", body = "old") => Array.from({ length: n }, () => comment(created_at, body));
const open = (number, list, more = {}) => ({ number, state: "open", list, ...more });

test("today's report is found behind thousands of older comments", async () => {
  const g = github([open(421, [...many(2300), comment("2026-12-25T03:00:00Z")])]);
  assert.equal(await reportedToday(g.gh, REPO, NOW), true);
  assert.equal(g.calls.length, 2); // one list of issues, one page of comments
});

test("the day is the IST day: 00:00 IST is 18:30 UTC", async () => {
  const at = (created_at) => reportedToday(github([open(1, [comment(created_at)])]).gh, REPO, NOW);
  assert.equal(await at("2026-12-24T18:29:59Z"), false); // 23:59 IST on 24 Dec
  assert.equal(await at("2026-12-24T18:30:00Z"), true);
});

test("alerts, and old reports that were edited today, are not today's report", async () => {
  const list = [comment("2026-12-24T03:00:00Z", undefined, { updated_at: "2026-12-25T02:00:00Z" }), comment("2026-12-25T02:30:00Z", "### ⚠️ Automatic switch FAILED")];
  assert.equal(await reportedToday(github([open(1, list)]).gh, REPO, NOW), false);
});

test("today's report is found behind more than 100 messages of today", async () => {
  const list = [...many(150, "2026-12-25T01:00:00Z", "alert"), comment("2026-12-25T02:00:00Z")];
  assert.equal(await reportedToday(github([open(1, list)]).gh, REPO, NOW), true);
  assert.equal(await reportedToday(github([open(1, list.slice(0, 100))]).gh, REPO, NOW), false);
});

test("asking for today's report changes nothing on GitHub", async () => {
  for (const issues of [[], [open(421, many(2500))]]) {
    const g = github(issues);
    assert.equal(await reportedToday(g.gh, REPO, NOW), false);
    assert.ok(g.calls.every((c) => c.method === "GET"));
  }
});

test("the newest open issue is used while it has room", async () => {
  const g = github([open(421, many(ISSUE_FULL_AT - 1)), open(300, many(3))]);
  assert.equal(await trackingIssue(g.gh, REPO, quiet), 421);
  assert.ok(g.calls.every((c) => c.method === "GET"));
});

test("a full issue is replaced by a new one and closed", async () => {
  const g = github([open(421, many(ISSUE_FULL_AT))]);
  const n = await trackingIssue(g.gh, REPO, quiet);
  assert.equal(n, 422);
  const [{ body }] = g.posted();
  assert.deepEqual(body.labels, ["neon-cu-guard"]);
  assert.deepEqual(body.assignees, ["owner"]);
  assert.match(body.body, /Continues #421/);
  assert.deepEqual(g.issues.map((i) => [i.number, i.state]), [[421, "closed"], [422, "open"]]);
  assert.equal(await trackingIssue(g.gh, REPO, quiet), 422); // the next run stays there
  assert.equal(g.posted().length, 1);
});

test("the first issue is created when there is none", async () => {
  const g = github([]);
  assert.equal(await trackingIssue(g.gh, REPO, quiet), 1);
  assert.doesNotMatch(g.posted()[0].body.body, /Continues/);
});

test("when the full issue cannot be closed, the report still goes to the new one, and the next run closes it", async () => {
  const issues = [open(421, many(2500))];
  const logged = [];
  assert.equal(await trackingIssue(github(issues, { failPatch: true }).gh, REPO, (...a) => logged.push(a.join(" "))), 422);
  assert.match(logged[0], /#421/);
  assert.equal(await trackingIssue(github(issues).gh, REPO, quiet), 422);
  assert.equal(issues[0].state, "closed");
});

test("a pull request with the label is not a tracking issue", async () => {
  const g = github([open(500, [], { pull_request: {} }), open(421, many(3))]);
  assert.equal(await trackingIssue(g.gh, REPO, quiet), 421);
});
