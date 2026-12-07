"""Outbound API adapter and final-status reconciliation. Never replay an uncertain POST."""
import json
import os
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .campaign import claim, still_allowed
from .discovery import mobile
from .store import now, write


FINAL = {"completed", "no-answer", "busy", "failed", "canceled", "cancelled", "stopped",
         "error", "balance-low", "voicemail", "call-failed"}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Bolna:
    def __init__(self):
        self.key = os.environ.get("BOLNA_API_KEY", "").strip()
        if not self.key:
            raise ValueError("BOLNA_API_KEY is missing.")
        self.http = build_opener(NoRedirect)

    def request(self, path, body=None):
        request = Request("https://api.bolna.ai" + path,
                          data=json.dumps(body).encode() if body is not None else None,
                          headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"})
        try:
            with self.http.open(request, timeout=15) as r:
                return json.load(r)
        except HTTPError as exc:
            raise RuntimeError(f"Bolna HTTP {exc.code}. Check the provider console.") from exc

    def start(self, route, job, at):
        if not mobile(job["phone"]) or mobile(job["phone"]) != job["phone"]:
            raise ValueError("Invalid live destination.")
        from .store import IST
        data = self.request("/call", {
            "agent_id": route.agent, "recipient_phone_number": job["phone"],
            "from_phone_number": route.caller,
            "user_data": {"salon_name": job["name"], "city": job["city"],
                          "attempt_key": job["attempt_key"], "attempt_ref": job["id"],
                          "today_ist": at.astimezone(IST).strftime("%A %d %B %Y")},
        })
        return data.get("execution_id")

    def status(self, execution_id):
        return self.request("/executions/" + quote(execution_id, safe=""))


def dispatch(db, route, provider, clock=now, cap=10):
    at = clock()
    job = claim(db, route, at, cap)
    if not job:
        return {"status": "idle"}
    if not still_allowed(db, job["id"], clock()):
        with write(db):
            db.execute("UPDATE attempts SET transport='withdrawn' WHERE id=?", (job["id"],))
        return {"status": "withdrawn", "attempt": job["id"]}
    try:
        execution = provider.start(route, job, at)
        if not isinstance(execution, str) or not execution.strip():
            raise ValueError("Provider returned no execution ID.")
        with write(db):
            db.execute("UPDATE attempts SET provider_id=?,transport='queued' WHERE id=?", (execution, job["id"]))
    except Exception:
        # A timeout or malformed response may follow a successful dial. Keep this number claimed.
        with write(db):
            db.execute("UPDATE attempts SET transport='submission_unknown' WHERE id=?", (job["id"],))
        return {"status": "submission_unknown", "attempt": job["id"]}
    return {"status": "queued", "attempt": job["id"], "execution": execution}


def finalize(db, attempt, data):
    state = str(data.get("status", "")).lower().strip()
    if state not in FINAL:
        return False
    if data.get("id") != attempt["provider_id"]:
        raise ValueError("Execution identity mismatch.")
    duration = data.get("conversation_duration")
    try:
        duration = max(0, float(duration)) if duration is not None else None
    except (TypeError, ValueError):
        duration = None
    outcome = "review" if state == "completed" else state
    if data.get("answered_by_voice_mail") is True:
        outcome = "voicemail"
    with write(db):
        db.execute("""UPDATE attempts SET transport=?,seconds=?,
                     outcome=CASE WHEN outcome='' THEN ? ELSE outcome END
                     WHERE id=? AND transport='queued'""", (state, duration, outcome, attempt["id"]))
    return True


def sync(db, provider):
    result = {"finalized": 0, "pending": 0, "check_provider": []}
    calls = db.execute("SELECT * FROM attempts WHERE transport='queued' AND provider_id IS NOT NULL").fetchall()
    for attempt in calls:
        try:
            done = finalize(db, attempt, provider.status(attempt["provider_id"]))
            result["finalized" if done else "pending"] += 1
        except (OSError, RuntimeError, ValueError):
            result["check_provider"].append(attempt["id"])
    return result


def reconcile(db, provider, aid, execution):
    attempt = db.execute("SELECT * FROM attempts WHERE id=?", (aid,)).fetchone()
    if not attempt or attempt["transport"] not in {"submitting", "submission_unknown"}:
        raise ValueError("Only an uncertain submission can be linked to a provider execution.")
    data = provider.status(execution)
    tele = data.get("telephony_data") or {}
    context = data.get("context_details") or {}
    contexts = [context, context.get("recipient_data") or {}, context.get("user_data") or {},
                data.get("user_data") or {}]
    if (data.get("id") != execution or data.get("agent_id") != attempt["agent"]
        or mobile(data.get("user_number") or tele.get("to_number")) != attempt["phone"]
        or not any(isinstance(c, dict) and c.get("attempt_ref") == aid for c in contexts)):
        raise ValueError("Execution, agent, recipient and vendor-side attempt reference must match.")
    with write(db):
        db.execute("""UPDATE attempts SET provider_id=?,transport='queued' WHERE id=?
                      AND transport IN ('submitting','submission_unknown')""", (execution, aid))
    finalize(db, db.execute("SELECT * FROM attempts WHERE id=?", (aid,)).fetchone(), data)
