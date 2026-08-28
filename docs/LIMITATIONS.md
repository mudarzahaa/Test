# Limitations

Ordered by how much they affect the numbers the app shows.

## 1. The shipped reference data is provisional, not measured

**All 114 brackets (57 per mode) are `provisional`.** No digitized real-world
runs were available in the environment this build was produced in, so every
curve comes from the road-load model in `tools/ingest/provisional.ts`:

```
a(v) = P/v − k·v² − c
```

with `k` and `c` fixed for a representative ~1600 kg car with CdA ≈ 0.70 m²,
and `P` solved per bracket so the modelled window time matches the bracket time.

**What this means in practice.** The curve *shapes* are physically ordered and
qualitatively right — acceleration falls as speed rises, and lower-powered cars
fall off harder because drag takes a bigger share of their budget. But a gap of
"12.9 m" from this build is **the model's answer, not a measurement**. Real cars
differ in gearing, torque curve, shift losses and aero, and two cars with the
same 100–200 time can genuinely open different gaps.

The app says so: every result carries a `REFERENCE DATA: PROVISIONAL` chip and a
plain-language warning.

**Fixing it** requires no code change — add validated runs under
`tools/data/raw/` and run `npm run data:all`. Brackets with runs become
`measured` automatically, gaps between them become `interpolated`, and the
coverage report updates.

## 2. The provisional model has no gearshift structure

Real speed traces have small flat spots at each shift. The model is perfectly
smooth. The pipeline's shift-removal stages (median → Savitzky–Golay → isotonic)
are implemented and tested against synthetic dips, but on this build they have
nothing to remove.

## 3. Implied power is unrealistic at the fast end

Solving `P` for a 2.0-second 100–200 km/h bracket implies a specific power no
road car has. The resulting normalized shape is still monotone and sensibly
ordered — which is all the app consumes — but it is another reason those
brackets are marked provisional rather than merely uncertain.

## 4. Long extrapolations overstate the gap

Past its own interval the faster car is continued at a **constant** fitted
terminal acceleration. That is defensible for a second or two. It is not for
tens of seconds: real aerodynamic drag would flatten the car out long before.

A 2.0 s car against a 30.0 s car produces 28 seconds of extrapolation and
reports over 1200 km/h and a 4 km gap. That is the specified model followed
faithfully to an input it was never meant for.

The engine flags this (`extrapolationUnreliable`, set above 4 s of extrapolation
or half the faster car's interval) and the UI states it next to the result. The
value is still shown rather than hidden, but it is not presented as trustworthy.

## 5. The terminal-acceleration fit is slightly optimistic

A straight-line fit over the last 15 % returns the *mean* acceleration of that
section, not the instantaneous value at `t = T`. Since acceleration is still
decaying, this overstates `a_term` by roughly 3–6 % on the shipped curves. The
alternative — the raw endpoint derivative — is far noisier on real digitized
data, so the bias is the accepted cost of stability. Over a typical 1–2 second
extrapolation it moves the reported gap by well under 0.1 m.

## 6. Custom windows borrow a shape from a different speed range

A custom window uses whichever standard dataset covers it best, rescaled. When
the requested window sits at very different speeds — say 30–70 km/h — the
borrowed shape describes a car behaving differently from how it would at those
speeds, where traction rather than power may be the limit. The app flags this
case (`windowExtrapolated`) but cannot correct it. Custom windows near the
standard ranges are on much firmer ground than distant ones.

## 7. Times outside 2.0–30.0 s clamp the curve shape

Standard modes reject such times outright. Custom mode allows 0.2–600 s, but the
reference *shape* is clamped to the nearest bracket, and the app warns when it
does. The time itself is used exactly; only the shape is clamped.

## 8. Very large gaps shrink the cars

The camera keeps one world scale for everything, so as the gap grows both cars
shrink honestly rather than the gap being compressed. At extreme gaps the cars
become very small. The camera holds a scale floor of 0.25 points/metre and
reports `scaleFloored` when it bites. This only occurs in pathological pairings
like 2 s versus 30 s. **The gap is never exaggerated or compressed relative to
the cars** — that invariant is asserted in `camera.test.ts`.

## 9. Modelling scope

One-dimensional and longitudinal only. No gradient, wind, altitude, temperature,
surface, tyre or driver effects. No traction limit — the window is assumed to
begin above it, which is true for both standard modes but may not be for a low
custom window.

## 10. Two cars, exactly

Not a limitation so much as a product decision, but worth stating: the engine,
the snapshots and the camera are all built around exactly two cars, and adding a
third would touch every layer.

## 11. The end-to-end expected values are regression anchors

`tests/e2e.race.test.ts` pins exact snapshot values. Those numbers were produced
by this engine against the provisional datasets — they detect unintended change,
they are not independent verification. Independent verification would require
real measured data.

## 12. Not verified on physical hardware

Both platforms bundle cleanly (Hermes bytecode, 1175/1174 modules) and all 21
`expo-doctor` checks pass, but this build environment has no simulator or
device, so frame pacing, safe-area behaviour on notched devices, and the
reduced-motion path have not been observed running. The physics is unaffected by
any of that — it is a pure function of elapsed time — but the visual polish has
not been eyeballed.
