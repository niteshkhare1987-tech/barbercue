# Completion table (24 December 2026)

**Verified** = automated tests or checked in a browser with sample data. **Not verified on a phone** = written, and
its logic tested with a simulated phone, but never run on a real Android phone or iPhone. No phone, emulator or
app build was available.

| Requirement | Status |
| --- | --- |
| Only authorised employees tracked, enforced by the server | Verified |
| Notice and agreement before anything is recorded | Verified (server); screen not verified on a phone |
| Automatic start, background running, stop at sign-out and end of hours | Not verified on a phone |
| 30 to 60 s moving, 2 to 5 min still | Logic verified; real timing and battery use not verified on a phone |
| Saved without internet, sent later, no duplicates | Logic and server verified; not verified on a phone |
| Capture Salon Visit: camera only, automatic details | Logic and server verified; real camera not verified on a phone |
| Capture Salon Visit on the employee website | Verified in a browser with a stand-in camera and position; not verified on a phone's browser |
| Nearest registered salon, 20 to 500 m limit (default 75 m) | Verified |
| Always-visible tracking indicator | Not verified on a phone |
| Live map, statuses, alerts, route playback, visits with photos | Verified in a browser, desktop and phone width |
| Filters, daily/weekly/monthly reports, Excel and CSV | Verified |
| Leads, onboarding and activation from the CRM | Verified (tests) |
| Suspicious activity report with manager review | Verified; fake-GPS detection not verified on a phone |
| Shop-name reading | Works, but limited: English only and misses many boards. Not tried on real storefront photos |
| Automatic deletion after retention | Verified (tests) |
| Only the needed native permissions, only in the field build | Verified in generated settings; no build made |
| MapLibre and PostGIS | Not used, on purpose (see README) |
| Load with many employees; real database cost | Not measured |

## Needs the owner

- Approval to push, migrate the live database, make the two app builds (may cost money) and submit to the stores
- The phone tests in [SETUP_AND_DEVICE_TESTS.md](SETUP_AND_DEVICE_TESTS.md)
- Legal check of the employee notice, updated privacy policy, store declarations, review video
- Confirming working hours, retention and whether sales managers may see routes
- A map tile provider for everyday use

## Tests run (after merging the main project up to #684)

Backend 2,923 passed (42 skipped); field tracking against a real PostgreSQL 37 passed; CRM and employee
database tests 27 passed (3 skipped); shared 957 passed; the full migration chain passes. Mobile 762 passed and
1 timed out in the busy full run (offers screen, not part of this work); it passes on its own. Website 1,830
passed, 5 failed: all in `ArrivalAlertOverlay.test.jsx`, whose fake speech engine has no `getVoices`, which
`lib/voice-preference.ts` calls. This work changes neither file. The production website build succeeds.
