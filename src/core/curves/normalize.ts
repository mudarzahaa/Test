/**
 * Run validation and normalization: raw digitized samples -> a normalized
 * (u, p) curve on the canonical grid.
 *
 * Steps, in order:
 *   1. structural validation (finite, time-ordered, spans the window),
 *   2. quality validation (rejects obviously invalid or incomplete runs),
 *   3. interpolate the exact times at which the run crosses v0 and v1,
 *   4. normalize to u = (t - t0) / T and p = (v - v0) / (v1 - v0),
 *   5. resample onto the canonical uniform u grid with monotone PCHIP.
 *
 * Note that step 5 uses PCHIP, not a linear resample: a run digitized at coarse
 * or uneven spacing would otherwise get corner artifacts that survive into the
 * median.
 */
import {
  CANONICAL_GRID_POINTS,
  MAX_BRACKET_SECONDS,
  MIN_BRACKET_SECONDS,
} from '../constants';
import { MonotoneCubicSpline } from '../numeric/pchip';
import {
  enforceStrictlyIncreasing,
  isotonicIncreasing,
  pinEndpoints,
} from '../numeric/monotonic';
import { pointwiseMedian, savitzkyGolay } from '../numeric/smoothing';
import { toMetresPerSecond } from '../units';
import type { SpeedWindowMs } from '../types';
import type { RawRun, RunValidationResult } from './rawRun';

/** Tunables for the validation stage, exposed so the pipeline can be audited. */
export interface ValidationOptions {
  /** Minimum digitized samples inside the speed window. */
  minSamplesInWindow: number;
  /**
   * Largest permitted backwards speed step inside the window, in m/s. Small
   * negative steps are normal digitization noise and real lift-off during a
   * gearshift; a large one means the run is not a clean pull.
   */
  maxSpeedDropMs: number;
  /** Reject if more than this fraction of steps go backwards. */
  maxDecreasingStepFraction: number;
  /** Accepted elapsed-time range across the window, seconds. */
  minWindowSeconds: number;
  maxWindowSeconds: number;
}

export const DEFAULT_VALIDATION_OPTIONS: ValidationOptions = {
  minSamplesInWindow: 6,
  maxSpeedDropMs: 1.5,
  maxDecreasingStepFraction: 0.2,
  minWindowSeconds: MIN_BRACKET_SECONDS,
  maxWindowSeconds: MAX_BRACKET_SECONDS,
};

/** The canonical uniform grid every stored curve is sampled on. */
export function canonicalGrid(points = CANONICAL_GRID_POINTS): number[] {
  const grid = new Array<number>(points);
  for (let i = 0; i < points; i += 1) grid[i] = i / (points - 1);
  grid[points - 1] = 1;
  return grid;
}

/** Convert a run's samples to m/s and sort them by time. */
function toMsSamples(run: RawRun): { t: number; v: number }[] {
  return run.samples
    .map((s) => ({ t: s.t, v: toMetresPerSecond(s.speed, run.unit) }))
    .sort((a, b) => a.t - b.t);
}

/**
 * Linearly interpolate the first time at which the run reaches `targetV`.
 * Returns null when the run never reaches it.
 */
function crossingTime(samples: { t: number; v: number }[], targetV: number): number | null {
  if (samples.length === 0) return null;
  if (samples[0].v >= targetV) return samples[0].t;
  for (let i = 1; i < samples.length; i += 1) {
    const a = samples[i - 1];
    const b = samples[i];
    if (b.v >= targetV && a.v < targetV) {
      const span = b.v - a.v;
      if (span <= 0) return b.t;
      return a.t + ((targetV - a.v) / span) * (b.t - a.t);
    }
  }
  return null;
}

/**
 * Validate a run against the ingestion rules for its mode's speed window.
 * Never throws; every problem is reported so a curator can fix the source.
 */
export function validateRun(
  run: RawRun,
  window: SpeedWindowMs,
  options: ValidationOptions = DEFAULT_VALIDATION_OPTIONS,
): RunValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!run.id) errors.push('missing id');
  if (!run.source?.id) errors.push('missing source reference');
  if (!run.extractionMethod) errors.push('missing extractionMethod');
  if (!run.curatedBy) errors.push('missing curatedBy');
  if (!run.curatedDate) errors.push('missing curatedDate');
  if (!Array.isArray(run.samples) || run.samples.length < 2) {
    errors.push('need at least 2 samples');
    return { runId: run.id ?? '(unknown)', ok: false, errors, warnings };
  }
  for (const s of run.samples) {
    if (!Number.isFinite(s.t) || !Number.isFinite(s.speed)) {
      errors.push('non-finite sample');
      break;
    }
    if (s.speed < 0) {
      errors.push('negative speed sample');
      break;
    }
  }
  if (errors.length > 0) {
    return { runId: run.id ?? '(unknown)', ok: false, errors, warnings };
  }

  const samples = toMsSamples(run);
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i].t === samples[i - 1].t) {
      errors.push(`duplicate timestamp at t=${samples[i].t}`);
      break;
    }
  }

  const t0 = crossingTime(samples, window.v0);
  const t1 = crossingTime(samples, window.v1);
  if (t0 === null) errors.push('run never reaches the window start speed');
  if (t1 === null) errors.push('run never reaches the window end speed (incomplete pull)');
  if (t0 === null || t1 === null || errors.length > 0) {
    return { runId: run.id, ok: false, errors, warnings };
  }

  const windowSeconds = t1 - t0;
  if (!(windowSeconds > 0)) {
    errors.push('window end time is not after window start time');
    return { runId: run.id, ok: false, errors, warnings };
  }
  if (windowSeconds < options.minWindowSeconds) {
    errors.push(
      `window time ${windowSeconds.toFixed(3)}s is below the ${options.minWindowSeconds}s limit`,
    );
  }
  if (windowSeconds > options.maxWindowSeconds) {
    errors.push(
      `window time ${windowSeconds.toFixed(3)}s is above the ${options.maxWindowSeconds}s limit`,
    );
  }

  const inWindow = samples.filter((s) => s.t >= t0 && s.t <= t1);
  if (inWindow.length < options.minSamplesInWindow) {
    errors.push(
      `only ${inWindow.length} samples inside the window, need ${options.minSamplesInWindow}`,
    );
  }

  let decreasingSteps = 0;
  let worstDrop = 0;
  for (let i = 1; i < inWindow.length; i += 1) {
    const dv = inWindow[i].v - inWindow[i - 1].v;
    if (dv < 0) {
      decreasingSteps += 1;
      worstDrop = Math.max(worstDrop, -dv);
    }
  }
  if (worstDrop > options.maxSpeedDropMs) {
    errors.push(
      `speed drops by ${worstDrop.toFixed(2)} m/s inside the window (limit ${options.maxSpeedDropMs})`,
    );
  }
  const stepCount = Math.max(inWindow.length - 1, 1);
  if (decreasingSteps / stepCount > options.maxDecreasingStepFraction) {
    errors.push(
      `${decreasingSteps}/${stepCount} steps decrease, above the ${options.maxDecreasingStepFraction} limit`,
    );
  }
  if (decreasingSteps > 0 && worstDrop <= options.maxSpeedDropMs) {
    warnings.push(
      `${decreasingSteps} small backwards step(s), max ${worstDrop.toFixed(2)} m/s - treated as shift/noise`,
    );
  }
  if (inWindow.length < 12) {
    warnings.push(`coarse digitization: ${inWindow.length} samples inside the window`);
  }

  return {
    runId: run.id,
    ok: errors.length === 0,
    errors,
    warnings,
    windowSeconds,
  };
}

/** A run reduced to the canonical normalized form. */
export interface NormalizedRun {
  runId: string;
  /** Elapsed time across the speed window, seconds. Determines the bracket. */
  windowSeconds: number;
  /** Canonical u grid. */
  u: number[];
  /** Normalized speed progress on that grid, p(0)=0 and p(1)=1. */
  p: number[];
}

/**
 * Normalize a validated run to the canonical grid.
 * Throws if the run does not span the window - call `validateRun` first.
 */
export function normalizeRun(
  run: RawRun,
  window: SpeedWindowMs,
  grid: number[] = canonicalGrid(),
): NormalizedRun {
  const samples = toMsSamples(run);
  const t0 = crossingTime(samples, window.v0);
  const t1 = crossingTime(samples, window.v1);
  if (t0 === null || t1 === null || !(t1 > t0)) {
    throw new Error(`normalizeRun: run ${run.id} does not span the speed window`);
  }
  const T = t1 - t0;
  const dv = window.v1 - window.v0;
  if (!(dv > 0)) throw new Error('normalizeRun: speed window must be increasing');

  // Keep only the window, with exact interpolated endpoints bolted on.
  const inner = samples.filter((s) => s.t > t0 && s.t < t1);
  const clipped = [
    { t: t0, v: window.v0 },
    ...inner,
    { t: t1, v: window.v1 },
  ];

  const rawU: number[] = [];
  const rawP: number[] = [];
  for (const s of clipped) {
    const u = (s.t - t0) / T;
    if (rawU.length > 0 && u <= rawU[rawU.length - 1]) continue; // drop time ties
    rawU.push(u);
    rawP.push((s.v - window.v0) / dv);
  }
  rawU[0] = 0;
  rawU[rawU.length - 1] = 1;

  // A single run may still contain a shift dip; make it monotone before the
  // spline so the resample cannot be dragged around by a local reversal.
  const monotoneP = enforceStrictlyIncreasing(isotonicIncreasing(rawP), 1e-12);
  const spline = new MonotoneCubicSpline(rawU, monotoneP);
  const resampled = grid.map((u) => spline.at(u));

  return {
    runId: run.id,
    windowSeconds: T,
    u: grid.slice(),
    p: pinEndpoints(enforceStrictlyIncreasing(isotonicIncreasing(resampled), 1e-12)),
  };
}

/** Tunables for combining several normalized runs into one median curve. */
export interface MedianOptions {
  /** Savitzky-Golay window in samples (odd). */
  smoothingWindow: number;
  /** Savitzky-Golay local polynomial order. */
  smoothingPolyOrder: number;
}

export const DEFAULT_MEDIAN_OPTIONS: MedianOptions = {
  smoothingWindow: 9,
  smoothingPolyOrder: 3,
};

/**
 * Combine aligned normalized runs into one smoothed, strictly increasing
 * median curve pinned to p(0)=0, p(1)=1.
 *
 * The runs are already aligned by construction: normalization put every run on
 * the same u grid with the same endpoints, which is exactly the "align the
 * curves" step - alignment is by normalized progress through the window, not by
 * absolute time, so a 4 s car and a 12 s car are directly comparable.
 */
export function medianCurve(
  runs: readonly NormalizedRun[],
  options: MedianOptions = DEFAULT_MEDIAN_OPTIONS,
): { u: number[]; p: number[] } {
  if (runs.length === 0) throw new Error('medianCurve: no runs');
  const grid = runs[0].u;
  for (const run of runs) {
    if (run.u.length !== grid.length) {
      throw new Error('medianCurve: runs are not on a common grid');
    }
  }

  const med = pointwiseMedian(runs.map((r) => r.p));
  const smoothed = savitzkyGolay(med, options.smoothingWindow, options.smoothingPolyOrder);
  const monotone = enforceStrictlyIncreasing(isotonicIncreasing(smoothed), 1e-12);
  return { u: grid.slice(), p: pinEndpoints(monotone) };
}

/** Snap an elapsed window time to its nearest half-second bracket. */
export function bracketFor(
  windowSeconds: number,
  step = 0.5,
  min = MIN_BRACKET_SECONDS,
  max = MAX_BRACKET_SECONDS,
): number {
  const snapped = Math.round(windowSeconds / step) * step;
  return Math.min(Math.max(Number(snapped.toFixed(1)), min), max);
}
