/**
 * Synthetic reference curves with ANALYTICALLY KNOWN trajectories.
 *
 * These exist so the integrator can be checked against closed-form answers
 * rather than against itself. They are test fixtures, never shipped data.
 */
import { MonotoneCubicSpline } from '../../src/core/numeric/pchip';
import { canonicalGrid } from '../../src/core/curves/normalize';
import type {
  ConfidenceLevel,
  CurveStatus,
  ReferenceCurve,
  ReferenceDataset,
} from '../../src/core/curves/schema';
import type { DatasetLibrary } from '../../src/core/curves/registry';
import { allBrackets } from '../../src/core/curves/registry';
import type { StandardMode } from '../../src/core/types';

/**
 * p(u) = u. Constant acceleration over the window, so:
 *   v(t) = v0 + (v1 - v0) * t/T
 *   x(t) = v0*t + (v1 - v0)*t^2 / (2T)
 */
export function linearCurve(points = 101): MonotoneCubicSpline {
  const grid = canonicalGrid(points);
  return new MonotoneCubicSpline(grid, grid.slice());
}

/**
 * p(u) = u^2. Linearly rising acceleration, so:
 *   v(t) = v0 + (v1 - v0) * (t/T)^2
 *   x(t) = v0*t + (v1 - v0)*t^3 / (3T^2)
 */
export function quadraticCurve(points = 401): MonotoneCubicSpline {
  const grid = canonicalGrid(points);
  return new MonotoneCubicSpline(grid, grid.map((u) => u * u));
}

/**
 * p(u) = sqrt(u). Decaying acceleration - the qualitative shape of a real pull:
 *   v(t) = v0 + (v1 - v0) * sqrt(t/T)
 *   x(t) = v0*t + (2/3) * (v1 - v0) * T * (t/T)^{3/2}
 */
export function sqrtCurve(points = 801): MonotoneCubicSpline {
  const grid = canonicalGrid(points);
  return new MonotoneCubicSpline(grid, grid.map((u) => Math.sqrt(u)));
}

/** Closed-form position for the p(u) = u curve. */
export const linearPosition = (t: number, v0: number, v1: number, T: number): number =>
  v0 * t + ((v1 - v0) * t * t) / (2 * T);

/** Closed-form position for the p(u) = u^2 curve. */
export const quadraticPosition = (t: number, v0: number, v1: number, T: number): number =>
  v0 * t + ((v1 - v0) * t ** 3) / (3 * T * T);

/** Closed-form position for the p(u) = sqrt(u) curve. */
export const sqrtPosition = (t: number, v0: number, v1: number, T: number): number =>
  v0 * t + (2 / 3) * (v1 - v0) * T * (t / T) ** 1.5;

/** Wrap a p(u) sample array in a full ReferenceCurve with valid metadata. */
export function makeCurve(
  mode: StandardMode,
  bracketSeconds: number,
  p: number[],
  status: CurveStatus = 'provisional',
  confidence: ConfidenceLevel = 'low',
): ReferenceCurve {
  return {
    metadata: {
      mode,
      bracketSeconds,
      sourceRunCount: status === 'measured' ? 3 : 0,
      sources: [{ id: 'test/synthetic', kind: 'physics-model', title: 'test fixture' }],
      extractionMethod:
        status === 'measured' ? 'dragy-graph-digitized' : 'physics-model-provisional',
      status,
      confidence,
      curatedDate: '2026-01-01',
      ...(status === 'interpolated' ? { interpolatedFrom: [bracketSeconds - 0.5] } : {}),
    },
    u: canonicalGrid(p.length),
    p,
  };
}

/**
 * A full synthetic dataset library whose curve shape varies with the bracket:
 * p(u) = u^gamma with gamma running from 1.0 at 2.0 s to 0.6 at 30.0 s, so
 * bracket blending has something measurable to blend.
 */
export function makeSyntheticLibrary(points = 101): DatasetLibrary {
  const grid = canonicalGrid(points);
  const build = (mode: StandardMode): ReferenceDataset => ({
    schemaVersion: 1,
    mode,
    speedWindow:
      mode === 'kmh-100-200'
        ? { startSpeed: 100, endSpeed: 200, unit: 'kmh' }
        : { startSpeed: 60, endSpeed: 130, unit: 'mph' },
    generatedAt: '2026-01-01T00:00:00.000Z',
    builderVersion: 'test',
    curves: allBrackets().map((bracket) => {
      const frac = (bracket - 2) / 28;
      const gamma = 1 - 0.4 * frac;
      const p = grid.map((u) => u ** gamma);
      p[0] = 0;
      p[p.length - 1] = 1;
      return makeCurve(mode, bracket, p);
    }),
  });
  return { 'kmh-100-200': build('kmh-100-200'), 'mph-60-130': build('mph-60-130') };
}
