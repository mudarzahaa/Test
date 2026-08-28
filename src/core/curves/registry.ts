/**
 * Reference-curve lookup: entered time (and speed window) -> a normalized
 * speed-progress curve p(u), plus the provenance behind it.
 *
 * Two selection problems are solved here:
 *
 * 1. BRACKET BLENDING. The datasets store half-second brackets. A time between
 *    two brackets produces a continuous convex blend of the two neighbouring
 *    median curves, never a snap to the nearer one. Because both neighbours are
 *    strictly increasing with identical endpoints, so is any convex blend, so
 *    monotonicity survives blending for free.
 *
 * 2. CUSTOM-WINDOW SOURCE SELECTION. A custom speed window has no dataset of its
 *    own, so one of the two standard datasets supplies the curve SHAPE, which is
 *    then rescaled onto the custom window by the normalization itself. The
 *    choice is deterministic and documented in `selectDatasetForWindow`.
 */
import {
  BRACKET_STEP_SECONDS,
  MAX_BRACKET_SECONDS,
  MIN_BRACKET_SECONDS,
} from '../constants';
import { MonotoneCubicSpline } from '../numeric/pchip';
import { STANDARD_WINDOWS, windowToMs } from '../units';
import type { SpeedWindowMs, StandardMode } from '../types';
import type {
  ConfidenceLevel,
  CurveStatus,
  ReferenceCurve,
  ReferenceDataset,
} from './schema';

/**
 * Deterministic priority order used to break exact ties in window scoring.
 * Fixed, not data-dependent, so the same input always yields the same curve.
 */
export const DATASET_PRIORITY: readonly StandardMode[] = ['kmh-100-200', 'mph-60-130'];

/** Provenance of a resolved curve, aggregated across everything that fed it. */
export interface ResolvedProvenance {
  /** Weakest status of any contributing bracket. */
  status: CurveStatus;
  /** Weakest confidence of any contributing bracket. */
  confidence: ConfidenceLevel;
  /** Bracket times that contributed, with their blend weights. */
  contributions: { bracketSeconds: number; weight: number; status: CurveStatus }[];
  /** Total distinct source runs behind the contributing brackets. */
  sourceRunCount: number;
  /** Dataset the shape came from. */
  sourceMode: StandardMode;
  /** True when the requested window does not overlap the source dataset window. */
  windowExtrapolated: boolean;
  /** True when the entered time was clamped into the 2.0-30.0 s bracket range. */
  timeClamped: boolean;
  /** Short human-readable explanation for the UI provenance chip. */
  summary: string;
}

/** A curve resolved for a specific race entry. */
export interface ResolvedCurve {
  u: number[];
  p: number[];
  spline: MonotoneCubicSpline;
  provenance: ResolvedProvenance;
}

const STATUS_RANK: Record<CurveStatus, number> = {
  measured: 3,
  interpolated: 2,
  provisional: 1,
};

const CONFIDENCE_RANK: Record<ConfidenceLevel, number> = {
  high: 4,
  medium: 3,
  low: 2,
  none: 1,
};

const weakestStatus = (a: CurveStatus, b: CurveStatus): CurveStatus =>
  STATUS_RANK[a] <= STATUS_RANK[b] ? a : b;

const weakestConfidence = (a: ConfidenceLevel, b: ConfidenceLevel): ConfidenceLevel =>
  CONFIDENCE_RANK[a] <= CONFIDENCE_RANK[b] ? a : b;

/** Every half-second bracket from 2.0 to 30.0 inclusive. */
export function allBrackets(
  step = BRACKET_STEP_SECONDS,
  min = MIN_BRACKET_SECONDS,
  max = MAX_BRACKET_SECONDS,
): number[] {
  const out: number[] = [];
  const count = Math.round((max - min) / step);
  for (let i = 0; i <= count; i += 1) {
    out.push(Number((min + i * step).toFixed(1)));
  }
  return out;
}

/**
 * Find the two brackets that surround `seconds` and the blend weight between
 * them. `weight` is the share of the UPPER bracket, so 0 means "exactly the
 * lower bracket".
 */
export function findBracketPair(
  curves: readonly ReferenceCurve[],
  seconds: number,
): { lower: ReferenceCurve; upper: ReferenceCurve; weight: number; clamped: boolean } {
  if (curves.length === 0) throw new Error('findBracketPair: dataset has no curves');
  const first = curves[0];
  const last = curves[curves.length - 1];
  const lo = first.metadata.bracketSeconds;
  const hi = last.metadata.bracketSeconds;

  if (seconds <= lo) return { lower: first, upper: first, weight: 0, clamped: seconds < lo };
  if (seconds >= hi) return { lower: last, upper: last, weight: 0, clamped: seconds > hi };

  let i = 0;
  while (i < curves.length - 2 && curves[i + 1].metadata.bracketSeconds <= seconds) {
    i += 1;
  }
  const lower = curves[i];
  const upper = curves[i + 1];
  const a = lower.metadata.bracketSeconds;
  const b = upper.metadata.bracketSeconds;
  const weight = b === a ? 0 : (seconds - a) / (b - a);
  return { lower, upper, weight, clamped: false };
}

/**
 * Blend two bracket curves. Both are on the canonical grid with identical
 * endpoints, so a pointwise convex combination is itself a valid normalized
 * curve - strictly increasing, p(0)=0, p(1)=1 - with no repair step needed.
 */
export function blendCurves(
  lower: ReferenceCurve,
  upper: ReferenceCurve,
  weight: number,
): { u: number[]; p: number[] } {
  if (lower.u.length !== upper.u.length) {
    throw new Error('blendCurves: curves are not on a common grid');
  }
  const w = Math.min(Math.max(weight, 0), 1);
  if (w === 0) return { u: lower.u.slice(), p: lower.p.slice() };
  if (w === 1) return { u: upper.u.slice(), p: upper.p.slice() };
  const p = lower.p.map((value, i) => value * (1 - w) + upper.p[i] * w);
  p[0] = 0;
  p[p.length - 1] = 1;
  return { u: lower.u.slice(), p };
}

/** The two standard windows expressed in m/s, for overlap scoring. */
export function standardWindowMs(mode: StandardMode): SpeedWindowMs {
  return windowToMs(STANDARD_WINDOWS[mode]);
}

/** Length of the speed interval shared by two windows, m/s. */
export function windowOverlapMs(a: SpeedWindowMs, b: SpeedWindowMs): number {
  return Math.max(0, Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0));
}

/**
 * Similarity of two speed windows: intersection over union, in m/s.
 *   1.0 = identical windows, 0.0 = no overlap at all.
 * IoU is used rather than plain overlap length so a wide dataset window cannot
 * win simply by being large. This is the SECONDARY selection criterion.
 */
export function windowOverlapScore(a: SpeedWindowMs, b: SpeedWindowMs): number {
  const union = Math.max(a.v1, b.v1) - Math.min(a.v0, b.v0);
  return union <= 0 ? 0 : windowOverlapMs(a, b) / union;
}

/**
 * How much of `requested` the `reference` window actually covers, in [0, 1].
 *
 * This is the PRIMARY selection criterion. Acceleration shape depends on
 * absolute speed - drag rises with the square of it - so the question that
 * matters is "does this reference dataset describe the speeds being asked
 * about?", not "are the two windows a similar width?". A dataset that fully
 * contains the request scores 1.0 even if it is much wider.
 */
export function windowCoverageScore(requested: SpeedWindowMs, reference: SpeedWindowMs): number {
  const span = requested.v1 - requested.v0;
  return span <= 0 ? 0 : windowOverlapMs(requested, reference) / span;
}

export interface DatasetSelection {
  mode: StandardMode;
  /** Coverage of the requested window, the primary criterion. */
  score: number;
  /** Window similarity (IoU), the tie-break criterion. */
  similarity: number;
  /** True when no dataset window overlaps the request at all. */
  extrapolated: boolean;
}

/**
 * Deterministic source-dataset selection for a custom speed window.
 *
 * Rules, applied in order:
 *   1. Pick the dataset with the highest speed-window intersection-over-union.
 *   2. If every score is zero (the request lies entirely outside both windows),
 *      pick the dataset whose window MIDPOINT is closest to the requested
 *      midpoint, and flag the result as window-extrapolated.
 *   3. Break any exact numeric tie with the fixed DATASET_PRIORITY order.
 *
 * The entered performance bracket is applied afterwards, inside the selected
 * dataset, by `findBracketPair` - so both the speed window and the bracket take
 * part in the selection, and neither depends on anything but the inputs.
 */
export function selectDatasetForWindow(
  requested: SpeedWindowMs,
  available: readonly StandardMode[] = DATASET_PRIORITY,
): DatasetSelection {
  const EPS = 1e-12;
  const scored = available.map((mode) => {
    const reference = standardWindowMs(mode);
    return {
      mode,
      score: windowCoverageScore(requested, reference),
      similarity: windowOverlapScore(requested, reference),
      priority: DATASET_PRIORITY.indexOf(mode),
    };
  });

  const best = scored.reduce((acc, cur) => {
    // 1. more of the requested speed range covered
    if (cur.score > acc.score + EPS) return cur;
    if (cur.score < acc.score - EPS) return acc;
    // 2. tie: the window that is the closer match overall
    if (cur.similarity > acc.similarity + EPS) return cur;
    if (cur.similarity < acc.similarity - EPS) return acc;
    // 3. still tied: fixed priority order
    return cur.priority < acc.priority ? cur : acc;
  });

  if (best.score > 0) {
    return {
      mode: best.mode,
      score: best.score,
      similarity: best.similarity,
      extrapolated: false,
    };
  }

  // No dataset overlaps the request at all. Fall back to the nearest window by
  // midpoint speed and flag the result, so the UI can say the shape is being
  // used outside the speed range it was curated for.
  const requestedMid = (requested.v0 + requested.v1) / 2;
  const byDistance = scored.map((entry) => {
    const w = standardWindowMs(entry.mode);
    return { ...entry, distance: Math.abs((w.v0 + w.v1) / 2 - requestedMid) };
  });
  const nearest = byDistance.reduce((acc, cur) => {
    if (cur.distance < acc.distance - EPS) return cur;
    if (cur.distance > acc.distance + EPS) return acc;
    return cur.priority < acc.priority ? cur : acc;
  });
  return { mode: nearest.mode, score: 0, similarity: 0, extrapolated: true };
}

/** The dataset library the app runs against. */
export type DatasetLibrary = Readonly<Record<StandardMode, ReferenceDataset>>;

export interface ResolveOptions {
  /** Entered acceleration time for the window, seconds. */
  seconds: number;
  /** The speed window actually being raced, in m/s. */
  window: SpeedWindowMs;
  /**
   * Standard mode to read directly. When omitted the dataset is selected from
   * the window via `selectDatasetForWindow` (the custom-mode path).
   */
  mode?: StandardMode;
}

/**
 * Resolve the normalized reference curve for one car, with full provenance.
 *
 * The returned p(u) is independent of the speed window; rescaling onto the
 * requested window happens in the physics engine as
 * `v(t) = v0 + (v1 - v0) * p(t / T)`, which is exactly the axis rescale the
 * custom-window model calls for.
 */
export function resolveCurve(library: DatasetLibrary, options: ResolveOptions): ResolvedCurve {
  const selection: DatasetSelection = options.mode
    ? { mode: options.mode, score: 1, similarity: 1, extrapolated: false }
    : selectDatasetForWindow(options.window);

  const dataset = library[selection.mode];
  if (!dataset) throw new Error(`resolveCurve: no dataset for mode ${selection.mode}`);

  const clampedSeconds = Math.min(
    Math.max(options.seconds, MIN_BRACKET_SECONDS),
    MAX_BRACKET_SECONDS,
  );
  const timeClamped = clampedSeconds !== options.seconds;

  const { lower, upper, weight } = findBracketPair(dataset.curves, clampedSeconds);
  const { u, p } = blendCurves(lower, upper, weight);

  // Only brackets that actually carry weight are reported. An entered time that
  // lands exactly on a bracket has one contributor, not one plus a zero.
  const candidates =
    lower === upper
      ? [{ curve: lower, weight: 1 }]
      : [
          { curve: lower, weight: 1 - weight },
          { curve: upper, weight },
        ];
  const active = candidates.filter((c) => c.weight > 0);

  const contributions = active.map((c) => ({
    bracketSeconds: c.curve.metadata.bracketSeconds,
    weight: c.weight,
    status: c.curve.metadata.status,
  }));

  // A blend is only as trustworthy as its weakest contributor.
  const status = active.reduce<CurveStatus>(
    (acc, c) => weakestStatus(acc, c.curve.metadata.status),
    'measured',
  );
  const confidence = active.reduce<ConfidenceLevel>(
    (acc, c) => weakestConfidence(acc, c.curve.metadata.confidence),
    'high',
  );
  const sourceRunCount = active.reduce((acc, c) => acc + c.curve.metadata.sourceRunCount, 0);

  const provenance: ResolvedProvenance = {
    status,
    confidence,
    contributions,
    sourceRunCount,
    sourceMode: selection.mode,
    windowExtrapolated: selection.extrapolated,
    timeClamped,
    summary: describeProvenance(status, confidence, contributions, selection, timeClamped),
  };

  return { u, p, spline: new MonotoneCubicSpline(u, p), provenance };
}

function describeProvenance(
  status: CurveStatus,
  confidence: ConfidenceLevel,
  contributions: { bracketSeconds: number; weight: number }[],
  selection: DatasetSelection,
  timeClamped: boolean,
): string {
  const brackets =
    contributions.length === 1
      ? `${contributions[0].bracketSeconds.toFixed(1)}s bracket`
      : `${contributions[0].bracketSeconds.toFixed(1)}s/${contributions[1].bracketSeconds.toFixed(1)}s blend`;
  const parts = [`${status} - ${brackets}`, `confidence ${confidence}`];
  if (selection.extrapolated) parts.push('speed window outside reference data');
  if (timeClamped) parts.push('time clamped to bracket range');
  return parts.join(' - ');
}
