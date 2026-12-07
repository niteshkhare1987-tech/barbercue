import csv
from dataclasses import dataclass
from datetime import time, timedelta
import hashlib
import os
import re
import secrets
from uuid import uuid4

from .discovery import csv_rows, mobile
from .store import IST, india_time, moment, norm, now, stamp, write


@dataclass(frozen=True)
class Route:
    sender: str
    caller: str
    campaign: str
    agent: str

    @classmethod
    def live(cls):
        values = [os.environ.get(k, "").strip() for k in
                  ("FASTQUE_SENDER_ID", "FASTQUE_FROM_NUMBER", "FASTQUE_CAMPAIGN", "BOLNA_AGENT_ID")]
        if not all(values) or not re.fullmatch(r"\+91140[0-9]{7}", values[1]):
            raise ValueError("Configure the FastQue sender, assigned +91 140-series caller, campaign and Bolna agent.")
        return cls(*values)


def block_number(db, phone, reason, at):
    db.execute("INSERT OR IGNORE INTO blocked VALUES(?,?,?)", (phone, reason, stamp(at)))
    db.execute("DELETE FROM permissions WHERE phone=?", (phone,))
    db.execute("""UPDATE slots SET attempt_id=NULL WHERE attempt_id IN
                  (SELECT id FROM attempts WHERE phone=?) AND starts>?""", (phone, stamp(at)))
    db.execute("""UPDATE attempts SET outcome='opt_out',detail='' WHERE phone=?
                  AND outcome IN ('','callback','handoff','booked','review')""", (phone,))


def load_clearances(db, path):
    """Only a trusted operator imports the registered carrier's decisions and matching consent receipts."""
    count = 0
    with write(db):
        for item in csv_rows(path):
            phone = mobile(item.get("phone"))
            if not phone:
                raise ValueError(f"Invalid Indian mobile in clearance record {count + 1}.")
            decision = norm(item.get("decision"))
            key = (phone, *(str(item.get(k) or "").strip() for k in ("sender_id", "caller", "campaign")))
            if not all(key):
                raise ValueError("Clearance rows need the sender, caller and campaign.")
            if decision == "opt_out":
                block_number(db, phone, "permission feed opt-out", now())
            elif decision == "deny":
                db.execute("DELETE FROM permissions WHERE phone=? AND sender=? AND caller=? AND campaign=?", key)
            elif decision == "allow":
                evidence = tuple(str(item.get(k) or "").strip() for k in ("consent_ref", "scrub_ref"))
                start, end = (moment(item.get(k)) for k in ("valid_from", "valid_until"))
                if not all(evidence) or start >= end:
                    raise ValueError("An allow row needs both evidence references and a positive carrier window.")
                db.execute("""INSERT INTO permissions VALUES(?,?,?,?,?,?,?,?)
                              ON CONFLICT(phone,sender,caller,campaign) DO UPDATE SET
                              consent_ref=excluded.consent_ref,scrub_ref=excluded.scrub_ref,
                              start_at=excluded.start_at,end_at=excluded.end_at""",
                           (*key, *evidence, stamp(start), stamp(end)))
            else:
                raise ValueError("Carrier decision must be allow, deny or opt_out.")
            count += 1
    return count


ELIGIBLE = """
    SELECT l.*,p.consent_ref,p.scrub_ref FROM leads l JOIN permissions p ON p.phone=l.phone
    WHERE p.sender=? AND p.caller=? AND p.campaign=? AND p.start_at<=? AND p.end_at>?
      AND l.stage='prospect' AND l.flagged=0 AND l.phone<>''
      AND NOT EXISTS(SELECT 1 FROM blocked b WHERE b.phone=l.phone)
      AND NOT EXISTS(SELECT 1 FROM leads m WHERE m.phone=l.phone AND m.id<>l.id)
      AND NOT EXISTS(SELECT 1 FROM attempts a WHERE a.phone=l.phone AND
          (a.campaign=p.campaign OR a.transport IN ('submitting','submission_unknown','queued')))
"""


def claim(db, route, at, cap=10):
    local = at.astimezone(IST)
    if not time(11) <= local.time() < time(17, 59):
        return None
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
    with write(db):
        used = db.execute("SELECT COUNT(*) FROM attempts WHERE sender=? AND created>=?",
                          (route.sender, stamp(midnight))).fetchone()[0]
        if used >= cap:
            return None
        row = db.execute(ELIGIBLE + " ORDER BY p.end_at,l.id LIMIT 1",
                         (route.sender, route.caller, route.campaign, stamp(at),
                          stamp(at + timedelta(minutes=1)))).fetchone()
        if not row:
            return None
        aid, key = str(uuid4()), secrets.token_urlsafe(24)
        db.execute("""INSERT INTO attempts(id,lead_id,phone,campaign,sender,caller,agent,consent_ref,
                      scrub_ref,created,token_hash,transport) VALUES(?,?,?,?,?,?,?,?,?,?,?,'submitting')""",
                   (aid, row["id"], row["phone"], route.campaign, route.sender, route.caller, route.agent,
                    row["consent_ref"], row["scrub_ref"], stamp(at), hashlib.sha256(key.encode()).hexdigest()))
        return dict(id=aid, attempt_key=key, name=row["name"], city=row["city"], phone=row["phone"])


def still_allowed(db, aid, at):
    wall = at.astimezone(IST).time()
    if not time(11) <= wall < time(17, 59):
        return False
    return bool(db.execute("""
        SELECT 1 FROM attempts a JOIN permissions p ON p.phone=a.phone AND p.sender=a.sender
          AND p.caller=a.caller AND p.campaign=a.campaign AND p.scrub_ref=a.scrub_ref
          AND p.consent_ref=a.consent_ref JOIN leads l ON l.id=a.lead_id
        WHERE a.id=? AND a.transport='submitting' AND p.start_at<=? AND p.end_at>?
          AND l.phone=a.phone AND l.flagged=0 AND l.stage='prospect'
          AND NOT EXISTS(SELECT 1 FROM leads m WHERE m.phone=a.phone AND m.id<>l.id)
          AND NOT EXISTS(SELECT 1 FROM blocked b WHERE b.phone=a.phone)
        """, (aid, stamp(at), stamp(at + timedelta(minutes=1)))).fetchone())


def add_slot(db, city, rep, start, at):
    if start <= at or not city.strip() or not rep.strip():
        raise ValueError("Add a future, staffed 10-minute demo with its city and rep.")
    if start.minute % 10 or start.second or start.microsecond:
        raise ValueError("Start demos on a 10-minute boundary.")
    with write(db):
        db.execute("INSERT INTO slots(city,rep,starts) VALUES(?,?,?) ON CONFLICT(rep,starts) DO NOTHING",
                   (norm(city), rep.strip(), stamp(start)))


def slot_info(row):
    return {"slot_id": str(row["id"]), "time": india_time(row["starts"]), "rep": row["rep"]}


def voice_action(db, token, action, value, role, at):
    if role not in {"owner", "manager", "staff", "unknown"}:
        raise ValueError("Unknown decision-maker role.")
    if action not in {"slots", "book", "callback", "handoff", "decline", "wrong_number", "opt_out"}:
        raise ValueError("Unknown action.")
    with write(db):
        call = db.execute("""SELECT a.*,l.city,l.rep FROM attempts a JOIN leads l ON l.id=a.lead_id
                             WHERE a.token_hash=?""", (hashlib.sha256(token.encode()).hexdigest(),)).fetchone()
        if not call:
            raise ValueError("Unknown call session.")
        age = at - moment(call["created"])
        if age < timedelta(0) or age > (timedelta(days=1) if action == "opt_out" else timedelta(minutes=45)):
            raise ValueError("This session has expired.")
        if action == "opt_out":
            block_number(db, call["phone"], "spoken opt-out", at)
            db.execute("UPDATE attempts SET outcome='opt_out',detail='',role=? WHERE id=?", (role, call["id"]))
            return {"status": "opt_out"}
        if (call["transport"] not in {"submitting", "queued", "submission_unknown"} or
                db.execute("SELECT 1 FROM blocked WHERE phone=?", (call["phone"],)).fetchone()):
            raise ValueError("This session is closed.")
        existing = call["outcome"]
        if existing == "booked" and action == "book":
            saved = db.execute("SELECT * FROM slots WHERE attempt_id=?", (call["id"],)).fetchone()
            return {"status": "booked", **slot_info(saved)}
        if existing and existing != "review":
            return {"status": existing, "detail": call["detail"]}
        available = """FROM slots WHERE city=? AND starts>? AND attempt_id IS NULL
                       AND (?='' OR rep=?)"""
        args = (norm(call["city"]), stamp(at + timedelta(minutes=10)), call["rep"], call["rep"])
        if action == "slots":
            rows = db.execute("SELECT * " + available + " ORDER BY starts,rep LIMIT 2", args).fetchall()
            db.execute("DELETE FROM offers WHERE attempt_id=?", (call["id"],))
            db.executemany("INSERT INTO offers VALUES(?,?)", [(call["id"], row["id"]) for row in rows])
            return {"status": "available", "slots": [slot_info(row) for row in rows]}
        if action == "book":
            if role not in {"owner", "manager"}:
                raise ValueError("A confirmed owner or manager must accept the demo time.")
            slot = db.execute("SELECT * " + available + """ AND id=?
                              AND id IN (SELECT slot_id FROM offers WHERE attempt_id=?)""",
                              (*args, value, call["id"])).fetchone()
            if not slot:
                return {"status": "unavailable", "next": "slots"}
            db.execute("UPDATE slots SET attempt_id=? WHERE id=?", (call["id"], slot["id"]))
            outcome, detail = "booked", slot["starts"]
            result = {"status": outcome, **slot_info(slot)}
        elif action == "callback":
            requested = moment(value)
            if requested <= at:
                raise ValueError("The callback must have a future date and time confirmed by the recipient.")
            outcome, detail = "callback", stamp(requested)
            result = {"status": outcome, "requested_at": india_time(detail)}
        else:
            outcome = {"decline": "declined", "wrong_number": "wrong_number", "handoff": "handoff"}[action]
            detail = value if action == "handoff" and value in {
                "pricing", "human_requested", "no_slot", "other", "owner_unavailable", "activation_help"
            } else ""
            result = {"status": outcome}
            if action == "wrong_number":
                db.execute("UPDATE leads SET flagged=1 WHERE phone=?", (call["phone"],))
        db.execute("UPDATE attempts SET outcome=?,detail=?,role=? WHERE id=?",
                   (outcome, detail, role, call["id"]))
        return result


def mark_stage(db, lead_id, stage, reference):
    if stage not in {"listed", "activated"} or not reference.strip():
        raise ValueError("Supply the listing reference or the first real booking/queue event ID.")
    with write(db):
        row = db.execute("SELECT stage FROM leads WHERE id=?", (lead_id,)).fetchone()
        if not row or (row["stage"] == "activated" and stage == "listed"):
            raise ValueError("Unknown lead or invalid backwards stage change.")
        db.execute("UPDATE leads SET stage=?,stage_ref=? WHERE id=?", (stage, reference, lead_id))


def export_crm(db, path):
    rows = db.execute("""
        SELECT l.id AS lead_id,l.name AS salon,l.city,l.area,l.address,l.phone,l.stage,l.stage_ref,l.rep AS assigned_rep,
          CASE WHEN b.phone IS NOT NULL THEN 'suppressed'
               WHEN l.stage<>'prospect' THEN 'partner'
               WHEN l.flagged OR (l.phone<>'' AND (SELECT count(*) FROM leads m WHERE m.phone=l.phone)>1)
                    THEN 'verify_identity'
               WHEN l.phone='' THEN 'field_visit_no_mobile'
               ELSE 'check_clearance' END AS contact_status,
          (SELECT group_concat(s.kind || ':' || s.source_id || ' ' || s.locator,' | ')
              FROM sources s WHERE s.lead_id=l.id) AS sources,
          a.id AS attempt_id,a.campaign,a.provider_id,a.transport,a.outcome,a.role,a.detail AS next_action_detail,
          a.created AS attempted_utc,a.seconds AS connected_seconds,
          s.rep AS demo_rep,s.starts AS demo_utc
        FROM leads l LEFT JOIN blocked b ON b.phone=l.phone LEFT JOIN attempts a ON a.lead_id=l.id
        LEFT JOIN slots s ON s.attempt_id=a.id ORDER BY l.id,a.created""")
    def safe(value):
        # A bare E.164 number cannot carry a formula; escaping it would make FastQue's CRM import reject it.
        if isinstance(value, str) and re.fullmatch(r"\+[0-9]{8,15}", value):
            return value
        if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
            return "'" + value
        return value
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        out = csv.writer(f)
        out.writerow([col[0] for col in rows.description])
        out.writerows([safe(v) for v in row] for row in rows)
