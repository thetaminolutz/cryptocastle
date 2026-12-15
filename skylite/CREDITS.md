# Credits

## Code libraries (bundled with the app, nothing is loaded from a CDN)
- **three.js** 0.170.0, MIT licence: https://threejs.org. This includes the `Sky` shader from the three.js examples (MIT; based on Preetham et al.'s analytic sky model).
- **@dimforge/rapier3d-compat** 0.14.0, Apache-2.0: https://rapier.rs (crash debris physics; loaded lazily, included in the offline download).

## Assets
Every visual and sound asset in Skylite is **generated procedurally in code** at runtime or at build time. No third-party images, models, textures, sounds or fonts are included.
- Terrain, trees, airports, runway markings, aircraft models and liveries: generated in `src/world` and `src/render`.
- Instruments, HUD and glass cockpit: drawn on a 2D canvas (`src/ui`).
- App icons: drawn by `scripts/gen-icons.mjs`.
- Sounds: synthesised live with the Web Audio API (`src/audio/audio.ts`).
- Text uses the system font of the device.

## Names
All airlines, liveries, airports, aircraft names and registrations are fictional. Any resemblance to real ones is unintended. No real logos are used.
