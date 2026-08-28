import { fitTerminalAcceleration } from '../extrapolation';
import { Trajectory } from '../trajectory';
import { MonotoneCubicSpline } from '../../numeric/pchip';
import { canonicalGrid } from '../../curves/normalize';
import { MIN_TERMINAL_ACCEL_MS2 } from '../../constants';
import { kmhToMs } from '../../units';
import { linearCurve } from '../../../../tests/helpers/syntheticCurves';

const WINDOW = { v0: kmhToMs(100), v1: kmhToMs(200) };

describe('terminal-acceleration fit', () => {
  it('recovers the exact acceleration of a constant-acceleration curve', () => {
    const T = 10;
    const fit = fitTerminalAcceleration(linearCurve(), WINDOW, T);
    expect(fit.accelerationMs2).toBeCloseTo((WINDOW.v1 - WINDOW.v0) / T, 6);
    expect(fit.clamped).toBe(false);
  });

  it('scales with the speed window and the entered time', () => {
    const a5 = fitTerminalAcceleration(linearCurve(), WINDOW, 5).accelerationMs2;
    const a10 = fitTerminalAcceleration(linearCurve(), WINDOW, 10).accelerationMs2;
    expect(a5).toBeCloseTo(2 * a10, 6);
  });

  it('uses a fitted section, not one endpoint sample', () => {
    // A curve with a clean trend plus a single noisy final sample. A one-sample
    // derivative would be wrecked by it; a fit over the last 15% is not.
    const grid = canonicalGrid(101);
    const clean = grid.map((u) => u ** 0.8);
    const noisy = clean.slice();
    noisy[99] = clean[99] + 0.02; // spike just before the end
    const cleanFit = fitTerminalAcceleration(
      new MonotoneCubicSpline(grid, clean),
      WINDOW,
      10,
    ).accelerationMs2;
    const noisyFit = fitTerminalAcceleration(
      new MonotoneCubicSpline(grid, monotone(noisy)),
      WINDOW,
      10,
    ).accelerationMs2;
    const endpointDerivative =
      ((WINDOW.v1 - WINDOW.v0) / 10) *
      new MonotoneCubicSpline(grid, monotone(noisy)).derivativeAt(1);
    // The fit barely moves; the raw endpoint derivative moves a lot more.
    expect(Math.abs(noisyFit - cleanFit)).toBeLessThan(Math.abs(endpointDerivative - cleanFit));
  });

  it('reports the fit window it used', () => {
    const fit = fitTerminalAcceleration(linearCurve(), WINDOW, 10, {
      terminalFitStartU: 0.9,
      terminalFitSamples: 11,
    });
    expect(fit.fitStartU).toBeCloseTo(0.9, 12);
    expect(fit.sampleCount).toBe(11);
  });

  it('applies the positive floor when the curve flattens completely', () => {
    // A curve that is essentially flat at the end fits ~0 acceleration; a real
    // car still pulls, so the floor takes over.
    const grid = canonicalGrid(101);
    const p = grid.map((u) => Math.min(1, u / 0.5));
    const fit = fitTerminalAcceleration(
      new MonotoneCubicSpline(grid, monotone(p)),
      WINDOW,
      10,
    );
    expect(fit.accelerationMs2).toBeGreaterThanOrEqual(MIN_TERMINAL_ACCEL_MS2);
    expect(fit.clamped).toBe(true);
  });

  it('never exceeds the acceleration at the start of the fit window', () => {
    // Acceleration cannot rise again as speed rises at the end of a pull.
    const grid = canonicalGrid(201);
    for (const gamma of [0.5, 0.7, 0.9]) {
      const curve = new MonotoneCubicSpline(grid, grid.map((u) => u ** gamma));
      const fit = fitTerminalAcceleration(curve, WINDOW, 10);
      const ceiling = ((WINDOW.v1 - WINDOW.v0) / 10) * curve.derivativeAt(fit.fitStartU);
      expect(fit.accelerationMs2).toBeLessThanOrEqual(ceiling + 1e-9);
    }
  });

  it('stays positive for every provisional-shaped curve', () => {
    const grid = canonicalGrid(101);
    for (const gamma of [0.4, 0.6, 0.8, 1.0]) {
      const fit = fitTerminalAcceleration(
        new MonotoneCubicSpline(grid, grid.map((u) => u ** gamma)),
        WINDOW,
        7,
      );
      expect(fit.accelerationMs2).toBeGreaterThan(0);
    }
  });
});

describe('extrapolated continuation past the entered interval', () => {
  const T = 8;
  const traj = new Trajectory(linearCurve(), WINDOW, T);
  const a = traj.terminalAcceleration;

  it('flags everything past T as extrapolated', () => {
    expect(traj.isExtrapolated(T - 0.001)).toBe(false);
    expect(traj.isExtrapolated(T)).toBe(false);
    expect(traj.isExtrapolated(T + 0.001)).toBe(true);
    expect(traj.stateAt(T + 1).extrapolated).toBe(true);
    expect(traj.stateAt(T - 1).extrapolated).toBe(false);
  });

  it('continues speed at the terminal acceleration', () => {
    for (const dt of [0.5, 2, 5]) {
      expect(traj.speedAt(T + dt)).toBeCloseTo(WINDOW.v1 + a * dt, 9);
    }
  });

  it('continues position with the constant-acceleration formula', () => {
    for (const dt of [0.5, 2, 5]) {
      const expected = traj.positionAtEnd + WINDOW.v1 * dt + 0.5 * a * dt * dt;
      expect(traj.positionAt(T + dt)).toBeCloseTo(expected, 9);
    }
  });

  it('joins the measured section continuously in both speed and position', () => {
    // Continuity means the jump across t = T shrinks in proportion to eps, so
    // assert that rather than a fixed tolerance: the residual at any eps is
    // just the car accelerating across the 2*eps probe interval.
    for (const eps of [1e-4, 1e-5, 1e-6]) {
      const speedJump = Math.abs(traj.speedAt(T + eps) - traj.speedAt(T - eps));
      expect(speedJump).toBeLessThan(3 * a * eps);
      const positionJump = Math.abs(traj.positionAt(T + eps) - traj.positionAt(T - eps));
      expect(positionJump).toBeLessThan(3 * WINDOW.v1 * eps);
    }
    // And both sides agree exactly at t = T itself.
    expect(traj.speedAt(T)).toBeCloseTo(WINDOW.v1, 9);
    expect(traj.positionAt(T)).toBeCloseTo(traj.positionAtEnd, 12);
  });

  it('reports the terminal acceleration past T', () => {
    expect(traj.accelerationAt(T + 3)).toBeCloseTo(a, 12);
  });
});

/** Make an array strictly increasing so it can back a spline. */
function monotone(ys: number[]): number[] {
  const out = ys.slice();
  for (let i = 1; i < out.length; i += 1) {
    if (out[i] <= out[i - 1]) out[i] = out[i - 1] + 1e-9;
  }
  return out;
}
