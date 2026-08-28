/**
 * Terminal-acceleration fit.
 *
 * When the faster car reaches the ending speed the race is not over - the
 * slower car is still running - so the faster car has to be continued past the
 * end of its reference curve.
 *
 * The continuation acceleration is NOT the last derivative sample of the curve.
 * A single endpoint derivative is the noisiest value on a digitized curve: it
 * sits where smoothing has the least support and where a trailing gearshift dip
 * does the most damage. Instead a straight line is least-squares fitted to
 * v(t) over a stable trailing section of the smoothed curve (u in
 * [terminalFitStartU, 1], 25 samples by default) and its slope is used.
 *
 * That slope is the MEAN acceleration over the final section rather than the
 * instantaneous value at t = T. That is a deliberate trade: it is stable across
 * digitization noise, whereas the instantaneous value is not. Because
 * acceleration is still decaying at the end of the window, the fit is very
 * slightly optimistic; the resulting error in the extrapolated section is
 * quantified in `docs/PHYSICS.md`.
 *
 * Two guards are applied afterwards:
 *   - a positive floor, because a real car does keep accelerating past the
 *     window; a zero or negative fit would be a curve artifact, not physics;
 *   - a ceiling at the acceleration measured at the start of the fit window,
 *     because acceleration cannot rise again as speed rises.
 */
import { MIN_TERMINAL_ACCEL_MS2, TERMINAL_FIT_START_U } from '../constants';
import type { MonotoneCubicSpline } from '../numeric/pchip';
import { linearFit } from '../numeric/smoothing';
import type { SpeedWindowMs } from '../types';

export interface TerminalFit {
  /** Acceleration used beyond the entered interval, m/s^2. */
  accelerationMs2: number;
  /** Raw least-squares slope before the guards were applied. */
  rawSlopeMs2: number;
  /** Normalized time at which the fit window started. */
  fitStartU: number;
  /** Samples used in the fit. */
  sampleCount: number;
  /** True when a guard changed the fitted value. */
  clamped: boolean;
}

export interface TerminalFitOptions {
  terminalFitStartU?: number;
  terminalFitSamples?: number;
}

/**
 * Least-squares fit the terminal acceleration of a normalized curve, rescaled
 * onto a real speed window and elapsed time.
 */
export function fitTerminalAcceleration(
  curve: MonotoneCubicSpline,
  window: SpeedWindowMs,
  T: number,
  options: TerminalFitOptions = {},
): TerminalFit {
  const fitStartU = clamp01(options.terminalFitStartU ?? TERMINAL_FIT_START_U);
  const sampleCount = Math.max(options.terminalFitSamples ?? 25, 3);
  const dv = window.v1 - window.v0;

  const times: number[] = new Array(sampleCount);
  const speeds: number[] = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const u = fitStartU + ((1 - fitStartU) * i) / (sampleCount - 1);
    times[i] = u * T;
    speeds[i] = window.v0 + dv * curve.at(u);
  }

  const { slope } = linearFit(times, speeds);

  // Ceiling: instantaneous acceleration where the fit window begins. A fitted
  // slope above it would mean acceleration increasing with speed at the very
  // end of a pull, which the source curve does not show.
  const ceiling = (dv / T) * curve.derivativeAt(fitStartU);
  let accelerationMs2 = slope;
  let clamped = false;
  if (!Number.isFinite(accelerationMs2) || accelerationMs2 < MIN_TERMINAL_ACCEL_MS2) {
    accelerationMs2 = MIN_TERMINAL_ACCEL_MS2;
    clamped = true;
  }
  if (Number.isFinite(ceiling) && ceiling >= MIN_TERMINAL_ACCEL_MS2 && accelerationMs2 > ceiling) {
    accelerationMs2 = ceiling;
    clamped = true;
  }

  return { accelerationMs2, rawSlopeMs2: slope, fitStartU, sampleCount, clamped };
}

const clamp01 = (x: number): number => Math.min(Math.max(x, 0), 0.999);
