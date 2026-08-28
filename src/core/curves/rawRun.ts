/**
 * Schema for a single digitized real-world run - the INPUT side of the data
 * curation pipeline.
 *
 * Dragy does not currently offer a normal CSV export, so a run reaches this
 * schema by one of the documented digitization routes in `docs/DATA_PIPELINE.md`
 * (graph tracing, timeslip point entry, or speed-overlay video frame reads).
 * Whichever route is used, the curator records where the data came from and how
 * it was extracted; nothing enters the dataset anonymously.
 */
import type { SpeedUnit, StandardMode } from '../types';
import type { ExtractionMethod, SourceReference } from './schema';

/** One digitized (time, speed) reading. */
export interface RawSample {
  /** Seconds from an arbitrary origin; only differences matter. */
  t: number;
  /** Speed in `RawRun.unit`. */
  speed: number;
}

/** A complete curated run submission. */
export interface RawRun {
  /** Stable unique id, e.g. `kmh-100-200/2024-hatch-dragy-01`. */
  id: string;
  /** Which standard window this run is being contributed to. */
  mode: StandardMode;
  /** Unit the `samples[].speed` values are expressed in. */
  unit: SpeedUnit;
  /** Where the underlying material came from. */
  source: SourceReference;
  /** How the samples were lifted out of that material. */
  extractionMethod: ExtractionMethod;
  /** Who curated the run. */
  curatedBy: string;
  /** ISO date of curation. */
  curatedDate: string;
  /** Optional, non-identifying vehicle description for reviewer context. */
  vehicle?: { description?: string; drivetrain?: string; notes?: string };
  /**
   * Digitized readings. Must span at least the mode's speed window; extra
   * samples on either side improve the endpoint interpolation and are kept.
   */
  samples: RawSample[];
  notes?: string;
}

/** A collection of run submissions, as stored on disk under `tools/data/raw`. */
export interface RawRunFile {
  schemaVersion: number;
  runs: RawRun[];
}

/** Result of validating one run against the ingestion rules. */
export interface RunValidationResult {
  runId: string;
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Elapsed time across the mode's speed window, seconds. Present when ok. */
  windowSeconds?: number;
}
