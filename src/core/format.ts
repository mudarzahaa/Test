/**
 * Display formatting.
 *
 * ROUNDING POLICY: every calculation keeps full double precision end to end.
 * Rounding happens here and nowhere else, immediately before a value is shown.
 * The fixed decimal counts below are the app-wide convention:
 *
 *   distance      1 dp, metres            "12.4 m"
 *   car lengths   2 dp                    "2.64 lengths"
 *   speed         1 dp, display unit      "178.3 km/h"
 *   time          2 dp, seconds           "9.30 s"
 *   acceleration  2 dp                    "1.85 m/s^2"
 */
import { fromMetresPerSecond } from './units';
import type { SpeedUnit } from './types';

export const UNIT_LABEL: Record<SpeedUnit, string> = { kmh: 'km/h', mph: 'mph' };

export const DECIMALS = {
  distance: 1,
  carLengths: 2,
  speed: 1,
  time: 2,
  acceleration: 2,
} as const;

/** Round half away from zero, avoiding the binary-float bias of toFixed. */
export function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  return Math.sign(value) * Math.round(Math.abs(value) * factor + Number.EPSILON) / factor;
}

function fixed(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '--';
  return roundTo(value, decimals).toFixed(decimals);
}

export const formatDistance = (metres: number): string =>
  `${fixed(metres, DECIMALS.distance)} m`;

export const formatCarLengths = (lengths: number): string =>
  `${fixed(lengths, DECIMALS.carLengths)}`;

export const formatTime = (seconds: number): string => `${fixed(seconds, DECIMALS.time)} s`;

export const formatAcceleration = (a: number): string =>
  `${fixed(a, DECIMALS.acceleration)} m/s²`;

/** Format a speed given in m/s into the user's display unit. */
export function formatSpeed(speedMs: number, unit: SpeedUnit, withUnit = true): string {
  const converted = fromMetresPerSecond(speedMs, unit);
  const text = fixed(converted, DECIMALS.speed);
  return withUnit ? `${text} ${UNIT_LABEL[unit]}` : text;
}

/** Numeric-only speed in the display unit, already rounded for display. */
export function speedValue(speedMs: number, unit: SpeedUnit): number {
  return roundTo(fromMetresPerSecond(speedMs, unit), DECIMALS.speed);
}
