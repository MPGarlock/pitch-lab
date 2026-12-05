# Pitch Lab ⚾🥎

A phone-first softball pitching analyzer. Call the pitch type and target, film it, and get:

- **Body tracking** (on-device MediaPipe Pose): auto phase marks (12 o'clock, foot plant, release, follow-through), stride %, trunk lean, hand vs. hip at release, front knee, head travel, arm-path drift
- **Ball tracking**: ball path overlay, late break, auto location from behind-catcher view
- **Pitch speed**: release→glove timing and ball-tracking estimates, or a radar reading
- **Session trends**: accuracy, miss tendency, speed trend, change-up gap, timing vs. accuracy
- **Player reports**: import Blast CSV exports and Rapsodo numbers, auto-suggested top-3 priorities, trend charts, coach notes, print/save as PDF
- **Game tracking**: pitch-by-pitch scoring with count, outs, runners, in-play results, steals/wild pitches, undo, box score, pitch counts, pitch mix and spray chart
- **Team & lineup**: roster (number, positions, bats/throws), batting-order builder with positions and starting pitcher, shared to the scorer's device by text link or the team relay; scored games flow back into season batting (AVG/OBP/SLG/OPS) and pitching stats
- **Coach play calling**: call sheets for defense (pitch + location, plays) and offense, printable coded wristband cards (A/B/C), one-tap call pad, and calls pushed to catcher/pitcher iPhones and their paired Apple Watches
- Live in-app camera, phone-camera / slo-mo upload, works offline once loaded

Everything runs in the browser — no server, no uploads. Pitch logs stay on the device (use **Download CSV** to back up).

## Publish with GitHub Pages
1. Create a repo (e.g. `pitch-lab`) and upload every file in this folder, keeping the `mp/` folder.
2. Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root → Save**.
3. Open `https://<your-username>.github.io/pitch-lab/` on your phone.
4. iPhone: Safari → Share → **Add to Home Screen**. Android: Chrome menu → **Install app**.

When you update files, bump `VERSION` in `sw.js` so phones pick up the new version.

## Credits
Pose model and runtime: [MediaPipe Pose](https://www.npmjs.com/package/@mediapipe/pose) (Apache-2.0), shipped gzip+base64 in `mp/`.

## Watch relay setup (one time, about 10 minutes)
Coach calls reach players' watches through a tiny free Cloudflare Worker in `relay/worker.js`. It stores push subscriptions and sends encrypted Web Push messages; it never stores calls.

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com).
2. **Storage & Databases → KV → Create** a namespace named `pitchlab`.
3. **Workers & Pages → Create → Worker**, name it `pitchlab-relay`, deploy the starter, then **Edit code**: replace everything with the contents of `relay/worker.js` and **Deploy**.
4. In the Worker's **Settings → Bindings → Add → KV namespace**: variable name `PL`, namespace `pitchlab`. Save and deploy.
5. Open the Worker's URL (like `https://pitchlab-relay.<you>.workers.dev`). You should see `{"ok":true,...}`.
6. In Pitch Lab on the coach's phone: **Coach → Watches**, paste the URL, choose a team code and PIN, tap **Connect**, then **Send test call**.
7. On the catcher's and pitcher's iPhones: add Pitch Lab to the Home Screen, open it from there, **Coach → Receive calls**, enter the relay URL and team code, pick the role, and allow notifications. Make sure the Apple Watch mirrors Pitch Lab notifications (Watch app → Notifications).

The same relay also shares the lineup with scorers and collects scored games for Team stats. If you set the relay up before Dec 4 (version 8), paste the latest `relay/worker.js` again and deploy.

Notes: notifications show on the watch when the iPhone is locked and within Bluetooth range, or when the watch is on Wi-Fi/cellular. A new receiver can take up to a minute to appear in the count. Check your event's rules before using electronic signals in games.
