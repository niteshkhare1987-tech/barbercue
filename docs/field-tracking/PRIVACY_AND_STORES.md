# Privacy, retention and store declarations

This is engineering guidance, not legal advice. Have the employee notice checked against India's data
protection rules (DPDP Act) and your employment terms before switching anyone on.

## What is collected, only from switched-on field employees

| Data | Why | Kept |
| --- | --- | --- |
| Position, accuracy, speed, time, fake-GPS marker | Routes, distance, visit checks | 90 days (7 to 365) |
| Permission and location on/off changes, interruptions | Explain gaps | Same as locations |
| Storefront photo, position, time | Proof of visit | Photo 180 days (30 to 1095); the visit stays in the CRM |
| Text read from the photo | Compare shop name | With the visit |

Deletion runs automatically on the server. Customers and salon owners are never asked and are refused by the
server. Nothing is recorded outside working hours. Photos may show passers-by: ask staff to photograph the
board, not people.

The website takes a position only while its camera page is open.

The employee sees the full notice before anything is recorded and must agree. If its text changes, raise
`FIELD_NOTICE_VERSION` in the shared package and everyone is asked again.

## Google Play

The app does **not** request `ACCESS_BACKGROUND_LOCATION`. It uses a visible foreground service, so the
background-location form is not expected, but the foreground-service one is:

1. Play Console > App content > **Foreground service permissions** > Location. Suggested text: "FastQue field
   sales employees record their work route during working hours. Tracking starts when the employee opens the
   app during working hours after agreeing to an in-app notice, shows a permanent notification, and stops at
   the end of working hours or on sign-out. Customers cannot use it."
2. Attach a short screen recording: notice, agree, permission, notification, locked phone, sign-out.
3. **Data safety**: precise location and photos, collected, linked to the user, for app functionality; not
   shared, not for advertising. Say that it applies to employees.
4. Give reviewers a test employee sign-in, switched on, with working hours that cover the review.

## App Store

The build adds the `location` background mode and keeps "While Using" permission; it never asks for "Always".

1. Review notes: explain that background location is only for FastQue's employees during working hours after
   agreement, that the blue indicator is shown, and how to reach the screen. Attach the same recording.
2. **App Privacy**: precise location, photos, user ID; linked to the user; app functionality; no tracking.
3. Apple may ask why an employee feature is in a public app. If it is refused, the alternatives are
   TestFlight or a private (unlisted / Apple Business Manager) app for staff.

Approval is decided by Google and Apple and cannot be promised. Update the public privacy policy before submitting.
