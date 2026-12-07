import csv
from datetime import datetime, timedelta
from io import BytesIO
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier, Thread
import unittest
from unittest.mock import patch

from fastque.campaign import Route, add_slot, block_number, claim, export_crm, load_clearances, voice_action
from fastque.crm import CrmClient, pending, push
from fastque.demo import demo, SimulatedLine
from fastque.discovery import discover, import_leads, mobile, osm_rows, upsert
from fastque.provider import Bolna, dispatch, finalize, reconcile, sync
from fastque.store import IST, open_db, stamp, write
from fastque.web import application


AT = datetime(2026, 12, 7, 12, 0, tzinfo=IST)
ROUTE = Route("fixture-sender", "demo:line", "fixture-campaign", "fixture-agent")


class WorkflowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = TemporaryDirectory()
        self.path = Path(self.tmp.name) / "test.db"
        self.db = open_db(self.path)
        self.line = SimulatedLine()

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def lead(self, phone="demo:1", city="Greater Noida", source="1", permit=True, **kw):
        with write(self.db):
            lid = upsert(self.db, name="Studio " + source, city=city, phone=phone, kind="fixture",
                         source_id=source, locator="fixture", **kw)
            if permit:
                self.db.execute("INSERT OR REPLACE INTO permissions VALUES(?,?,?,?,?,?,?,?)",
                                (phone, ROUTE.sender, ROUTE.caller, ROUTE.campaign, "consent", "scrub",
                                 stamp(AT), stamp(AT + timedelta(hours=1))))
            return lid

    def csvfile(self, name, rows):
        path = Path(self.tmp.name) / name
        with open(path, "w", newline="") as f:
            w = csv.DictWriter(f, list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        return path

    def test_demo(self):
        output = demo()
        self.assertEqual(output["simulated_calls"], 3)
        self.assertEqual(output["next_dispatch"], "idle")
        self.assertEqual([r["status"] for r in output["results"]], ["booked", "opt_out", "callback"])

    def test_public_data_and_csv_are_not_call_permissions(self):
        sample = dict(name="Fixture", city="Greater Noida", phone="9000000000", consent="yes",
                      source_id="X", address="1 Sample Lane")
        p = self.csvfile("rows.csv", [sample])
        import_leads(self.db, p, "testcsv")
        import_leads(self.db, p, "testcsv")
        self.assertEqual(self.db.execute("SELECT count(*) FROM leads").fetchone()[0], 1)
        self.assertIsNone(claim(self.db, ROUTE, AT))

    def test_shared_phone_and_independent_branches(self):
        self.lead(source="first")
        self.lead(source="second")
        self.assertIsNone(claim(self.db, ROUTE, AT))
        self.assertEqual(self.db.execute("SELECT count(*) FROM leads").fetchone()[0], 2)

    def test_skip_existing_and_flagged_leads(self):
        self.lead(stage="listed", stage_ref="test-listing")
        self.lead(phone="demo:2", source="2", flagged=True)
        self.assertIsNone(claim(self.db, ROUTE, AT))

    def test_time_scope_and_cap(self):
        self.lead()
        self.assertIsNone(claim(self.db, ROUTE, AT.replace(hour=9)))
        self.assertIsNone(claim(self.db, ROUTE, AT + timedelta(minutes=59)))
        self.assertIsNone(claim(self.db, Route("other", ROUTE.caller, ROUTE.campaign, ROUTE.agent), AT))
        job = claim(self.db, ROUTE, AT)
        self.assertIsNotNone(job)
        self.lead(phone="demo:2", source="2")
        self.assertIsNone(claim(self.db, ROUTE, AT, cap=1))

    def test_writes_consistent_for_two_workers(self):
        self.lead()
        barrier, results = Barrier(2), []
        def worker():
            db = open_db(self.path)
            try:
                barrier.wait(5)
                results.append(claim(db, ROUTE, AT))
            finally:
                db.close()
        threads = [Thread(target=worker), Thread(target=worker)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(10)
        self.assertEqual(len(results), 2)
        self.assertEqual(sum(x is not None for x in results), 1)

    def test_booking_slot_race_opt_out_and_task_cancellation(self):
        self.lead()
        a = claim(self.db, ROUTE, AT)
        self.lead(phone="demo:2", source="2")
        b = claim(self.db, ROUTE, AT)
        add_slot(self.db, "Greater Noida", "Rep A", AT + timedelta(hours=1), AT)
        add_slot(self.db, "Indore", "Rep B", AT + timedelta(hours=2), AT)
        slots = voice_action(self.db, a["attempt_key"], "slots", "", "owner", AT)["slots"]
        voice_action(self.db, b["attempt_key"], "slots", "", "owner", AT)
        self.assertEqual(len(slots), 1)
        sid = slots[0]["slot_id"]
        with self.assertRaises(ValueError):
            voice_action(self.db, a["attempt_key"], "book", sid, "staff", AT)
        booked = voice_action(self.db, a["attempt_key"], "book", sid, "owner", AT)
        self.assertEqual(voice_action(self.db, a["attempt_key"], "book", sid, "owner", AT), booked)
        self.assertEqual(voice_action(self.db, b["attempt_key"], "book", sid, "owner", AT)["status"], "unavailable")
        voice_action(self.db, a["attempt_key"], "opt_out", "", "owner", AT)
        self.assertEqual(self.db.execute("SELECT count(*) FROM slots WHERE attempt_id IS NOT NULL").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT count(*) FROM blocked").fetchone()[0], 1)
        self.assertEqual(voice_action(self.db, b["attempt_key"], "book", sid, "manager", AT)["status"], "booked")

    def test_submission_timeout_never_retries(self):
        self.lead()
        with patch.object(self.line, "start", side_effect=TimeoutError):
            self.assertEqual(dispatch(self.db, ROUTE, self.line, lambda: AT)["status"], "submission_unknown")
        self.assertIsNone(claim(self.db, ROUTE, AT))

    def test_invented_slot_id_does_not_book(self):
        self.lead()
        a = claim(self.db, ROUTE, AT)
        add_slot(self.db, "Greater Noida", "Rep", AT + timedelta(days=1), AT)
        result = voice_action(self.db, a["attempt_key"], "book", "1", "owner", AT)
        self.assertEqual(result["status"], "unavailable")

    def test_late_and_duplicate_final_status_preserve_spoken_result(self):
        self.lead()
        job = dispatch(self.db, ROUTE, self.line, lambda: AT)
        key = self.line.sessions[job["execution"]]
        voice_action(self.db, key, "callback", (AT + timedelta(days=1)).isoformat(), "owner", AT)
        attempt = self.db.execute("SELECT * FROM attempts").fetchone()
        self.assertFalse(finalize(self.db, attempt, {"id": job["execution"], "status": "call-disconnected"}))
        self.assertEqual(sync(self.db, self.line)["finalized"], 1)
        self.assertEqual(sync(self.db, self.line)["finalized"], 0)
        self.assertEqual(self.db.execute("SELECT outcome FROM attempts").fetchone()[0], "callback")

    def test_opt_out_wins_even_if_later_feed_grants_permission(self):
        num = "+919000000000"
        self.lead(phone=num, permit=False)
        item = dict(phone=num, sender_id=ROUTE.sender, caller=ROUTE.caller, campaign=ROUTE.campaign,
                    consent_ref="demo consent", scrub_ref="demo carrier", valid_from=AT.isoformat(),
                    valid_until=(AT + timedelta(minutes=30)).isoformat(), decision="allow")
        with write(self.db):
            block_number(self.db, num, "opt out", AT)
        load_clearances(self.db, self.csvfile("clear.csv", [item]))
        self.assertIsNone(claim(self.db, ROUTE, AT))

    def test_clearance_feed_and_withdrawal(self):
        num = "+919000000000"
        self.lead(phone=num, permit=False)
        item = dict(phone=num, sender_id=ROUTE.sender, caller=ROUTE.caller, campaign=ROUTE.campaign,
                    consent_ref="test consent", scrub_ref="test carrier", valid_from=AT.isoformat(),
                    valid_until=(AT + timedelta(minutes=30)).isoformat(), decision="allow")
        with self.assertRaises(ValueError):
            load_clearances(self.db, self.csvfile("bad.csv", [dict(item, scrub_ref="")]))
        load_clearances(self.db, self.csvfile("clear.csv", [item]))
        load_clearances(self.db, self.csvfile("denied.csv", [dict(item, decision="deny")]))
        self.assertIsNone(claim(self.db, ROUTE, AT))
        load_clearances(self.db, self.csvfile("clear.csv", [item]))
        self.assertIsNotNone(claim(self.db, ROUTE, AT))

    def test_live_adapter_calls_documented_endpoint_and_contains_context(self):
        with patch.dict(os.environ, {"BOLNA_API_KEY": "test"}):
            adapter = Bolna()
        with patch.object(adapter, "request", return_value={"execution_id": "X"}) as request:
            job = dict(id="A", name="Sample", city="Test", phone="+919000000000", attempt_key="K")
            self.assertEqual(adapter.start(ROUTE, job, AT), "X")
            path, data = request.call_args.args
            self.assertEqual(path, "/call")
            self.assertEqual(data["from_phone_number"], ROUTE.caller)
            self.assertEqual(data["user_data"]["attempt_ref"], "A")

    def test_overpass_adapter_with_fixture(self):
        payload = {"elements": [{"type": "node", "id": 12, "tags": {"name": "Fixture", "shop": "hairdresser"}}]}
        with patch("fastque.discovery.urlopen", return_value=BytesIO(json.dumps(payload).encode())) as op:
            self.assertEqual(discover(self.db, "Greater Noida", [28.4, 77.4, 28.5, 77.5]), 1)
            self.assertEqual(op.call_args.args[0].full_url, "https://overpass-api.de/api/interpreter")
        self.assertIsNone(claim(self.db, ROUTE, AT))
        self.assertEqual(mobile("0120 1234567"), "")
        with self.assertRaises(ValueError):
            list(osm_rows({"remark": "timeout"}))

    def test_tool_http_auth_and_scoped_identity(self):
        self.lead()
        a = claim(self.db, ROUTE, AT)
        payload = json.dumps(dict(attempt_key=a["attempt_key"], action="handoff", value="pricing", role="manager")).encode()
        def post(auth):
            statuses = []
            env = dict(PATH_INFO="/voice/action", REQUEST_METHOD="POST", HTTP_AUTHORIZATION=auth,
                       CONTENT_TYPE="application/json", CONTENT_LENGTH=str(len(payload)))
            env["wsgi.input"] = BytesIO(payload)
            body = json.loads(b"".join(application(env, lambda status, headers: statuses.append(status))))
            return statuses[0], body
        with patch.dict(os.environ, {"FASTQUE_TOOL_SECRET": "s" * 32, "FASTQUE_DB": str(self.path)}), patch("fastque.web.now", return_value=AT):
            self.assertEqual(post("")[0], "403 Forbidden")
            self.assertEqual(post("Bearer " + "s" * 32), ("200 OK", {"status": "handoff"}))
        with self.assertRaises(ValueError):
            voice_action(self.db, "unknown", "book", "1", "owner", AT)

    def test_requires_matching_vendor_reference_to_reconcile(self):
        self.lead(phone="+919000000000")
        a = claim(self.db, ROUTE, AT)
        data = dict(id="verified", agent_id=ROUTE.agent, user_number=a["phone"],
                    context_details={"attempt_ref": "wrong"}, status="queued")
        with patch.object(self.line, "status", return_value=data):
            with self.assertRaises(ValueError):
                reconcile(self.db, self.line, a["id"], "verified")
            data["context_details"]["attempt_ref"] = a["id"]
            reconcile(self.db, self.line, a["id"], "verified")
        self.assertEqual(self.db.execute("SELECT provider_id FROM attempts").fetchone()[0], "verified")

    def test_workbook_without_lead_id_is_a_clear_error(self):
        try:
            from openpyxl import Workbook
        except ImportError:
            self.skipTest("openpyxl is optional")
        book = Workbook()
        sheet = book.active
        sheet.title = "Salons"
        sheet.append(["Salon Name", "City", "Primary Public Mobile"])
        sheet.append(["Fixture", "Greater Noida", "demo"])
        path = Path(self.tmp.name) / "no-lead-id.xlsx"
        book.save(path)
        with self.assertRaisesRegex(ValueError, "Lead ID"):
            import_leads(self.db, path, "fixture-xlsx")

    def test_crm_push_sends_each_outcome_once_and_follows_an_opt_out(self):
        class FakeCrm:
            def __init__(self):
                self.bodies = []

            def send(self, body):
                self.bodies.append(body)
                return {"results": [{"attemptId": r["attemptId"], "status": "CREATED", "newLead": True}
                                    for r in body["results"]],
                        "suppressions": {"leadsClosed": len(body["suppressions"])}}

        num = "+919000000000"
        self.lead(phone=num, rep="Rep A")
        self.lead(phone="demo:2", source="2")  # fixture identifiers never leave the machine
        a = claim(self.db, ROUTE, AT)
        demo_job = claim(self.db, ROUTE, AT)
        add_slot(self.db, "Greater Noida", "Rep A", AT + timedelta(hours=1), AT)
        sid = voice_action(self.db, a["attempt_key"], "slots", "", "owner", AT)["slots"][0]["slot_id"]
        voice_action(self.db, a["attempt_key"], "book", sid, "owner", AT)
        voice_action(self.db, demo_job["attempt_key"], "decline", "", "owner", AT)

        crm = FakeCrm()
        self.assertEqual(push(self.db, crm)["created"], 1)
        sent = crm.bodies[0]["results"][0]
        self.assertEqual((sent["outcome"], sent["lead"]["phone"], sent["lead"]["rep"]), ("booked", num, "Rep A"))
        self.assertEqual(sent["demo"]["rep"], "Rep A")
        self.assertRegex(sent["lead"]["key"], r"^[0-9a-f]{32}$")
        self.assertEqual(crm.bodies[0]["suppressions"], [])
        self.assertEqual(push(self.db, crm)["results"], 0)
        self.assertEqual(len(crm.bodies), 1)

        voice_action(self.db, a["attempt_key"], "opt_out", "", "owner", AT)
        results, blocks, _ = pending(self.db)
        self.assertEqual([r["outcome"] for r in results], ["opt_out"])
        self.assertIsNone(results[0]["demo"])
        self.assertEqual(blocks, [num])
        self.assertEqual(push(self.db, crm)["leads_closed"], 1)
        self.assertEqual(pending(self.db)[:2], ([], []))

    def test_crm_push_failure_keeps_results_pending(self):
        class DownCrm:
            def send(self, body):
                raise RuntimeError("FastQue CRM HTTP 503")
        self.lead(phone="+919000000000")
        a = claim(self.db, ROUTE, AT)
        voice_action(self.db, a["attempt_key"], "decline", "", "owner", AT)
        with self.assertRaises(RuntimeError):
            push(self.db, DownCrm())
        self.assertEqual(len(pending(self.db)[0]), 1)

    def test_crm_client_requires_https_and_a_long_secret(self):
        with self.assertRaises(ValueError):
            CrmClient("http://crm.example.test/api/v1/crm/partner-agent/results", "s" * 32)
        with self.assertRaises(ValueError):
            CrmClient("https://crm.example.test/api/v1/crm/partner-agent/results", "short")
        CrmClient("http://127.0.0.1:3000/api/v1/crm/partner-agent/results", "s" * 32)

    def test_csv_exports_are_portable(self):
        self.lead()
        out = Path(self.tmp.name) / "crm.csv"
        export_crm(self.db, out)
        with open(out, encoding="utf-8-sig", newline="") as f:
            row = next(csv.DictReader(f))
        self.assertEqual(row["stage"], "prospect")
        self.assertEqual(row["contact_status"], "check_clearance")
        self.assertIn("fixture:1", row["sources"])

    def test_csv_export_keeps_phones_importable_and_escapes_formulas(self):
        self.lead(phone="+919000000000", permit=False)
        with write(self.db):
            upsert(self.db, name="=HYPERLINK(1)", city="Greater Noida", kind="fixture", source_id="f",
                   locator="fixture")
        out = Path(self.tmp.name) / "crm.csv"
        export_crm(self.db, out)
        with open(out, encoding="utf-8-sig", newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(rows[0]["phone"], "+919000000000")
        self.assertEqual(rows[1]["salon"], "'=HYPERLINK(1)")


if __name__ == "__main__":
    unittest.main()
