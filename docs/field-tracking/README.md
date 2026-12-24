# Field sales tracking and visit verification

Records where FastQue's own field sales employees are during working hours, lets them photograph the
salon they visit with one button, and shows managers both in **Admin > Field Intelligence**.
Everything is off until switched on (see [SETUP_AND_DEVICE_TESTS.md](SETUP_AND_DEVICE_TESTS.md)).

- [OS_LIMITATIONS.md](OS_LIMITATIONS.md): what Android and iOS do not allow
- [PRIVACY_AND_STORES.md](PRIVACY_AND_STORES.md): what is collected, retention, store declarations
- [SETUP_AND_DEVICE_TESTS.md](SETUP_AND_DEVICE_TESTS.md): flags, rollout order, tests on real phones
- [COMPLETION.md](COMPLETION.md): what is verified and what is not

## How it works

1. An admin or co-founder switches an employee on in Field Intelligence > Settings.
2. The employee signs in, reads the notice and agrees. The phone asks for location permission.
3. During working hours tracking starts by itself when the app is open, and continues when the app is
   minimised or the phone locked. The phone shows a notification (Android) or blue indicator (iOS).
4. Locations are saved on the phone and uploaded in batches. Without internet they wait, for up to 72 hours.
5. **Capture Salon Visit** opens the camera (no gallery), adds employee, position, accuracy and time, and
   the server picks the nearest registered salon inside the allowed distance.
   The same button is on the employee website (`/employee`), so visits can start before the new phone app exists.
   The website records a location only while its camera page is open: no route, no live position.
6. Tracking stops at the end of working hours, or at once on sign-out.

## Parts

| Part | Where |
| --- | --- |
| Shared rules, settings, types | `packages/shared/src/field-tracking.ts` |
| Database (additive) | `apps/backend/prisma/migrations/20261227000000_field_tracking` |
| API, checks, reports, clean-up | `apps/backend/src/field-tracking/` |
| Phone tracking and offline queue | `apps/mobile/lib/field/` |
| Employee screens | `apps/mobile/components/employee/Field*`, `screens/employee/CaptureVisitScreen.tsx` |
| Dashboard | `apps/web/components/admin/field-intel/` |
| Visit capture on the employee website | `apps/web/components/crm/CaptureVisit.tsx` |

Visits are the existing CRM visits (`EmployeeCrmVisit`) with a capture record attached, so leads,
onboarding and activation figures come from the CRM and are not kept twice.

## Security

- The server, not the app, decides who may be tracked: field role, employee sign-in, switched on by an
  admin, notice accepted, inside working hours. Customers, salon owners and everyone else are refused.
- Background uploads use a separate token that can only upload locations for that one working day. It
  cannot read anything. The server drops points outside the working day.
- Routes can be seen by platform admins, co-founders and (switchable) sales managers. HR and read-only
  viewers cannot see them. Only admins and co-founders change settings.
- Photos are in private storage and are only served through the authorised API.

## Suspicious activity

Checks: fake-GPS marker (Android only), impossible speed, unusual movement, wrong phone clock, identical
or very similar photos, repeated visits, visit away from the salon or from the tracked route, permission
withdrawn, location switched off, interruptions, and a shop name on the photo that does not match.

A flag is only a reason to look. The page says so, and a manager marks each one "Looks fine" or
"Confirm problem". Nothing is decided automatically.

Reading shop names (Tesseract, on our own server) understands English letters only and misses many real
boards: unusual lettering, glare, Hindi. In a small check with eight drawn boards it read six. An unread
board is shown as "no text found" and never flagged.

## Technical choices

- **No PostGIS.** The brief suggested it. The repository rule is standard PostgreSQL, and distance maths on
  indexed latitude/longitude is enough for this number of employees and salons.
- **Leaflet instead of MapLibre.** The admin dashboard already uses Leaflet with OpenStreetMap; a second
  map library would add weight for nothing. OpenStreetMap's public tile server is not meant for heavy
  use: set `NEXT_PUBLIC_MAP_TILE_URL` to a tile provider before wide use.
- **Live updates** go over the existing realtime connection ("something changed", never the location
  itself), with a refresh every minute as a fallback.

## Running cost

No paid service is required, but **the database will be busier**. Production runs on Neon, which charges
for the time the database is awake. Phones uploading every minute keep it awake through the working day:
roughly 9 h x 26 days x 0.25 CU = about 58 CU-hours a month (an estimate, not a measurement). Raising
"Send every ... seconds" in Settings (up to 900) lets it sleep more; the live map is then that much older.
An open live map also asks the server every minute.

## Defaults (change in Field Intelligence > Settings)

| Setting | Default |
| --- | --- |
| Working hours | 10:00 to 19:00, Monday to Saturday, Indian time; can differ per employee |
| Location while moving / standing still | every 45 s / every 3 min |
| Upload | every 60 s |
| Allowed distance from salon | 75 m |
| Weakest GPS accepted | 100 m |
| Fastest believable speed | 150 km/h |
| Offline / interruption alert | 10 min / 20 min |
| Same salon again needs review | within 4 h |
| Location history / photos deleted | after 90 days / 180 days |
| Sales managers may view | yes |
