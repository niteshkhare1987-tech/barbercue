# Switching it on, and testing on real phones

## Flags (all off by default)

| Where | Name | Effect |
| --- | --- | --- |
| Backend | `FIELD_TRACKING_ENABLED=true` | Turns the API on. Off: every route answers 404 and phones stop |
| Backend | `FIELD_TRACKING_OCR_ENABLED=true` | Reads shop names; needs about 200 MB spare memory while reading |
| Web build | `NEXT_PUBLIC_FIELD_TRACKING_ENABLED=true` | Shows Field Intelligence, and Capture Salon Visit on the employee website |
| Web build | `NEXT_PUBLIC_MAP_TILE_URL` | Map tile provider for real use |
| Mobile build | `FASTQUE_FIELD_TRACKING_BUILD=true` | Adds the native permissions |
| Mobile build | `EXPO_PUBLIC_FIELD_TRACKING_ENABLED=true` | Shows the employee screens |

**A new native build is required on both phones.** An over-the-air update cannot add background location. The
two build profiles set both mobile values:

```
cd apps/mobile
eas build --platform android --profile field-tracking-android
eas build --platform ios --profile field-tracking-ios
```

The first gives an APK to install directly; the second goes to TestFlight. Neither has been built yet, and
builds may cost money. Point them at a server that already has the feature on; check which server the EAS
"preview" and "production" environments use first.

## Web first

Steps 1 to 4 below are enough to use visit capture from the phone's browser, with no app build. Test it once on
an Android phone (Chrome) and an iPhone (Safari): sign in at `/employee`, tap Capture Salon Visit, agree, allow
camera and location, take a photo at a registered salon, submit, and check it under Field Intelligence > Salon
visits. Routes, live positions and automatic tracking start only with the new app.

## Order

1. Merge. Nothing changes for anyone.
2. Back up the database, then run the migration (it only adds tables and columns).
3. Switch on the backend flag, then the web flag. Check private photo storage is set up.
4. Check Settings: hours, retention, who may view.
5. Build the phone apps, switch on **one** test employee, run the tests below.
6. Complete the store declarations, then switch on more employees.

To stop everything: `FIELD_TRACKING_ENABLED=false`. No data is removed.

## Tests on a real phone

Set the test employee's hours to cover now. Keep Field Intelligence open on a computer.
Do the list on Android **and** on iPhone.

| # | Do this | Expect |
| --- | --- | --- |
| 1 | Sign in as a customer and as a salon owner | No location notice, no capture button, no tracking notification |
| 2 | Sign in as the employee | The notice appears; nothing is recorded yet |
| 3 | Agree, allow precise location "While using the app" | "Location is on"; notification (Android) or blue indicator (iPhone); appears on the live map in about 2 minutes |
| 4 | Lock the phone and walk or drive for 20 minutes | The route follows you with no long gap |
| 5 | Stand still for 15 minutes | Status becomes Stationary; fewer points |
| 6 | Aeroplane mode for 10 minutes while moving, then off | The missing part of the route fills in |
| 7 | At a registered salon, tap Capture Salon Visit | Camera only, no gallery; the correct salon and distance; photo visible to the manager |
| 8 | Capture a visit without internet, then reconnect | "Saved on this phone", then it is sent once, with the original time |
| 9 | Photograph the same picture twice | A flag under To review |
| 10 | Switch phone location off, wait, then open the app | "Tracking disabled" and an alert |
| 11 | Remove the permission in settings, open the app | The app explains; the manager sees it |
| 12 | Android: a fake-GPS app on a test phone | "Possible fake GPS app" |
| 13 | Swipe the app away for 25 minutes | iPhone: stops, interruption alert. Android: note what your brand does |
| 14 | Set hours to end in 10 minutes, sign out and in, lock the phone | Stops by itself; notification gone |
| 15 | Sign out during working hours | Stops at once |
| 16 | Next working day, do not open the app | A reminder at the start time; tracking starts when opened |
| 17 | Note battery % before and after a full day | Decide whether it is acceptable |

On Android set Settings > Apps > FastQue > Battery to "Unrestricted" first, and repeat test 4 on every phone
brand your staff use.
