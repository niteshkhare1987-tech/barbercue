"""Push call results to the FastQue Employee CRM (POST crm/partner-agent/results on the FastQue backend).

Each attempt with a business or final provider outcome is sent once per outcome; a later change (for example a
booked demo followed by an opt-out) is sent again and the backend updates the same CRM rows. Opt-outs are also sent
as suppressions so the CRM closes every lead with that number. Fixture identifiers (demo:...) are never sent.
"""
import hashlib
import json
import os
from urllib.error import HTTPError, URLError
from urllib.parse import urlparse
from urllib.request import Request, build_opener

from .provider import NoRedirect
from .store import now, stamp, write

BATCH = 100
SUPPRESSION_BATCH = 500
HANDOFF_REASONS = {"pricing", "human_requested", "owner_unavailable", "no_slot", "activation_help", "other"}
SKIP_OUTCOMES = {"", "unplaced"}


def _ensure_tables(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS crm_pushed (
          attempt_id TEXT PRIMARY KEY REFERENCES attempts, signature TEXT NOT NULL, at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS crm_pushed_blocks (phone TEXT PRIMARY KEY, at TEXT NOT NULL);
    """)


def lead_key(identity):
    return hashlib.sha256(identity.encode()).hexdigest()[:32]


def _iso(value):
    return value or None


def pending(db):
    """Results and suppressions the CRM has not seen yet, as (results, suppressions, signatures)."""
    _ensure_tables(db)
    rows = db.execute("""
        SELECT a.*,l.identity,l.name,l.city,l.area,l.address,l.rep AS lead_rep,
          s.starts AS demo_starts,s.rep AS demo_rep,
          (SELECT group_concat(src.kind || ':' || src.source_id,' | ') FROM sources src WHERE src.lead_id=l.id) AS srcs
        FROM attempts a JOIN leads l ON l.id=a.lead_id LEFT JOIN slots s ON s.attempt_id=a.id
        LEFT JOIN crm_pushed p ON p.attempt_id=a.id
        WHERE a.outcome NOT IN ('','unplaced') AND a.phone LIKE '+91%'
          AND (p.signature IS NULL OR p.signature <> a.outcome || '|' || a.detail)
        ORDER BY a.created""").fetchall()
    results, signatures = [], {}
    for r in rows:
        outcome = r["outcome"]
        if outcome == "booked" and not r["demo_starts"]:
            continue  # the slot was released (e.g. by an opt-out being applied); the next state will be sent
        results.append({
            "attemptId": r["id"],
            "lead": {"key": lead_key(r["identity"]), "name": r["name"][:200], "city": r["city"][:80],
                     "area": r["area"][:120], "address": r["address"][:300], "phone": r["phone"],
                     "rep": (r["lead_rep"] or "")[:120], "sources": (r["srcs"] or "")[:500]},
            "campaign": r["campaign"][:80],
            "outcome": outcome,
            "role": r["role"] if r["role"] in {"owner", "manager", "staff", "unknown"} else "unknown",
            "calledAt": _iso(r["created"]),
            "durationSeconds": r["seconds"],
            "demo": {"startsAt": _iso(r["demo_starts"]), "rep": r["demo_rep"]} if outcome == "booked" else None,
            "callbackAt": _iso(r["detail"]) if outcome == "callback" else None,
            "handoffReason": (r["detail"] if r["detail"] in HANDOFF_REASONS else None) if outcome == "handoff" else None,
        })
        signatures[r["id"]] = outcome + "|" + r["detail"]
    blocks = [p for (p,) in db.execute("""SELECT b.phone FROM blocked b
              LEFT JOIN crm_pushed_blocks c ON c.phone=b.phone
              WHERE c.phone IS NULL AND b.phone LIKE '+91%' ORDER BY b.at""")]
    return results, blocks, signatures


class CrmClient:
    def __init__(self, url=None, secret=None):
        self.url = (url if url is not None else os.environ.get("FASTQUE_CRM_URL", "")).strip()
        self.secret = (secret if secret is not None else os.environ.get("FASTQUE_CRM_SECRET", "")).strip()
        parts = urlparse(self.url)
        local = parts.hostname in {"localhost", "127.0.0.1"}
        if not self.url or parts.scheme not in ({"https", "http"} if local else {"https"}):
            raise ValueError("Set FASTQUE_CRM_URL to the HTTPS .../api/v1/crm/partner-agent/results address.")
        if len(self.secret) < 32:
            raise ValueError("Set FASTQUE_CRM_SECRET to the backend's PARTNER_AGENT_SYNC_SECRET (32+ characters).")
        self.http = build_opener(NoRedirect)

    def send(self, body):
        request = Request(self.url, data=json.dumps(body).encode(), method="POST",
                          headers={"Authorization": "Bearer " + self.secret, "Content-Type": "application/json"})
        try:
            with self.http.open(request, timeout=30) as r:
                return json.load(r)
        except HTTPError as exc:
            try:
                detail = json.load(exc).get("error", {}).get("code", "")
            except (ValueError, AttributeError):
                detail = ""
            raise RuntimeError(f"FastQue CRM HTTP {exc.code} {detail}".strip()) from exc
        except URLError as exc:
            raise RuntimeError(f"FastQue CRM unreachable: {exc.reason}") from exc


def push(db, client, dry_run=False):
    """Send everything pending in batches. A batch is marked sent only after the backend accepted it."""
    results, blocks, signatures = pending(db)
    summary = {"results": len(results), "suppressions": len(blocks), "created": 0, "updated": 0,
               "unchanged": 0, "new_crm_leads": 0, "leads_closed": 0}
    if dry_run:
        summary["dry_run"] = True
        return summary
    i = 0
    while True:
        chunk = results[i * BATCH:(i + 1) * BATCH]
        stops = blocks[i * SUPPRESSION_BATCH:(i + 1) * SUPPRESSION_BATCH]
        i += 1
        if not chunk and not stops:
            break
        reply = client.send({"results": chunk, "suppressions": stops})
        at = stamp(now())
        with write(db):
            for item in reply.get("results", []):
                aid = item.get("attemptId")
                if aid in signatures:
                    db.execute("""INSERT INTO crm_pushed VALUES(?,?,?) ON CONFLICT(attempt_id)
                                  DO UPDATE SET signature=excluded.signature,at=excluded.at""",
                               (aid, signatures[aid], at))
                    status = str(item.get("status", "")).lower()
                    if status in {"created", "updated", "unchanged"}:
                        summary[status] += 1
                    summary["new_crm_leads"] += bool(item.get("newLead"))
            db.executemany("INSERT OR IGNORE INTO crm_pushed_blocks VALUES(?,?)", [(p, at) for p in stops])
        summary["leads_closed"] += int((reply.get("suppressions") or {}).get("leadsClosed") or 0)
    return summary
