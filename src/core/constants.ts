/**
 * Physical and domain constants shared by the whole engine.
 *
 * Every value here is exact-by-definition or an explicit modelling choice that
 * is documented in `docs/PHYSICS.md`. Nothing in this file is derived from a
 * measurement.
 */

/** Exact: 1 km/h = 1000/3600 m/s. */
export const KMH_TO_MS = 1000 / 3600;

/** Exact: 1 international mile = 1609.344 m, so 1 mph = 1609.344/3600 m/s. */
export const MPH_TO_MS = 1609.344 / 3600;

/**
 * Fixed vehicle length used whenever a lead is expressed in "car lengths".
 * Mandated by the product spec; it is a display convention, not a measurement
 * of either compared car.
 */
export const CAR_LENGTH_M = 4.7;

/** Inclusive lower bound for a standard-mode acceleration time, in seconds. */
export const MIN_BRACKET_SECONDS = 2.0;

/** Inclusive upper bound for a standard-mode acceleration time, in seconds. */
export const MAX_BRACKET_SECONDS = 30.0;

/** Spacing of the reference performance brackets, in seconds. */
export const BRACKET_STEP_SECONDS = 0.5;

/**
 * Canonical normalized-time grid resolution for every stored reference curve.
 * 101 samples => u = 0.00, 0.01, ... 1.00.
 */
export const CANONICAL_GRID_POINTS = 101;

/**
 * Normalized-time position where the terminal-acceleration fit window starts.
 * The fit runs over u in [TERMINAL_FIT_START_U, 1].
 */
export const TERMINAL_FIT_START_U = 0.85;

/**
 * Floor applied to a fitted terminal acceleration, in m/s^2. A real car still
 * accelerates past the end of the measured window; a zero or negative fit would
 * be a curve-shape artifact, not physics.
 */
export const MIN_TERMINAL_ACCEL_MS2 = 0.05;

/** Schema version of the built reference datasets. */
export const DATASET_SCHEMA_VERSION = 1;
