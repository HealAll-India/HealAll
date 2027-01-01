# HealAll for iPhone

A native SwiftUI app on the same API, accounts and moderation as the website.
iOS 17 and later, no third-party packages. Open `HealAll.xcodeproj` in Xcode 26
or later (Apple accepts uploads built with nothing older) and press Run.

## Why native and not a wrapped website

Apple's guideline 4.2 turns down apps that aren't "beyond a repackaged website".
The Android app can be a Trusted Web Activity because Google allows it. This one
can't, so every main screen is built with Apple's own controls. Only the terms
and policies open as web pages.

| App Review guideline | How the app meets it |
| --- | --- |
| 4.2 minimum functionality | Native screens, Apple Maps, camera, push, quick actions, dark mode, Dynamic Type |
| 1.2 user-generated content | Members approve every request before it shows. Report and block on requests, comments, messages and profiles. A blocked member disappears at once. Contact address in the app |
| 4.8 login services | Only HealAll's own email code is offered, so no second login service is needed. Adding Google sign-in would mean adding Sign in with Apple too |
| 5.1.1(v) accounts | What HealAll is and its announcements can be read without an account. Requests need one, because they come from real people in need. Me > Delete account deletes it for good |
| 5.1.2, 5.1.5 | Location is asked for once, on a tap, only to fill in a form |
| 4.5.4 push | Off until the member turns it on. Never contains what someone wrote |

## Layout

- `HealAll/App`: start-up, tabs, links and notifications, who is signed in
- `HealAll/Core`: the API client, its models, the Keychain session
- `HealAll/Features`: one folder per screen
- `HealAll/Shared`: colours, badges, small views
- `Config`: Info.plist and entitlements

New files are picked up by Xcode without touching the project file.

## Test

Unit tests need nothing. The UI tests drive the app against a real API on your
Mac, filled with made-up people:

```bash
# from backend/, with its environment active and Postgres running
alembic upgrade head
PYTHONPATH=. python ../ios/scripts/seed_test_data.py
S3_ENDPOINT_URL=http://localhost:8099 uvicorn app.main:app --port 8000 2>&1 | tee /tmp/api.log
# in another terminal
python3 ios/scripts/test_helper.py /tmp/api.log
```

Then press Command-U in Xcode. To run the app itself against that API, tick
`-apiBaseURL http://localhost:8000` in the scheme's launch arguments. Release
builds ignore it and always use `https://api.healallindia.com`.

`.github/workflows/ios-ci.yml` does all of this on every pull request that
touches `ios/`, and keeps screenshots of each screen for a week.

Announcements, societies and joining without a code show only when the server
supports them. The tests ask the server which it has, and check those screens
only then, with a second API on port 8001 that has sign-up's bot check on. So
also run the workflow by hand on a branch with that server code.

To check the live site instead, run that workflow by hand with **live** ticked.
It stays signed out and only reads: it opens the app in the simulator, and
compares the live API with the code in the repo.

## Release

Not set up yet: it needs a paid Apple Developer membership, a signing team, and
`aps-environment` switched to `production` (Xcode does that when it archives).
