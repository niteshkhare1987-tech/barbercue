"""Deterministic simulation using non-dialable contacts and the production workflow."""
from contextlib import closing
from datetime import datetime, timedelta

from .campaign import Route, add_slot, voice_action
from .discovery import upsert
from .provider import dispatch, sync
from .store import IST, open_db, stamp, write


class SimulatedLine:
    def __init__(self):
        self.sessions = {}

    def start(self, route, job, at):
        if not job["phone"].startswith("demo:"):
            raise ValueError("Simulation accepts fixture identifiers only.")
        sid = "sim-" + job["id"]
        self.sessions[sid] = job["attempt_key"]
        return sid

    def status(self, sid):
        return {"id": sid, "status": "completed", "conversation_duration": 49}


def demo():
    city = "Greater Noida"
    at = datetime(2026, 12, 7, 14, 0, tzinfo=IST)
    route = Route("DEMO-SENDER", "demo:line", "demo-pilot", "demo-agent")
    line = SimulatedLine()
    with closing(open_db(":memory:")) as db:
        with write(db):
            for i, name in enumerate(("Aster Studio", "Iris Hair Room", "Lakeview Salon",
                                      "Grove Cuts", "Lotus Parlour"), start=1):
                upsert(db, name=name, city=city, area="Sample locality", phone=f"demo:{i}", kind="fixture",
                       source_id=str(i), locator="fictional salon", stage="listed" if i == 4 else "prospect",
                       stage_ref="fixture-listing-4" if i == 4 else "")
                if i in {1, 2, 4, 5}:
                    db.execute("INSERT INTO permissions VALUES(?,?,?,?,?,?,?,?)", (
                        f"demo:{i}", route.sender, route.caller, route.campaign, f"fixture-consent-{i}",
                        f"fixture-scrub-{i}", stamp(at), stamp(at + timedelta(hours=1))))
        add_slot(db, city, "NCR sales rep", at + timedelta(days=1), at)
        results = []
        for outcome in ("book", "opt_out", "callback"):
            job = dispatch(db, route, line, clock=lambda: at)
            key = line.sessions[job["execution"]]
            if outcome == "book":
                options = voice_action(db, key, "slots", "", "owner", at)
                value = options["slots"][0]["slot_id"]
            else:
                value = (at + timedelta(days=1, hours=1)).isoformat() if outcome == "callback" else ""
            resolution = voice_action(db, key, outcome, value, "owner", at)
            salon = db.execute("SELECT l.name FROM leads l JOIN attempts a ON a.lead_id=l.id WHERE a.id=?",
                               (job["attempt"],)).fetchone()[0]
            results.append({"salon": salon, **resolution})
        reconciled = sync(db, line)
        return {"mode": "offline simulation", "researched": 5, "simulated_calls": len(results),
                "research_only": 1, "existing_partner_skipped": 1, "results": results,
                "finalized": reconciled["finalized"],
                "next_dispatch": dispatch(db, route, line, clock=lambda: at)["status"]}
