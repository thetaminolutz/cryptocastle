# Moonward

An original one-finger arcade game for iPad. Nilo, a small jellyfish, drifts up from a
deep-sea trench to the moonlight; you steer a glowing pearl and knock everything out of the way.

- 20 zones in 5 regions, each a restart point, plus an endless mode with shuffled zones.
- Collect ten sparks to charge a pulse. Double tap, tap with a second finger, or press its button.
- Portrait and landscape. No ads, no network calls. All art and sound are made in code.

**Offline on the iPad:** open `/moonward/` on the published site in Safari, wait for
"Ready to play offline", then Share → Add to Home Screen.

**Run locally:** `python3 -m http.server` in the repository root, then open `/moonward/`.

| File | What it holds |
|---|---|
| `zones.js` | Zone layouts and region colours (edit this to add or tune zones) |
| `game.js` | Rules, physics set-up, input, menus, drawing order |
| `art.js` / `sound.js` | Sprites and scenery / synthesised music and effects |
| `sw.js` | Offline cache. Raise `VERSION` whenever a file changes |
| `matter.min.js` | matter-js 0.20.0 physics library, MIT licence, © Liam Brummitt and contributors |
