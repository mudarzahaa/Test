import { CAR_LENGTH_M, KMH_TO_MS, MPH_TO_MS } from './constants';
import type { SpeedUnit, SpeedWindowInput, SpeedWindowMs } from './types';

/** Convert a speed in `unit` to metres per second. */
export function toMetresPerSecond(value: number, unit: SpeedUnit): number {
  return unit === 'kmh' ? value * KMH_TO_MS : value * MPH_TO_MS;
}

/** Convert a speed in metres per second to `unit`. */
export function fromMetresPerSecond(valueMs: number, unit: SpeedUnit): number {
  return unit === 'kmh' ? valueMs / KMH_TO_MS : valueMs / MPH_TO_MS;
}

export const kmhToMs = (v: number): number => v * KMH_TO_MS;
export const msToKmh = (v: number): number => v / KMH_TO_MS;
export const mphToMs = (v: number): number => v * MPH_TO_MS;
export const msToMph = (v: number): number => v / MPH_TO_MS;

/** Convert between the two display units without losing precision via m/s. */
export function convertSpeed(value: number, from: SpeedUnit, to: SpeedUnit): number {
  if (from === to) return value;
  return fromMetresPerSecond(toMetresPerSecond(value, from), to);
}

/** Convert a user-entered speed window into the internal m/s representation. */
export function windowToMs(input: SpeedWindowInput): SpeedWindowMs {
  return {
    v0: toMetresPerSecond(input.startSpeed, input.unit),
    v1: toMetresPerSecond(input.endSpeed, input.unit),
  };
}

/** Express a longitudinal distance in fixed 4.7 m car lengths. */
export function metresToCarLengths(metres: number): number {
  return metres / CAR_LENGTH_M;
}

/** Express a number of fixed 4.7 m car lengths in metres. */
export function carLengthsToMetres(carLengths: number): number {
  return carLengths * CAR_LENGTH_M;
}

/** The canonical speed window for each standard mode, in display units. */
export const STANDARD_WINDOWS: Record<'kmh-100-200' | 'mph-60-130', SpeedWindowInput> = {
  'kmh-100-200': { startSpeed: 100, endSpeed: 200, unit: 'kmh' },
  'mph-60-130': { startSpeed: 60, endSpeed: 130, unit: 'mph' },
};
