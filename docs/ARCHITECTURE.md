# Architecture

## Framework choice

**React Native + Expo (SDK 57) + TypeScript**, building real native binaries via
Expo Prebuild / EAS Build. Not a web wrapper: the UI is native views, the
animation runs on the platform's own UI thread, and the ships-as-a-binary path
is `expo prebuild` → Xcode/Gradle.

Why this over the alternatives:

| Option | Verdict |
| --- | --- |
| **React Native + Expo** | Chosen. One TypeScript codebase for both platforms; the physics engine is plain TypeScript so it is testable in Node with no simulator; Reanimated puts the per-frame transform work on the UI thread; EAS gives a release pipeline for both stores. |
| Flutter | Equally capable, but the numeric core and its test suite would be Dart, and the brief explicitly prefers React Native + TypeScript absent a technical reason to deviate. There is none here. |
| Native twice (Swift + Kotlin) | The physics would have to be written and verified twice — the exact duplication this app cannot afford, since the whole product is the correctness of one calculation. |
| Web / Capacitor / PWA wrapper | Not the original target, but an **Expo web target was added for Linux desktop** (see below). |

A web target was later added so the app also runs on Linux desktops:
`react-native-web` renders the same screens, while the race stage switches to a
real-time **three.js/WebGL** scene (`src/ui/components/RaceView.web.tsx`,
resolved by Metro on web) using a Blender-authored car model. The WebGL camera
is orthographic with horizontal pixels-per-metre equal to `pixelsPerMeter` from
`core/view/camera.ts`, and has no yaw — so screen-x stays a linear function of
world metres for both lanes and the one-world-scale invariant is preserved
exactly. Native builds keep the SVG/Reanimated `RaceView.tsx`.

The app needs no network at runtime. Reference datasets are bundled JSON,
imported statically, so the full library is resident before the first frame.
There is no backend, no account, no analytics, and no race history.

## Module layers

Dependencies point strictly downwards. Nothing in `src/core/` imports React,
React Native, or any Expo module — which is why the entire engine is testable in
a plain Node environment and why the same code could be lifted to another
runtime unchanged.

```
                      App.tsx
                         │
        ┌────────────────┴────────────────┐
        │                                 │
   ui/screens/                       state/
   ui/components/  ◄───────────────  clock.ts
        │                            useRaceController.ts
        │                                 │
        └────────────────┬────────────────┘
                         ▼
                      core/            ← no React, no RN, no Expo
        ┌────────────────┼────────────────┐
        │                │                │
    physics/          curves/          view/
    trajectory.ts     registry.ts      camera.ts
    extrapolation.ts  normalize.ts
    race.ts           schema.ts
        │                │
        └────────┬───────┘
                 ▼
             numeric/            units.ts  constants.ts
             pchip.ts            format.ts  validation/
             integrate.ts
             monotonic.ts
             smoothing.ts
```

### `src/core/numeric/` — mathematics

Domain-free primitives. `pchip.ts` is the important one: a monotone cubic
Hermite spline (Fritsch–Carlson) that additionally exposes an **exact analytic
antiderivative**. Because a PCHIP segment is a cubic, its integral has a closed
form, so the trajectory integrator has no step size and accumulates no
integration error.

`monotonic.ts` uses isotonic regression (PAVA) rather than a running maximum to
enforce a non-decreasing speed curve: PAVA is the least-squares-closest
monotone sequence, so one bad sample is pooled locally instead of dragging the
whole tail upward.

### `src/core/curves/` — reference data

`schema.ts` defines the stored curve format and the provenance contract;
`rawRun.ts` defines the ingestion format; `normalize.ts` turns validated raw runs
into normalized `(u, p)` curves and combines them into medians; `registry.ts`
resolves an entered time and speed window into one curve plus its provenance.

### `src/core/physics/` — the engine

`trajectory.ts` (one car), `extrapolation.ts` (terminal-acceleration fit),
`race.ts` (two cars, snapshots). Pure functions of the setup; no clock, no
frame, no animation. See `PHYSICS.md`.

### `src/core/view/camera.ts` — world scale

The camera lives in `core`, not in the UI, precisely so the "one world scale"
invariant is unit-testable. There is no gap-exaggeration factor anywhere in the
app; `camera.test.ts` asserts that the drawn gap and the drawn car length stay
in exact physical proportion at every zoom level.

### `src/state/` — playback

`clock.ts` is a monotonic playback clock: elapsed time comes from
`performance.now()`, never from a frame counter, and paused time is banked once
at the pause instant. `useRaceController.ts` bridges it to React, splitting the
loop into a per-frame path (shared values, no re-render) and a ~11 Hz path
(telemetry text). Both read the same `race.stateAt(t)`.

### `src/ui/` — presentation

Two screens and a handful of components. The race view derives everything from
the shared position values inside worklets, so playback never re-renders React.

### `tools/ingest/` — data pipeline

Node-only. Never imported by the app. See `DATA_PIPELINE.md`.

## Data flow for one race

```
SetupScreen
  │  raw text
  ▼
validateRaceInput()                  → field-addressed errors / warnings
  │  ValidatedRaceInput
  ▼
windowToMs()                         → speeds in m/s, once, at the boundary
  │
  ▼
buildRace(DATASET_LIBRARY, setup)
  ├── resolveCurve()   per car       → bracket blend + provenance
  ├── new Trajectory() per car       → PCHIP spline, terminal fit, x(T)
  └── snapshots A and B              → computed once, not per frame
  │  RaceResult  (pure, immutable)
  ▼
useRaceController(race)
  ├── every frame  → race.stateAt(t) → shared values → RaceView (UI thread)
  └── every ~90 ms → race.stateAt(t) → React state   → Telemetry / Results
```

`RaceResult` is computed once when the user starts. Playback only samples it, so
what the animation shows and what the results panel reports are the same
numbers by construction.

## Precision policy

Full double precision is kept end to end. Rounding happens in exactly one
place — `src/core/format.ts` — immediately before a value becomes a string.
Fixed conventions: distance 1 dp, car lengths 2 dp, speed 1 dp, time 2 dp.

## Determinism

The same inputs always produce the same outputs. Curve selection is a documented
total order with fixed tie-breaks (`selectDatasetForWindow`), the dataset build
uses a fixed timestamp so rebuilds diff cleanly, and `tests/e2e.race.test.ts`
pins exact snapshot values against the shipped datasets as a regression anchor.
