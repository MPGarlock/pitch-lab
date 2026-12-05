# Pitch Lab ⚾🥎

A phone-first softball pitching analyzer. Call the pitch type and target, film it, and get:

- **Body tracking** (on-device MediaPipe Pose): auto phase marks (12 o'clock, foot plant, release, follow-through), stride %, trunk lean, hand vs. hip at release, front knee, head travel, arm-path drift
- **Ball tracking**: ball path overlay, late break, auto location from behind-catcher view
- **Pitch speed**: release→glove timing and ball-tracking estimates, or a radar reading
- **Session trends**: accuracy, miss tendency, speed trend, change-up gap, timing vs. accuracy
- **Player reports**: import Blast CSV exports and Rapsodo numbers, auto-suggested top-3 priorities, trend charts, coach notes, print/save as PDF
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
