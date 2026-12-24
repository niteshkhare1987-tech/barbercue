# What the phones do not allow

These come from Android and iOS and cannot be fixed in the app.

| Situation | Android | iPhone |
| --- | --- | --- |
| Starting | Only while the app is on screen. The app must be opened once each working day; it sends a reminder at the start time. | Same |
| Minimised or locked | Continues, with a permanent notification | Continues, with the blue location indicator |
| Swiped away / force-closed | Usually continues; some brands kill it | Stops until the app is opened again |
| Phone restarted | Stops until the app is opened | Same |
| Battery savers (Xiaomi, Oppo, Vivo, Realme, Samsung and others) | May stop it. Set FastQue to "Unrestricted" / "No restrictions" | Low Power Mode can make updates rarer |
| Permission withdrawn in settings | Android closes the app; reported when next opened | Reported when next opened or checked |
| Phone location switched off | Nothing can be recorded; reported when next checked or opened | Same |
| Fake GPS | The phone tells us when a location is marked as mock. Modified phones can hide it. | No such marker; only movement checks apply |
| 45 s / 3 min timing | A target. The phone may deliver later or in groups. | iOS ignores requested times; the app thins what arrives |
| Approximate location only | Reported as "not precise" | Worked out from the poor accuracy |

When a phone goes silent the server cannot know why. It raises an "interruption", which may simply mean no
internet or a flat battery.

Other behaviour to know:

- **Standing still saves uploads more than GPS.** Android still samples at about the moving rate, because
  slowing it down in the background is not reliable. Battery use has not been measured.
- **Sign-out without internet** stops the phone at once, but the server only sees the day end at closing
  time, so an interruption may appear.
- **Opened without internet**, the app may show the sign-in page while tracking still runs, with the visible
  notice, until working hours end.
- **Unsent locations and visits** are deleted from the phone after 72 hours.
- **Employee website:** it can capture visits, but a browser cannot track in the background, so there are no
  routes, no live position and no interruption alerts. Without internet the photo stays on the open page and
  is lost if the page is closed. A browser cannot prove that a camera or position is real, so treat a website
  visit as weaker proof than an app visit.
- The new employee screens are in English.
