# FastQue salon partner agent

Find salons by territory, speak to owners in Hindi or English, and turn interest into a staffed 10-minute demo. The project includes the discovery adapter, calling workflow, Bolna configuration, rep calendar, suppression register, and CRM export. The offline demo uses the same routing and booking logic as the live integration.

## Try the complete workflow

Open a terminal in this folder (`tools/partner-agent` in the FastQue monorepo) and use Python 3.10 or later. The agent uses only the standard library; `requirements-excel.txt` is needed only to import `.xlsx` workbooks.

```sh
python -m fastque demo
python -m unittest discover -s tests -v
```

The simulation researches 5 fictional salons. One books a demo, one opts out, and one requests a callback. A public listing stays in research and an existing partner is skipped. It runs in memory, uses non-dialable fixture identifiers, and needs no account or API key.

## Architecture

| Component | Implementation | Decision or output |
| --- | --- | --- |
| Territory discovery | OpenStreetMap Overpass, the FastQue Greater Noida workbook, or a CRM CSV | Salon, branch, address, mobile if supplied, source reference and date seen. |
| Call eligibility | SQLite permissions, existing-partner lookup, shared-number check, global suppression, India-time window and attempt history | A single claimed destination with a matching FastQue consent receipt and carrier scrub reference. |
| Voice | Bolna outbound API on FastQue's approved Exotel India route | FastQue's AI assistant Rhea identifies the decision-maker, asks one question and demonstrates the relevant feature through a booked rep demo. |
| In-call actions | Authenticated WSGI endpoint and SQLite rep calendar | Offer 2 actual slots, book a selected slot, log a requested callback, create a handoff, record a decline, wrong number or opt-out. |
| Sales operations | Direct push to the FastQue Employee CRM (`push-crm`), CRM CSV export and an operator CLI | Booked demos, requested callbacks, human tasks, verified partner listing or first customer booking/queue event. |

The source of truth for this pilot's demo calendar is the slots table. Staff must reserve that capacity for FastQue and check the work queue. An assigned rep only receives bookings for their city and their own slots. Unassigned leads can book with any available rep in that city. A callback or handoff appears as a human task, and with the CRM push configured it lands in the Employee CRM as described in [Push results to the FastQue CRM](#push-results-to-the-fastque-crm). Keep FastQue's existing owner and shop IDs during activation.

## 1. Find and import salon leads

For Nitesh's Greater Noida workbook, the importer reads the **Salons** tab. It preserves branch addresses, existing rep assignments, shared-line flags and links to the source listings. It uses the primary public mobile field. Alternative, routed, and landline contacts stay out of the pilot dialer. Reimporting the same file with the same source namespace refreshes provenance.

```sh
python -m pip install -r requirements-excel.txt
python -m fastque import-leads /path/to/Greater_Noida_Salon_Leads_Updated.xlsx --source gn-dec-2026
python -m fastque report
```

The December 2 workbook imported 598 salon records with 396 mobile-format numbers. A second import retained 598. The workbook itself supplies zero calling clearances. The import keeps the 150 supplementary beauty studios outside this salon pilot.

For another city, use a compact bounding box in south, west, north, east order. This example covers a search area in Greater Noida. Select separate boxes for additional neighborhoods. The city label describes the chosen territory. A rep can confirm boundary cases before collecting permission.

```sh
python -m fastque discover --city "Greater Noida" --bbox 28.43 77.47 28.52 77.57
python -m fastque import-leads /path/to/fastque-leads.csv --source fastque-crm
python -m fastque export /path/to/fastque-sales.csv
```

The search requests named hairdressers and beauty shops. Coverage and phone availability depend on local OSM contributions. The public Overpass service suits small, occasional searches. For expansion, use regional extracts or a directory with explicit storage and outreach rights. Keep source attribution with exports. OSM data is available under the ODbL. Public distribution of adapted databases can carry share-alike obligations. [OpenStreetMap license](https://www.openstreetmap.org/copyright) · [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API)

The CSV template is in `templates/leads.csv`. Use a stable source_id per branch. For FastQue partners, set stage to listed or activated and stage_ref to the FastQue listing ID or first activity event ID. Refresh the partner list before a campaign. Unknown-stage rows on the prospect sheet are not evidence that the business is new to FastQue. Conflicting identity data and the same mobile shared by several branches go to field review. Keep an authoritative corrected source or CRM identity when resolving issues.

## 2. Turn a public lead into a callable owner

Exotel's published onboarding policy prohibits cold calling and describes the registered 140-series promotional route. India's commercial-calling rules require a registered sender and matching preference/consent handling. Automated or AI voice calls must be declared in advance to the originating access provider with the caller IDs used. Confirm that Exotel provisions this specific 140-series route for the FastQue entity, enables the Bolna flow on it, and enforces the permitted delivery window and preference checks if a call queues. An ordinary ExoPhone or shared trial number can follow different rules. [Exotel onboarding](https://docs.exotel.com/business-phone-system/onboarding) · [TRAI consolidated regulations, regulations 3–4 and promotional voice definition](https://www.trai.gov.in/sites/default/files/2026-11/CR_10112026.pdf)

A practical intake path is a FastQue territory rep showing a shop owner a QR code, or an owner independently selecting “Request a demo call” on the partner page. A referral brings a salon into research. The owner can then request the call directly. Suggested optional form wording for carrier review:

> I agree to receive an AI-assisted phone call from FastQue at this number about a salon demo. I can ask FastQue to stop calling at any time.

Link the verified number, displayed wording/version, channel, purpose, timestamp, withdrawal status and provider-approved consent receipt to the CRM lead. Follow the carrier's consent-registration process. The field visit, unchecked form display, raw spreadsheet entry and public listing each serve as source evidence only.

Join the owner receipt with the carrier's number-level campaign decision, then import the result using `templates/clearances.csv`. A trusted operator can load a provider export or an authorized backend job can generate it. The package consumes these decisions. Your carrier supplies the actual check and the approved validity window. Replace stale evidence and import denials and withdrawals before dialing. Both the originator and carrier must apply any later revocation and the carrier's delivery-time restrictions.

| CSV fields | Meaning |
| --- | --- |
| phone, sender_id, caller, campaign | Verified India mobile, FastQue's registered sender ID, exact assigned promotional caller in international format, exact campaign name. |
| consent_ref | Approved record matching FastQue, this number, AI voice and salon-demo outreach. Store the underlying evidence in the protected CRM. |
| scrub_ref | Provider evidence that this destination, channel, campaign and time are currently permitted. |
| valid_from, valid_until | Exact provider-approved window with timezone offsets. The dispatcher requires more than 1 minute of headroom. |
| decision | allow, deny or opt_out. A denial removes the matching route permission. An opt-out suppresses the number across all campaigns and cancels outstanding outreach tasks and future pilot demos for it. |

```sh
python -m fastque import-clearances /path/to/current-carrier-decisions.csv
python -m fastque suppress "+91<owner-mobile>"
```

The pilot schedules new calls from 11 AM to 6 PM IST, with a 1-minute closing buffer, and defaults to 10 daily attempts per sender. These are FastQue operating choices. The tighter carrier/recipient window controls. There is one attempt per number per campaign. The sample never automatically redials unanswered or ambiguous calls.

## 3. Connect the India voice route

1. Complete FastQue's sender registration, carrier onboarding and automated-calling declaration. Obtain confirmation that the exact 140-series caller can originate this approved promotional AI workflow through the Bolna integration. Keep carrier-side preference and time-window enforcement active.
2. In Exotel App Bazaar, create the outbound flow and set its Voicebot applet URL to `https://api.bolna.ai/exotel_callback`. In Bolna, connect the Exotel account and outbound app ID. Associate the assigned caller with the approved agent. Keep raw audio recording off for the pilot and review provider-side transcript retention and access before live use. [Exotel's Bolna integration guide](https://docs.exotel.com/exotel-agentstream/bolna-voice-ai-and-exotel-integration-guide)
3. Create a bilingual Bolna agent. Select Hindi and English support for recognition and synthesis, and test speech in both languages. Paste the welcome message and the separate agent instructions from `agent/voice_prompt.md`. Enable interruption and put a short maximum duration on the provider flow. Disable provider-side retries and batching to preserve the local attempt policy.
4. Add the custom function from `agent/bolna_tool.json` under the agent's Tools tab. Replace the URL and bearer secret. All 4 tool fields are strings. The per-call attempt_key comes from user_data in the call context. Credentials belong in the tool configuration, outside the prompt. Publish the approved agent version. [Bolna function schema](https://www.bolna.ai/docs/tool-calling/custom-function-schema) · [Bolna outbound calls](https://www.bolna.ai/docs/api-reference/calls/make)
5. Run the WSGI app `fastque.web:application` on a persistent host behind HTTPS. The worker and endpoint must use the **same database path**. For local development use `python -m fastque serve` on loopback. For a Linux pilot, one option is Gunicorn behind your TLS proxy, e.g. `gunicorn --bind 127.0.0.1:8787 fastque.web:application` after installing Gunicorn. The only public application route needed here is `POST /voice/action`. Keep the database and operator CLI private to the FastQue team.
6. Copy `env.example` into your deployment's secret configuration. Set the variables in the process environment for both services. Keep the DB on persistent local storage with restricted access. Supply the approved caller, sender, campaign, agent ID, Bolna API key, and a separate random tool secret of at least 32 characters. A secret can be generated with `python -c "import secrets; print(secrets.token_urlsafe(32))"`. Select accounts and retention settings according to FastQue's actual provider agreement.
7. Add staffed times for each territory, at 10-minute boundaries. The rep calls the same salon business number at the confirmed time. Test first with authorized team numbers using the carrier-approved test route and then validate the exact commercial route with a permitted pilot recipient. Check that the assistant identifies itself, switches languages, honors stop requests and books the correct rep and time.
8. On the approved production route, set `FASTQUE_ENABLE_DIAL=yes`. Run `tick` periodically. Each tick refreshes pending executions and can submit one eligible call. Set the switch back to `no` to stop new submissions. Already submitted calls require action in the provider console if you need to stop them.

```sh
python -m fastque add-slot --city "Greater Noida" --rep "NCR rep" --start "YYYY-MM-DDT15:00:00+05:30"
python -m fastque tick
python -m fastque sync
python -m fastque report
```

Replace the date placeholder with a future date. Use the exact rep name from the CRM when a lead is assigned. For automation, run discovery daily per territory and refresh existing FastQue partners and carrier decisions before dispatch. A scheduler can invoke `tick` every minute in the configured environment. Keep one persistent DB per deployment. Dial only while the provider is enforcing the approved route and your CRM's consent feed is current.

## 4. Operate the calls and measure partner activation

The local system stores structured dispositions, dates, reps and evidence references. It does not ingest provider transcripts or recordings. Configure transcript and recording settings separately with your provider. On an owner-requested callback, the human rep follows the approved contact process for the requested time. A handoff is a task for the territory queue. A booked demo reserves a slot in the local calendar. The rep should check the report and export to the CRM.

```sh
python -m fastque report
python -m fastque export /path/to/partner-activities.csv
python -m fastque mark-stage 12 listed --ref ACTUAL-FASTQUE-LISTING-ID
python -m fastque mark-stage 12 activated --ref ACTUAL-FIRST-BOOKING-OR-QUEUE-EVENT
```

The example lead ID and references above are placeholders. The export contains UTC timestamps and human-readable statuses. In-call confirmations are spoken in IST. Source references accompany each lead; the CSV escapes formula-like text for safe spreadsheet use.

| Outcome | Sales action |
| --- | --- |
| booked | The assigned rep runs the 10-minute demo and demonstrates adding a walk-in plus an appointment. Record attendance in the existing CRM. |
| callback | Call at the owner's confirmed local time after rechecking eligibility. |
| handoff | The rep takes the question, e.g. pricing, a requested person, or an unavailable slot. |
| wrong_number / declined / opt_out | Correct the contact, close this campaign, or suppress the number globally, respectively. |
| review | Read the provider record with authorized access. Honor any opt-out immediately and resolve the business outcome in the CRM. |
| no-answer / busy / failed | Record the outcome. There is no unattended repeat dial. |

A submitted call has a platform execution ID and a separate sales outcome. The sync worker waits for a terminal provider status. A connected call without a recorded business result becomes review. A queued/in-progress provider status is never a booking. Booking uses only slots offered during that call, the appropriate city and rep, and an atomic slot update. Repeated delivery cannot allocate two demos. [Bolna execution status](https://www.bolna.ai/docs/api-reference/executions/get_execution)

A timeout during a call submission is ambiguous. The attempt stays claimed and the worker pauses new dispatches. Match it against the provider console using the local attempt reference. If the provider can establish an execution with matching agent, recipient and attempt_ref, run `python -m fastque reconcile ATTEMPT_ID EXECUTION_ID`. If the provider confirms it never placed the call, use `python -m fastque close-unplaced ATTEMPT_ID --provider-ref CASE_REFERENCE`. This closes the attempt without replaying it. Escalate unverifiable cases to the provider.

**Business metrics.** Track researched salons, newly permitted unique numbers, owners/managers reached, demos booked, demos attended, new partners listed, and new partners with their first genuine customer booking or walk-in check-in. Use the CRM for attendance, attribution and invoices. Compute booked demos per owner reached, activations per attended demo, and total voice/carrier/rep spend divided by activated salons. Use a consistent cohort and period; a zero denominator means the rate is unavailable. Count current partner activation outreach separately from new acquisitions.

## Push results to the FastQue CRM

`python -m fastque push-crm` sends every new call result and opt-out to the FastQue backend (`POST /api/v1/crm/partner-agent/results`). `tick` also pushes automatically when `FASTQUE_CRM_URL` is set; a CRM outage never blocks calling and unsent results wait for the next run. `push-crm --dry-run` only counts what is pending.

| Agent result | What appears in the Employee CRM |
| --- | --- |
| Salon | One lead per salon branch. An existing CRM lead with the same mobile, or the same name in the same city, is reused instead of duplicated. New leads go to the rep named in the source (employee code or exact full name), otherwise to the agent's own employee. |
| Every call | One logged call (outcome, time, duration, who answered) and a timeline entry. |
| booked | A 10-minute phone meeting with the demo rep, lead → Meeting scheduled. |
| callback | A scheduled call at the time the owner asked for, lead → Callback requested. |
| handoff / review | A task for the lead's rep (pricing follow-up, call the owner, arrange a time, or review the provider record). |
| declined / wrong number | Lead → Not interested / Invalid contact. |
| opt-out (spoken or `suppress`) | Lead → Not interested, the agent's open meetings, tasks and scheduled callbacks cancelled, and the number added to the platform do-not-contact list when the backend's consent ledger is configured. |

Each attempt is sent once per outcome. If the outcome later changes (for example a booked demo followed by an opt-out), the same CRM call, meeting and task are updated rather than duplicated. Fixture identifiers (`demo:...`) are never sent.

Backend settings (the route answers 503 until all three are set):

| Variable | Value |
| --- | --- |
| `PARTNER_AGENT_SYNC_ENABLED` | `true` |
| `PARTNER_AGENT_SYNC_SECRET` | A random secret of at least 32 characters, the same value as the agent's `FASTQUE_CRM_SECRET`. |
| `PARTNER_AGENT_EMPLOYEE_CODE` | The employee code of the CRM employee the agent acts as (owner of unassigned leads, author of its calls and tasks). |

Agent settings: `FASTQUE_CRM_URL` (the full HTTPS address of the route above; plain HTTP is accepted only for localhost) and `FASTQUE_CRM_SECRET`.

## Verification and deployment boundary

The offline tests cover consent and preference gating, shared contacts, cap and India time, concurrent claims, slot conflicts, replay, scoped tool authorization, wrong branch protections, opt-outs, CSV handling, Overpass fixtures, the Bolna request contract and the CRM push. The backend side of the CRM push is covered by `apps/backend/test/partner-agent-sync.e2e-spec.ts`. The maintainers also ran the XLSX importer twice against Nitesh's 598-row Greater Noida workbook. This release was exercised locally. Live discovery results depend on the source and the live audio/phone network requires FastQue's accounts and the carrier-approved route. No outbound calls, signups or messages were sent during development. The archive contains no real salon phone numbers from the workbook, account credentials or private lead database.
