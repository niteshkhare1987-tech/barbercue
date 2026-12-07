import argparse
from contextlib import closing
import json
import os
import sqlite3
import sys

from .campaign import Route, add_slot, block_number, export_crm, load_clearances, mark_stage
from .crm import CrmClient, pending, push
from .demo import demo
from .discovery import OSM_CREDIT, discover, import_leads, mobile
from .provider import Bolna, dispatch, reconcile, sync
from .store import moment, now, open_db, write


def parser():
    p = argparse.ArgumentParser(prog="python -m fastque", description="FastQue partner acquisition")
    p.add_argument("--db", default=os.environ.get("FASTQUE_DB", "fastque.sqlite3"))
    cmds = p.add_subparsers(dest="cmd", required=True)
    cmds.add_parser("demo", help="Run a complete offline scenario")
    imp = cmds.add_parser("import-leads", help="Import Greater Noida XLSX or a lead CSV")
    imp.add_argument("path")
    imp.add_argument("--source", required=True, help="Stable name for this source")
    search = cmds.add_parser("discover", help="Search OSM for hairdressers and beauty salons")
    search.add_argument("--city", required=True)
    search.add_argument("--bbox", required=True, nargs=4, type=float, metavar=("S", "W", "N", "E"))
    search.add_argument("--limit", default=250, type=int)
    clear = cmds.add_parser("import-clearances", help="Import matched owner opt-ins and carrier decisions")
    clear.add_argument("path")
    slot = cmds.add_parser("add-slot", help="Publish one staffed 10-minute demo slot")
    for key in ["city", "rep", "start"]:
        slot.add_argument("--" + key, required=True)
    cmds.add_parser("sync", help="Retrieve final carrier/voice-platform call states")
    cmds.add_parser("tick", help="Sync existing calls and dispatch at most one eligible call")
    rec = cmds.add_parser("reconcile", help="Link an ambiguous submission to a verified provider execution")
    rec.add_argument("attempt")
    rec.add_argument("execution")
    absent = cmds.add_parser("close-unplaced", help="Close a submission that the provider verified was never placed")
    absent.add_argument("attempt")
    absent.add_argument("--provider-ref", required=True, help="Provider case reference confirming no call was placed")
    stop = cmds.add_parser("suppress", help="Honor an off-call opt-out across sources and campaigns")
    stop.add_argument("phone")
    stage = cmds.add_parser("mark-stage", help="Import an observed partner listing or activation")
    stage.add_argument("lead_id", type=int)
    stage.add_argument("stage", choices=["listed", "activated"])
    stage.add_argument("--ref", required=True, help="FastQue listing or first real booking/queue ID")
    out = cmds.add_parser("export", help="Write the CRM activity and follow-up CSV")
    out.add_argument("path")
    crm = cmds.add_parser("push-crm", help="Send new call results and opt-outs to the FastQue CRM")
    crm.add_argument("--dry-run", action="store_true", help="Count what would be sent; send nothing")
    cmds.add_parser("report", help="Show funnel counts and the sales work queue")
    server = cmds.add_parser("serve", help="Loopback-only development server for voice tools")
    server.add_argument("--port", type=int, default=8787)
    return p


def report(db):
    return {
        "salon_stages": dict(db.execute("SELECT stage,count(*) FROM leads GROUP BY stage")),
        "distinct_called_or_claimed": db.execute("SELECT count(DISTINCT phone) FROM attempts").fetchone()[0],
        "business_outcomes": dict(db.execute("""SELECT coalesce(nullif(outcome,''),'unresolved'),count(*)
                                                FROM attempts GROUP BY 1""")),
        "phone_opt_outs": db.execute("SELECT count(*) FROM blocked").fetchone()[0],
        "sales_queue": [dict(r) for r in db.execute("""
            SELECT l.id AS lead_id,l.name AS salon,l.city,
              coalesce(s.rep,nullif(l.rep,''),l.city || ' sales queue') AS assigned_to,
              a.outcome,a.detail FROM attempts a JOIN leads l ON a.lead_id=l.id
              LEFT JOIN slots s ON s.attempt_id=a.id
              WHERE a.outcome IN ('callback','handoff','review','booked') ORDER BY a.detail,l.id""")],
        "uncertain_submissions": [r[0] for r in db.execute("""SELECT id FROM attempts
                                WHERE transport IN ('submitting','submission_unknown')""")],
    }


def main():
    a = parser().parse_args()
    if a.cmd == "demo":
        return demo()
    if a.cmd == "serve":
        from wsgiref.simple_server import make_server
        from .web import application
        os.environ["FASTQUE_DB"] = a.db
        if len(os.environ.get("FASTQUE_TOOL_SECRET", "").strip()) < 32:
            raise ValueError("Set FASTQUE_TOOL_SECRET to a random secret of at least 32 characters.")
        with make_server("127.0.0.1", a.port, application) as server:
            server.serve_forever()
        return {}
    with closing(open_db(a.db)) as db:
        if a.cmd == "import-leads":
            return {"source_rows": import_leads(db, a.path, a.source)}
        if a.cmd == "discover":
            return {"source_rows": discover(db, a.city, a.bbox, a.limit), "attribution": OSM_CREDIT}
        if a.cmd == "import-clearances":
            return {"decisions": load_clearances(db, a.path)}
        if a.cmd == "add-slot":
            add_slot(db, a.city, a.rep, moment(a.start), now())
        if a.cmd == "suppress":
            phone = mobile(a.phone)
            if not phone:
                raise ValueError("Enter the Indian mobile number to suppress.")
            with write(db):
                block_number(db, phone, "operator-received opt-out", now())
        if a.cmd == "mark-stage":
            mark_stage(db, a.lead_id, a.stage, a.ref)
        if a.cmd == "export":
            export_crm(db, a.path)
        if a.cmd == "push-crm":
            if a.dry_run:
                results, blocks, _ = pending(db)
                return {"dry_run": True, "results": len(results), "suppressions": len(blocks)}
            return push(db, CrmClient())
        if a.cmd == "report":
            return report(db)
        if a.cmd == "reconcile":
            reconcile(db, Bolna(), a.attempt, a.execution)
        if a.cmd == "close-unplaced":
            if not a.provider_ref.strip():
                raise ValueError("An actual provider incident or verification reference is required.")
            with write(db):
                cur = db.execute("""UPDATE attempts SET transport='verified_unplaced',outcome='unplaced',detail=?
                                 WHERE id=? AND provider_id IS NULL AND outcome=''
                                 AND transport IN ('submitting','submission_unknown')""",
                                 (a.provider_ref.strip(), a.attempt))
                if cur.rowcount != 1:
                    raise ValueError("This attempt cannot be closed as unplaced.")
        if a.cmd == "sync":
            return sync(db, Bolna())
        if a.cmd == "tick":
            provider = Bolna()
            previous = sync(db, provider)
            crm = "not configured"
            if os.environ.get("FASTQUE_CRM_URL", "").strip():
                try:
                    crm = push(db, CrmClient())
                except (OSError, RuntimeError, ValueError) as exc:
                    # A CRM outage never blocks calling; unsent results stay pending for the next tick.
                    crm = {"error": str(exc)}
            uncertain = db.execute("""SELECT count(*) FROM attempts
                                      WHERE transport IN ('submitting','submission_unknown')""").fetchone()[0]
            if os.environ.get("FASTQUE_ENABLE_DIAL") != "yes" or previous["check_provider"] or uncertain:
                return {"sync": previous, "crm": crm, "dispatch": "paused"}
            cap = int(os.environ.get("FASTQUE_DAILY_CAP", "10"))
            if cap < 1:
                raise ValueError("FASTQUE_DAILY_CAP must be a positive integer.")
            return {"sync": previous, "crm": crm, "dispatch": dispatch(db, Route.live(), provider, cap=cap)}
    return {"status": "ok"}


if __name__ == "__main__":
    # Windows pipes and redirects default to a legacy code page that cannot encode Hindi salon names.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    try:
        print(json.dumps(main(), indent=2, ensure_ascii=False))
    except (OSError, ValueError, RuntimeError, sqlite3.Error) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
