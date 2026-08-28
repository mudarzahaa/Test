# Physics assumptions and method

Everything here is implemented in `src/core/physics/` and verified in
`src/core/physics/__tests__/` against closed-form solutions.

## 1. Reference curve

A reference curve is a **normalized speed-progress function** `p(u)`:

- `u = t / T`, where `T` is the car's entered acceleration time
- `p(0) = 0`, `p(1) = 1`, `p` strictly increasing

Normalizing on both axes is what makes a 4 s car and a 12 s car comparable, and
what lets one curve shape serve any speed window.

Curves are stored as 101 samples on a uniform `u` grid and reconstructed with
**PCHIP** (monotone cubic Hermite, Fritsch–Carlson). PCHIP is used rather than a
natural cubic spline because it cannot overshoot: monotone samples give a
monotone curve, so no interpolation artifact can ever produce a negative
acceleration between samples.

**Constant acceleration is not assumed.** The stored shapes have acceleration
falling as speed rises, which is what a real pull does.

## 2. Velocity

Inside the entered interval:

```
v(t) = v₀ + (v₁ − v₀) · p(t / T)
```

`v₀` and `v₁` are the window's start and end speeds in **metres per second**.
All user speeds are converted to m/s once, at the input boundary
(`windowToMs`), and converted back only for display. Nothing internal carries a
unit tag.

This equation is also the entire custom-speed-window model: since `p` is
normalized, substituting a different `v₀`/`v₁` *is* the axis rescale.

## 3. Position — exact integration

```
x(t) = ∫₀ᵗ v(τ) dτ
```

Substituting `v` and changing variable to `u`:

```
x(t) = v₀·t + (v₁ − v₀)·T·P(t/T)      where  P(u) = ∫₀ᵘ p(s) ds
```

`p` is a piecewise cubic, so `P` is available in **closed form** — each Hermite
segment integrates analytically, and the cumulative integral at every knot is
precomputed once when the spline is built. Position at any time is then a
binary search plus a polynomial evaluation.

This matters for three reasons:

1. **No step size, no integration drift.** There is no `dt` to tune and no error
   that grows with race length.
2. **Frame-rate independence is structural.** `positionAt(t)` is a pure function
   of absolute elapsed time. A dropped frame skips a *draw*, never a piece of
   the calculation. `trajectory.test.ts` asserts that 30, 60 and 120 fps
   schedules — and a deliberate 5-second stall — all return bit-identical
   positions.
3. **Sprites are never moved by pixels-per-frame.** The renderer asks the
   physics where each car is; it never advances anything itself.

Verified against analytic solutions:

| Curve | Closed-form position | Test result |
| --- | --- | --- |
| constant speed | `x = v₀t` | exact |
| `p(u) = u` (constant acceleration) | `x = v₀t + (v₁−v₀)t²/2T` | exact to 1e-9 |
| `p(u) = u²` | `x = v₀t + (v₁−v₀)t³/3T²` | exact to 1e-4 |
| `p(u) = √u` | `x = v₀t + ⅔(v₁−v₀)T(t/T)^{3/2}` | within 0.2 % relative |

The `√u` case has an infinite derivative at `u = 0` — the hardest possible input
for a spline — and is included as a worst case.

## 4. Both cars start together

Both cars begin at `t = 0`, at `x = 0`, at `v₀`. The gap is
`|x_A(t) − x_B(t)|` and is expressed in metres and in **fixed 4.7 m car
lengths**. The 4.7 m figure is a display convention from the brief, not a
measurement of either car.

## 5. Terminal-acceleration extrapolation

The race runs until the **slower** car reaches `v₁`, so the faster car must be
continued past the end of its own curve.

The continuation acceleration is **not** the last derivative sample. That is the
noisiest value on a digitized curve: it sits where smoothing has least support
and where a trailing gearshift dip does most damage. Instead:

1. Take 25 samples of `v(t)` over `u ∈ [0.85, 1]` of the smoothed curve.
2. Least-squares fit a straight line.
3. Use the slope as the terminal acceleration `a_term`.

Then, for `t > T`:

```
v(t) = v₁ + a_term·(t − T)
x(t) = x(T) + v₁·(t − T) + ½·a_term·(t − T)²
```

Two guards:

- **Floor** at 0.05 m/s². A real car still accelerates past the window; a zero
  or negative fit would be a curve artifact, not physics.
- **Ceiling** at the instantaneous acceleration where the fit window begins.
  Acceleration cannot rise again as speed rises at the end of a pull.

### Known bias

A linear fit over the last 15 % returns the **mean** acceleration of that
section, not the instantaneous value at `t = T`. Because acceleration is still
decaying, the fit is slightly optimistic. This is a deliberate trade: the mean
is stable against digitization noise and the instantaneous endpoint value is
not. On the shipped provisional curves the overstatement is roughly 3–6 % of
`a_term`, which over a typical 1–2 s extrapolation moves the reported gap by
well under a tenth of a metre.

### Where it stops being defensible

Constant acceleration is a reasonable model for a second or two. It is not one
for tens of seconds — real drag would flatten the car out long before. The
engine therefore sets `extrapolationUnreliable` when the extrapolated section
exceeds 4 s **or** half the faster car's own interval, and the UI states this
plainly next to the affected result. The number is still reported; it is just
not presented as though it were trustworthy. See `LIMITATIONS.md`.

Everything past `t = T` is flagged `extrapolated: true` all the way through the
engine, the telemetry strip and the results panel.

## 6. Snapshots

**Snapshot A** — at `t = T_faster`: leading car, gap in metres, gap in car
lengths, and the **slower** car's speed at that instant.

**Snapshot B** — at `t = T_slower`: leading car, gap in metres, gap in car
lengths, and the **faster** car's **extrapolated** speed at that instant.

**Time advantage** — `|T_A − T_B|`.

On equal entered times both cars resolve to the same curve and the same
trajectory, so the gap is identically zero, no leader is reported, and both
snapshots collapse onto the same instant.

## 7. What this model does not include

- No gearshift structure in the shipped curves (see `PROVENANCE.md`).
- No gradient, wind, altitude, temperature, surface or tyre effects.
- No traction limit — the window is assumed to start above it, which is true for
  100–200 km/h and 60–130 mph but may not be for a low custom window.
- No lateral behaviour. This is a one-dimensional longitudinal model.
- Reaction time, rollout and launch are all irrelevant here: both cars are
  already moving at `v₀` when the clock starts.
