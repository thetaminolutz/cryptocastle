# Skylite — offline flight simulator for iPad

Skylite is a flight simulator that runs in the browser and is built for an iPad Air (M1) in Safari, in landscape, with touch controls. Keyboard and gamepad also work. Once the app is installed and downloaded it runs **100 % offline**: no CDN, no API, no login, no analytics, no online fonts.

- Physics: custom 6-DOF blade-element flight model at a fixed 120 Hz, with an ISA atmosphere, propeller blade elements, ground effect, stalls and spins, and gear suspension with tyre friction.
- World: 200 × 200 km, generated from a fixed seed and streamed in Web Workers. It has 7 regions and 17 fictional airfields.
- Aircraft: 10 (trainer, glider with winch launch, aerobatic, bush plane on wheels/floats/skis, piston twin, amphibian water bomber, airliner with autoland, afterburning jet), hangar and paint shop.
- Navigation: VOR/DME and ILS at the airfields, GPS direct-to, moving map; autopilot with HDG/NAV/APP/ALT/VS/A-THR and autoland; failures menu.
- Flight school (12 lessons), 8 challenges, a daily challenge, career with charter jobs, AI traffic (with mid-air collisions), ATC radio, logbook with 28 achievements, photo mode.
- Crashes: airframe built as a graph of parts with joint strengths; parts break off as Rapier rigid bodies; smoke, fire, dust, sparks, splashes, ground marks; accident report; slow-motion replay; rewind; Crash Lab.
- Stack: TypeScript, Vite, Three.js (WebGL2), Rapier (WASM) for debris.

See `PROGRESS.md` for what is built and what is still to come, and `CREDITS.md` for asset sources.

## Run locally

```bash
cd skylite
npm ci
npm run dev        # http://localhost:5173 (offline download is disabled in dev)
npm test           # flight-model tests (vitest)
npm run build      # production build into dist/ + offline manifest + service worker
npm run e2e        # browser test at 1180×820 with touch, including an airplane-mode reload (needs Playwright + Chromium)
npm run memtest    # 30-minute memory test (MINUTES=n to change); writes test-results/memory.json and .csv
```

Before trusting it on the device, go through `IPAD_CHECKLIST.md`: it lists what only a real iPad can show.

## Deploy to GitHub Pages (step by step)

This repository already hosts *Duskmere* at the site root. The workflow `.github/workflows/deploy.yml` builds both apps and publishes Skylite under `/skylite/`.

1. Push the code to GitHub.
2. On GitHub, open the repository's **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Merge into `main` (or run the workflow by hand under **Actions → Deploy to GitHub Pages → Run workflow**).
4. Wait for the workflow to go green. The simulator is then live at
   `https://<your-user>.github.io/<repo-name>/skylite/`
   (for this repository: `https://thetaminolutz.github.io/cryptocastle/skylite/`).

All paths are relative, so the build works under any sub-path. Skylite needs no special headers (no COOP/COEP, no SharedArrayBuffer).

## Install on the iPad (step by step)

1. Open the address above in **Safari** on the iPad. It must be Safari: other iPad browsers cannot add a web app to the Home Screen.
2. Tap the **Share** button (square with an arrow) → **Add to Home Screen** → **Add**.
3. Open **Skylite from the Home Screen icon**. It now runs full screen as its own app, with its own storage.
4. In the main menu, tap **Download for offline flight** on the *Offline* card. A progress bar shows the download. Every file is checked against its SHA-256 checksum. Only when all files have passed does the card say **"Ready for offline flight"**.
5. Test it: switch on airplane mode, close Skylite completely (swipe it away in the app switcher), then open it again from the Home Screen.

Notes:
- Do the download inside the installed app (step 4). The app installed on the Home Screen and the Safari tab do not share their storage.
- Skylite asks the browser for persistent storage, and the Offline card shows whether it was granted. If it was not, iPadOS may clear the data of web apps that have not been opened for several weeks. Open the app now and then, and use **Settings → Export save file** to back up your progress.
- Updates: when you open the app while online, it quietly downloads and checks a newer version. The update is applied the **next time you start the app**, never during a flight. Saves and settings are kept, because they live in IndexedDB and localStorage, not in the file cache.

## Controls (touch)

| Control | Function |
|---|---|
| Stick (bottom right) | Pitch and roll. Pull down on the screen = nose up. |
| Throttle lever (bottom left) | Stays where you leave it. |
| Rudder slider (bottom centre) | Springs back to centre. Steers on the ground. |
| Buttons | Brakes (hold), parking brake, flaps ▲/▼, gear, spoilers, trim ▲/▼ (hold), engine start/stop; Scoop / Drop on the water bomber |
| Top bar | Pause, 1st/3rd person, camera cycle, HUD, autopilot, rewind 10 s, tablet (map & nav, autopilot panel, radio/ATC, info, failures) |
| Hook button (jet only) | Tailhook for carrier landings |
| Drag empty screen | Look around / orbit. Pinch to zoom. |
| Tap the panel (cockpit view) | Flip the switches |

To move or resize the controls, open **Pause → Edit control layout**. Settings also offer left-handed mode, stick sensitivity and curve, and tilt steering (with calibration).

Keyboard: arrows = stick, Z/X = rudder, PgUp/PgDn = throttle, F/R = flaps, G = gear, B or Space = brakes, Home/End = trim, C = camera, V = 1st/3rd person, A = autopilot, Q = scoop, D = water drop, J = tailhook / glider winch release, O = photo mode, Backspace = rewind, P/Esc = pause, T = tablet, ` = debug overlay.
