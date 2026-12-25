# Blender car model

The web race stage (`src/ui/components/RaceView.web.tsx`) renders a real-time
3D night-drag-strip scene. Its car is a **generic retro-cyberpunk wedge coupe**
modelled procedurally in Blender 5.3 — no real manufacturer design.

## Files

| File | Purpose |
| --- | --- |
| `build_car_cyber.py` | Blender Python script: builds the car, exports `racegap_car.glb`, renders preview PNGs |
| `embed-car-model.mjs` | Converts the GLB to the base64 `src/ui/assets/carModel.ts` module |
| `racegap_car.glb` | Not committed — generated output |

## Regenerate

Requires Blender 5.x (tested on 5.3; headless `-b` works):

```bash
# 1. model + GLB + preview renders (writes next to the script by default;
#    override with RACEGAP_CAR_OUT=/some/dir)
blender -b -P tools/blender/build_car_cyber.py

# 2. embed into the app
node tools/blender/embed-car-model.mjs            # optional path arg as 1st param
```

Then rebuild the web bundle (`npm run web:build`).

## What the script builds

- Side-profile slab with a crisp bevelled wedge outline, deformed for
  tumblehome and tapered nose/tail; wheel arches cut with boolean cylinders.
- Glass: windshield, rear glass, side windows; louver slats over the fastback.
- Deep-dish 5-spoke wheels (tire, lip, dark dish, hub, neon rim ring, caliper),
  fender-flare trim arcs, splitter, skirts, diffuser fins, rear wing with
  emissive trailing edge, side strakes, hood vents, mirrors.
- Emissive light bars (front, rear, DRL/tail wraps) and neon sill strips.
- Material names are part of the runtime contract — `RaceView.web.tsx`
  recolours `body`, `caliper` and `neon` from each car's chosen colour and keeps
  `lightFront` / `lightRear` / `rim` / `rimDark` / `tire` / `glass` / `trim`.

The exported GLB is ~375 KB (≈6.3k triangles), uses core glTF 2.0 plus
`KHR_materials_clearcoat` and `KHR_materials_emissive_strength`.
