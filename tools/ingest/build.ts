/**
 * Dataset builder: curated run submissions -> the two shipped reference
 * datasets.
 *
 * Pipeline per standard mode:
 *   1. load every run submission for the mode,
 *   2. validate each one; rejected runs are reported, never silently dropped,
 *   3. normalize each surviving run to the canonical (u, p) grid,
 *   4. group runs into half-second brackets by their measured window time,
 *   5. per bracket: pointwise median -> Savitzky-Golay -> isotonic -> pin
 *      endpoints, and stamp status 'measured',
 *   6. fill brackets that have no runs:
 *        - between two measured brackets -> blend them, status 'interpolated',
 *        - with no measured bracket anywhere -> the provisional physics model,
 *          status 'provisional'.
 *
 * Status is DERIVED here, at build time, from what actually backed the curve.
 * There is no code path that lets a curator hand-write 'measured'.
 */
import {
  DATASET_SCHEMA_VERSION,
  MAX_BRACKET_SECONDS,
  MIN_BRACKET_SECONDS,
} from '../../src/core/constants';
import {
  bracketFor,
  medianCurve,
  normalizeRun,
  validateRun,
  type NormalizedRun,
} from '../../src/core/curves/normalize';
import { allBrackets } from '../../src/core/curves/registry';
import type {
  BracketMetadata,
  ConfidenceLevel,
  ReferenceCurve,
  ReferenceDataset,
  SourceReference,
} from '../../src/core/curves/schema';
import type { RawRun, RunValidationResult } from '../../src/core/curves/rawRun';
import { STANDARD_WINDOWS, windowToMs } from '../../src/core/units';
import type { StandardMode } from '../../src/core/types';
import { generateProvisionalCurve } from './provisional';

export const BUILDER_VERSION = '1.0.0';

/** Reference for a curve that came from the road-load model, not a measurement. */
export const PROVISIONAL_SOURCE: SourceReference = {
  id: 'physics-model/road-load-v1',
  kind: 'physics-model',
  title: 'RaceGap provisional road-load model (a = P/v - k*v^2 - c)',
  notes:
    'Mathematically generated development data. NOT a Dragy measurement and not derived from one. See tools/ingest/provisional.ts and docs/PROVENANCE.md.',
};

export interface BuildOptions {
  /** ISO date stamped on every bracket built in this run. */
  curatedDate?: string;
  /** ISO timestamp stamped on the dataset. Fixed value keeps builds reproducible. */
  generatedAt?: string;
}

export interface BuildReport {
  mode: StandardMode;
  dataset: ReferenceDataset;
  validations: RunValidationResult[];
  acceptedRuns: number;
  rejectedRuns: number;
  measuredBrackets: number;
  interpolatedBrackets: number;
  provisionalBrackets: number;
}

/**
 * Confidence from the number of agreeing runs behind a bracket.
 * Deliberately conservative: one run is never better than 'low'.
 */
export function confidenceForRunCount(runCount: number): ConfidenceLevel {
  if (runCount >= 5) return 'high';
  if (runCount >= 3) return 'medium';
  if (runCount >= 1) return 'low';
  return 'none';
}

/** Deduplicate sources by id, preserving first-seen order. */
function uniqueSources(runs: readonly RawRun[]): SourceReference[] {
  const seen = new Map<string, SourceReference>();
  for (const run of runs) {
    if (run.source && !seen.has(run.source.id)) seen.set(run.source.id, run.source);
  }
  return [...seen.values()];
}

/** The single extraction method for a bracket, or a marker when runs mix methods. */
function extractionMethodFor(runs: readonly RawRun[]): BracketMetadata['extractionMethod'] {
  const methods = new Set(runs.map((r) => r.extractionMethod));
  if (methods.size === 1) return [...methods][0];
  // Mixed-method brackets are legal; report the dominant digitization route.
  return 'dragy-graph-digitized';
}

/** Build one mode's dataset from the supplied runs. */
export function buildDataset(
  mode: StandardMode,
  allRuns: readonly RawRun[],
  options: BuildOptions = {},
): BuildReport {
  const curatedDate = options.curatedDate ?? new Date().toISOString().slice(0, 10);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const windowInput = STANDARD_WINDOWS[mode];
  const window = windowToMs(windowInput);

  const modeRuns = allRuns.filter((r) => r.mode === mode);
  const validations: RunValidationResult[] = [];
  const accepted: { run: RawRun; normalized: NormalizedRun }[] = [];

  for (const run of modeRuns) {
    const result = validateRun(run, window);
    validations.push(result);
    if (result.ok) {
      accepted.push({ run, normalized: normalizeRun(run, window) });
    }
  }

  // Group accepted runs by their nearest half-second bracket.
  const byBracket = new Map<number, { run: RawRun; normalized: NormalizedRun }[]>();
  for (const entry of accepted) {
    const bracket = bracketFor(entry.normalized.windowSeconds);
    const list = byBracket.get(bracket) ?? [];
    list.push(entry);
    byBracket.set(bracket, list);
  }

  const brackets = allBrackets();
  const curves = new Map<number, ReferenceCurve>();

  // Stage 1: measured brackets.
  for (const bracket of brackets) {
    const entries = byBracket.get(bracket);
    if (!entries?.length) continue;
    const { u, p } = medianCurve(entries.map((e) => e.normalized));
    const runs = entries.map((e) => e.run);
    curves.set(bracket, {
      metadata: {
        mode,
        bracketSeconds: bracket,
        sourceRunCount: runs.length,
        sources: uniqueSources(runs),
        extractionMethod: extractionMethodFor(runs),
        status: 'measured',
        confidence: confidenceForRunCount(runs.length),
        curatedDate,
        notes: `Pointwise median of ${runs.length} validated run(s), Savitzky-Golay smoothed and isotonic-constrained.`,
      },
      u,
      p,
    });
  }

  const measuredBrackets = [...curves.keys()].sort((a, b) => a - b);

  // Stage 2: fill the gaps.
  for (const bracket of brackets) {
    if (curves.has(bracket)) continue;

    const lower = [...measuredBrackets].reverse().find((b) => b < bracket);
    const upper = measuredBrackets.find((b) => b > bracket);

    if (lower !== undefined && upper !== undefined) {
      // Between two measured brackets: linear blend in bracket time.
      const a = curves.get(lower)!;
      const b = curves.get(upper)!;
      const w = (bracket - lower) / (upper - lower);
      const p = a.p.map((value, i) => value * (1 - w) + b.p[i] * w);
      p[0] = 0;
      p[p.length - 1] = 1;
      curves.set(bracket, {
        metadata: {
          mode,
          bracketSeconds: bracket,
          sourceRunCount: 0,
          sources: [...uniqueSources([]), ...a.metadata.sources, ...b.metadata.sources],
          extractionMethod: 'bracket-interpolation',
          status: 'interpolated',
          confidence: 'low',
          curatedDate,
          interpolatedFrom: [lower, upper],
          notes: `No validated runs in this bracket. Interpolated from the measured ${lower.toFixed(1)}s and ${upper.toFixed(1)}s brackets at weight ${w.toFixed(3)}.`,
        },
        u: a.u.slice(),
        p,
      });
      continue;
    }

    if (lower !== undefined || upper !== undefined) {
      // Outside the measured span on one side: hold the nearest measured shape.
      const nearest = curves.get(lower ?? upper!)!;
      curves.set(bracket, {
        metadata: {
          mode,
          bracketSeconds: bracket,
          sourceRunCount: 0,
          sources: nearest.metadata.sources,
          extractionMethod: 'bracket-interpolation',
          status: 'interpolated',
          confidence: 'low',
          curatedDate,
          interpolatedFrom: [lower ?? upper!],
          notes: `Outside the measured bracket span. Shape held from the nearest measured bracket (${(lower ?? upper!).toFixed(1)}s).`,
        },
        u: nearest.u.slice(),
        p: nearest.p.slice(),
      });
      continue;
    }

    // Stage 3: nothing measured anywhere in this mode - provisional model.
    const { u, p, specificPower } = generateProvisionalCurve(window, bracket);
    curves.set(bracket, {
      metadata: {
        mode,
        bracketSeconds: bracket,
        sourceRunCount: 0,
        sources: [PROVISIONAL_SOURCE],
        extractionMethod: 'physics-model-provisional',
        status: 'provisional',
        confidence: 'low',
        curatedDate,
        notes: `Road-load model, solved specific power ${specificPower.toFixed(1)} W/kg. Development data - NOT a measurement.`,
      },
      u,
      p,
    });
  }

  const ordered = brackets.map((b) => curves.get(b)!);
  const dataset: ReferenceDataset = {
    schemaVersion: DATASET_SCHEMA_VERSION,
    mode,
    speedWindow: {
      startSpeed: windowInput.startSpeed,
      endSpeed: windowInput.endSpeed,
      unit: windowInput.unit,
    },
    generatedAt,
    builderVersion: BUILDER_VERSION,
    curves: ordered,
  };

  const count = (status: string): number =>
    ordered.filter((c) => c.metadata.status === status).length;

  return {
    mode,
    dataset,
    validations,
    acceptedRuns: accepted.length,
    rejectedRuns: modeRuns.length - accepted.length,
    measuredBrackets: count('measured'),
    interpolatedBrackets: count('interpolated'),
    provisionalBrackets: count('provisional'),
  };
}

export const BRACKET_RANGE = {
  min: MIN_BRACKET_SECONDS,
  max: MAX_BRACKET_SECONDS,
  count: allBrackets().length,
};
