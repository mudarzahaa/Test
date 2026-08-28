/**
 * Reference-curve schema.
 *
 * DATA INTEGRITY CONTRACT
 * -----------------------
 * Every stored bracket carries full provenance. `status` is the single field
 * that says how the curve came to exist and it is never optional:
 *
 *   'measured'     - derived from >= 1 digitized real-world source run that
 *                    passed validation. `sources` lists them.
 *   'interpolated' - no valid source runs for this bracket; the curve was
 *                    blended from the nearest adequately sourced MEASURED
 *                    brackets. `interpolatedFrom` names them.
 *   'provisional'  - no real-world source material at all. The curve comes from
 *                    the documented road-load physics model in
 *                    `tools/ingest/provisional.ts`. It is development data.
 *
 * A curve must NEVER be relabelled 'measured' unless real digitized runs back
 * it. The builder derives `status` from the run count; it is not hand-set.
 */
import type { SpeedUnit, StandardMode } from '../types';

export type CurveStatus = 'measured' | 'interpolated' | 'provisional';

/** Qualitative confidence in the bracket, driven by run count and agreement. */
export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

/** How the samples were lifted out of the source material. */
export type ExtractionMethod =
  | 'dragy-graph-digitized'
  | 'dragy-timeslip-points'
  | 'speed-overlay-video-frames'
  | 'published-test-table'
  | 'physics-model-provisional'
  | 'bracket-interpolation';

/** A citable origin for one or more runs. */
export interface SourceReference {
  /** Stable slug, unique within the dataset. */
  id: string;
  kind:
    | 'dragy-graph'
    | 'dragy-timeslip'
    | 'speed-overlay-video'
    | 'published-test'
    | 'physics-model';
  /** Human-readable description of the source. */
  title: string;
  /** Public URL of the shared graph / video / article, when one exists. */
  url?: string;
  /** ISO date the source was published, when known. */
  publishedDate?: string;
  /** Who digitized it and anything a reviewer needs to re-check the work. */
  notes?: string;
}

/** Provenance block attached to every bracket. Required by the spec. */
export interface BracketMetadata {
  /** Which standard test window this bracket belongs to. */
  mode: StandardMode;
  /** Bracket time in seconds: 2.0, 2.5, ... 30.0. */
  bracketSeconds: number;
  /** Number of validated source runs that contributed to the median. */
  sourceRunCount: number;
  /** Every source that contributed, or the model reference for provisional. */
  sources: SourceReference[];
  /** How the underlying samples were obtained. */
  extractionMethod: ExtractionMethod;
  /** Measured / interpolated / provisional. See the contract above. */
  status: CurveStatus;
  /** Confidence in this bracket's shape. */
  confidence: ConfidenceLevel;
  /** ISO date the bracket was curated or last rebuilt. */
  curatedDate: string;
  /** Bracket times this curve was interpolated from, when status is 'interpolated'. */
  interpolatedFrom?: number[];
  /** Free-form curation notes surfaced in the coverage report. */
  notes?: string;
}

/**
 * A normalized reference acceleration curve.
 *
 * `u` is normalized time (t / T) and `p` is normalized speed progress, so the
 * curve is independent of both the absolute speed window and the entered time.
 * Invariants enforced by the builder and re-checked by `validateCurve`:
 *   u[0] = 0, u[last] = 1, u strictly increasing
 *   p[0] = 0, p[last] = 1, p strictly increasing
 */
export interface ReferenceCurve {
  metadata: BracketMetadata;
  u: number[];
  p: number[];
}

/** The built, app-consumable dataset for one standard mode. */
export interface ReferenceDataset {
  schemaVersion: number;
  mode: StandardMode;
  /** The speed window this dataset describes, in its native display unit. */
  speedWindow: {
    startSpeed: number;
    endSpeed: number;
    unit: SpeedUnit;
  };
  /** ISO timestamp of the build that produced this file. */
  generatedAt: string;
  /** Version string of the builder, so a rebuild is traceable. */
  builderVersion: string;
  /** Sorted ascending by `metadata.bracketSeconds`. */
  curves: ReferenceCurve[];
}

/** Structural validation of a single curve. Returns human-readable problems. */
export function validateCurve(curve: ReferenceCurve): string[] {
  const errors: string[] = [];
  const { u, p, metadata } = curve;
  const where = `${metadata?.mode ?? '?'} @ ${metadata?.bracketSeconds ?? '?'}s`;

  if (!metadata) return [`${where}: missing metadata`];
  if (!metadata.status) errors.push(`${where}: missing status`);
  if (!metadata.confidence) errors.push(`${where}: missing confidence`);
  if (!metadata.curatedDate) errors.push(`${where}: missing curatedDate`);
  if (!metadata.extractionMethod) errors.push(`${where}: missing extractionMethod`);
  if (!Array.isArray(metadata.sources)) errors.push(`${where}: missing sources array`);
  if (typeof metadata.sourceRunCount !== 'number') {
    errors.push(`${where}: missing sourceRunCount`);
  }
  if (metadata.status === 'measured' && (metadata.sourceRunCount ?? 0) < 1) {
    errors.push(`${where}: status 'measured' requires at least one source run`);
  }
  if (metadata.status === 'interpolated' && !metadata.interpolatedFrom?.length) {
    errors.push(`${where}: status 'interpolated' requires interpolatedFrom`);
  }
  if (metadata.status === 'provisional' && (metadata.sourceRunCount ?? 0) > 0) {
    errors.push(`${where}: status 'provisional' must not claim source runs`);
  }

  if (!u || !p || u.length !== p.length) {
    errors.push(`${where}: u and p must be equal-length arrays`);
    return errors;
  }
  if (u.length < 3) errors.push(`${where}: need at least 3 samples`);
  if (u[0] !== 0) errors.push(`${where}: u[0] must be exactly 0, got ${u[0]}`);
  if (u[u.length - 1] !== 1) errors.push(`${where}: u[last] must be exactly 1`);
  if (p[0] !== 0) errors.push(`${where}: p(0) must be exactly 0, got ${p[0]}`);
  if (p[p.length - 1] !== 1) errors.push(`${where}: p(1) must be exactly 1`);

  for (let i = 1; i < u.length; i += 1) {
    if (!(u[i] > u[i - 1])) errors.push(`${where}: u not strictly increasing at ${i}`);
    if (!(p[i] > p[i - 1])) errors.push(`${where}: p not strictly increasing at ${i}`);
  }
  for (let i = 0; i < u.length; i += 1) {
    if (!Number.isFinite(u[i]) || !Number.isFinite(p[i])) {
      errors.push(`${where}: non-finite sample at ${i}`);
      break;
    }
  }
  return errors;
}

/** Structural validation of a whole dataset, including bracket coverage. */
export function validateDataset(dataset: ReferenceDataset): string[] {
  const errors: string[] = [];
  if (dataset.schemaVersion !== 1) {
    errors.push(`unsupported schemaVersion ${dataset.schemaVersion}`);
  }
  if (!dataset.curves?.length) {
    errors.push('dataset has no curves');
    return errors;
  }
  for (let i = 1; i < dataset.curves.length; i += 1) {
    const prev = dataset.curves[i - 1].metadata.bracketSeconds;
    const cur = dataset.curves[i].metadata.bracketSeconds;
    if (!(cur > prev)) errors.push(`curves not sorted ascending at index ${i}`);
  }
  for (const curve of dataset.curves) {
    if (curve.metadata.mode !== dataset.mode) {
      errors.push(`curve ${curve.metadata.bracketSeconds}s has mode ${curve.metadata.mode}`);
    }
    errors.push(...validateCurve(curve));
  }
  return errors;
}
