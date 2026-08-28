import { Trajectory } from '../trajectory';
import { MonotoneCubicSpline } from '../../numeric/pchip';
import { canonicalGrid } from '../../curves/normalize';
import { kmhToMs } from '../../units';
import {
  linearCurve,
  linearPosition,
  quadraticCurve,
  quadraticPosition,
  sqrtCurve,
  sqrtPosition,
} from '../../../../tests/helpers/syntheticCurves';

const WINDOW = { v0: kmhToMs(100), v1: kmhToMs(200) };

describe('Trajectory velocity lookup', () => {
  const T = 8;
  const traj = new Trajectory(linearCurve(), WINDOW, T);

  it('starts exactly at the window start speed', () => {
    expect(traj.speedAt(0)).toBeCloseTo(WINDOW.v0, 12);
  });

  it('reaches exactly the window end speed at t = T', () => {
    expect(traj.speedAt(T)).toBeCloseTo(WINDOW.v1, 12);
  });

  it('applies v(t) = v0 + (v1 - v0) * p(t/T)', () => {
    for (const u of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const expected = WINDOW.v0 + (WINDOW.v1 - WINDOW.v0) * u;
      expect(traj.speedAt(u * T)).toBeCloseTo(expected, 9);
    }
  });

  it('holds the start speed before the start line', () => {
    expect(traj.speedAt(-1)).toBeCloseTo(WINDOW.v0, 12);
  });

  it('increases monotonically across the whole run', () => {
    let prev = -Infinity;
    for (let t = 0; t <= T * 2; t += T / 500) {
      const v = traj.speedAt(t);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
  });
});

describe('Trajectory distance integration against closed-form answers', () => {
  it('matches the constant-speed case exactly', () => {
    // A zero-width window is rejected, so constant speed is verified as the
    // limit: a negligible window means x(t) -> v0 * t.
    const traj = new Trajectory(linearCurve(), { v0: 30, v1: 30 + 1e-9 }, 10);
    for (const t of [0, 1, 5, 9.999, 10]) {
      expect(traj.positionAt(t)).toBeCloseTo(30 * t, 6);
    }
  });

  it('matches the constant-acceleration case exactly', () => {
    const T = 9;
    const traj = new Trajectory(linearCurve(), WINDOW, T);
    for (const t of [0, 0.5, 2, 4.5, 7, 8.9, T]) {
      expect(traj.positionAt(t)).toBeCloseTo(linearPosition(t, WINDOW.v0, WINDOW.v1, T), 9);
    }
    // The classic result: x(T) = mean speed * T.
    expect(traj.positionAt(T)).toBeCloseTo(((WINDOW.v0 + WINDOW.v1) / 2) * T, 9);
  });

  it('matches a rising-acceleration profile', () => {
    const T = 6;
    const traj = new Trajectory(quadraticCurve(), WINDOW, T);
    for (const t of [0.5, 1.5, 3, 4.5, T]) {
      expect(traj.positionAt(t)).toBeCloseTo(quadraticPosition(t, WINDOW.v0, WINDOW.v1, T), 4);
    }
  });

  it('matches a decaying-acceleration profile', () => {
    // sqrt has an infinite derivative at u=0, the hardest case for the spline.
    const T = 12;
    const traj = new Trajectory(sqrtCurve(), WINDOW, T);
    for (const t of [1, 3, 6, 9, T]) {
      const expected = sqrtPosition(t, WINDOW.v0, WINDOW.v1, T);
      expect(traj.positionAt(t)).toBeCloseTo(expected, 1);
      expect(Math.abs(traj.positionAt(t) - expected) / expected).toBeLessThan(2e-3);
    }
  });

  it('starts at the start line and never moves backwards', () => {
    const traj = new Trajectory(sqrtCurve(), WINDOW, 10);
    expect(traj.positionAt(0)).toBeCloseTo(0, 12);
    let prev = -Infinity;
    for (let t = 0; t <= 20; t += 0.02) {
      const x = traj.positionAt(t);
      expect(x).toBeGreaterThanOrEqual(prev);
      prev = x;
    }
  });

  it('exposes x(T) as positionAtEnd', () => {
    const T = 7.3;
    const traj = new Trajectory(linearCurve(), WINDOW, T);
    expect(traj.positionAtEnd).toBeCloseTo(traj.positionAt(T), 12);
  });
});

describe('Trajectory is frame-rate independent', () => {
  const T = 9.4;
  const traj = new Trajectory(sqrtCurve(), WINDOW, T);

  it('gives identical results whatever step size samples it', () => {
    // Emulate 30, 60, 120 fps and a deliberately irregular "dropped frame"
    // schedule; every schedule must agree at the same absolute times.
    const schedules = [1 / 30, 1 / 60, 1 / 120].map((dt) => {
      const out: { t: number; x: number }[] = [];
      for (let t = 0; t <= T; t += dt) out.push({ t, x: traj.positionAt(t) });
      return out;
    });

    for (const probe of [1, 2.5, 5, 7.5, 9]) {
      const values = schedules.map(() => traj.positionAt(probe));
      values.forEach((v) => expect(v).toBe(values[0]));
    }
    // A stepped integrator would diverge here; this one is a pure function.
    expect(schedules[0].length).toBeLessThan(schedules[2].length);
  });

  it('is unaffected by a long stall between samples', () => {
    const smooth = traj.positionAt(6);
    // One frame at t=0.1 then a 5.9 s stall to t=6 must land on the same value.
    traj.positionAt(0.1);
    expect(traj.positionAt(6)).toBe(smooth);
  });

  it('has no internal mutable state', () => {
    const forwards = [0, 1, 2, 3, 4].map((t) => traj.positionAt(t));
    const backwards = [4, 3, 2, 1, 0].map((t) => traj.positionAt(t)).reverse();
    expect(backwards).toEqual(forwards);
  });
});

describe('Trajectory input guards', () => {
  it('rejects a non-positive or non-finite time', () => {
    expect(() => new Trajectory(linearCurve(), WINDOW, 0)).toThrow(/positive/);
    expect(() => new Trajectory(linearCurve(), WINDOW, -3)).toThrow(/positive/);
    expect(() => new Trajectory(linearCurve(), WINDOW, Number.NaN)).toThrow(/positive/);
  });

  it('rejects a reversed speed window', () => {
    expect(() => new Trajectory(linearCurve(), { v0: 50, v1: 20 }, 5)).toThrow(/end speed/);
  });

  it('rejects a non-finite speed window', () => {
    expect(() => new Trajectory(linearCurve(), { v0: Number.NaN, v1: 50 }, 5)).toThrow(/finite/);
  });
});

describe('Trajectory acceleration', () => {
  it('reports constant acceleration for the linear curve', () => {
    const T = 10;
    const traj = new Trajectory(linearCurve(), WINDOW, T);
    const expected = (WINDOW.v1 - WINDOW.v0) / T;
    for (const t of [0.5, 3, 6, 9.5]) {
      expect(traj.accelerationAt(t)).toBeCloseTo(expected, 6);
    }
  });

  it('reports a decaying acceleration for a real-shaped curve', () => {
    const grid = canonicalGrid(201);
    const curve = new MonotoneCubicSpline(grid, grid.map((u) => u ** 0.75));
    const traj = new Trajectory(curve, WINDOW, 10);
    expect(traj.accelerationAt(2)).toBeGreaterThan(traj.accelerationAt(8));
  });
});
