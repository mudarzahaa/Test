/**
 * User-input validation.
 *
 * Returns structured, field-addressed problems so the setup screen can put each
 * message next to the control that caused it. Nothing here throws: bad input is
 * an expected state, not an exception.
 */
import { MAX_BRACKET_SECONDS, MIN_BRACKET_SECONDS } from '../constants';
import { STANDARD_WINDOWS, toMetresPerSecond } from '../units';
import type { CarId, CarSpec, SpeedUnit, SpeedWindowInput, TestMode } from '../types';

/** Loosest sane custom time bound, seconds. Wider than the bracket range. */
export const MIN_CUSTOM_SECONDS = 0.2;
export const MAX_CUSTOM_SECONDS = 600;

/** Loosest sane custom speed bound, in each unit. */
export const MAX_CUSTOM_SPEED = { kmh: 1000, mph: 620 } as const;

/** Smallest usable custom speed window, in each unit. */
export const MIN_CUSTOM_SPEED_DELTA = { kmh: 5, mph: 3 } as const;

export type FieldKey =
  | 'startSpeed'
  | 'endSpeed'
  | `car.${CarId}.name`
  | `car.${CarId}.time`
  | `car.${CarId}.color`;

export interface FieldError {
  field: FieldKey;
  message: string;
}

/** Raw, unparsed values straight off the text inputs. */
export interface RawCarInput {
  id: CarId;
  name: string;
  color: string;
  /** Acceleration time as typed. */
  timeText: string;
}

export interface RawRaceInput {
  mode: TestMode;
  cars: readonly [RawCarInput, RawCarInput];
  /** Only read when `mode` is 'custom'. */
  customStartText: string;
  customEndText: string;
  customUnit: SpeedUnit;
}

export interface ValidatedRaceInput {
  mode: TestMode;
  window: SpeedWindowInput;
  cars: [CarSpec, CarSpec];
}

export type ValidationOutcome =
  | { ok: true; value: ValidatedRaceInput; warnings: FieldError[] }
  | { ok: false; errors: FieldError[]; warnings: FieldError[] };

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Strict decimal parse.
 *
 * `Number('')` is 0 and `parseFloat('12abc')` is 12, so neither is safe for a
 * field where "missing" and "non-numeric" must be distinguishable errors.
 * A leading `+`, a leading `.`, and a comma decimal separator are all accepted.
 */
export function parseDecimal(text: string): { ok: true; value: number } | { ok: false; reason: 'empty' | 'not-a-number' } {
  const trimmed = (text ?? '').trim().replace(',', '.');
  if (trimmed.length === 0) return { ok: false, reason: 'empty' };
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return { ok: false, reason: 'not-a-number' };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { ok: false, reason: 'not-a-number' };
  return { ok: true, value };
}

function validateTime(
  car: RawCarInput,
  mode: TestMode,
  errors: FieldError[],
  warnings: FieldError[],
): number | null {
  const field: FieldKey = `car.${car.id}.time`;
  const parsed = parseDecimal(car.timeText);
  if (!parsed.ok) {
    errors.push({
      field,
      message: parsed.reason === 'empty' ? 'Enter an acceleration time.' : 'Time must be a number.',
    });
    return null;
  }
  const value = parsed.value;
  if (value < 0) {
    errors.push({ field, message: 'Time cannot be negative.' });
    return null;
  }
  if (value === 0) {
    errors.push({ field, message: 'Time must be greater than zero.' });
    return null;
  }

  if (mode === 'custom') {
    if (value < MIN_CUSTOM_SECONDS || value > MAX_CUSTOM_SECONDS) {
      errors.push({
        field,
        message: `Time must be between ${MIN_CUSTOM_SECONDS} and ${MAX_CUSTOM_SECONDS} s.`,
      });
      return null;
    }
    if (value < MIN_BRACKET_SECONDS || value > MAX_BRACKET_SECONDS) {
      warnings.push({
        field,
        message: `Outside the ${MIN_BRACKET_SECONDS}-${MAX_BRACKET_SECONDS} s reference range; the curve shape is clamped to the nearest bracket.`,
      });
    }
    return value;
  }

  if (value < MIN_BRACKET_SECONDS || value > MAX_BRACKET_SECONDS) {
    errors.push({
      field,
      message: `Time must be between ${MIN_BRACKET_SECONDS.toFixed(1)} and ${MAX_BRACKET_SECONDS.toFixed(1)} s.`,
    });
    return null;
  }
  return value;
}

function validateCarMeta(car: RawCarInput, errors: FieldError[]): string {
  const name = (car.name ?? '').trim();
  if (name.length === 0) {
    errors.push({ field: `car.${car.id}.name`, message: 'Enter a name.' });
  } else if (name.length > 24) {
    errors.push({ field: `car.${car.id}.name`, message: 'Name must be 24 characters or fewer.' });
  }
  if (!HEX_COLOR.test(car.color ?? '')) {
    errors.push({ field: `car.${car.id}.color`, message: 'Pick a colour.' });
  }
  return name;
}

/** Validate the custom speed window. Returns null when unusable. */
function validateCustomWindow(
  input: RawRaceInput,
  errors: FieldError[],
): SpeedWindowInput | null {
  const unit = input.customUnit;
  const maxSpeed = MAX_CUSTOM_SPEED[unit];
  const minDelta = MIN_CUSTOM_SPEED_DELTA[unit];

  const start = parseDecimal(input.customStartText);
  const end = parseDecimal(input.customEndText);

  if (!start.ok) {
    errors.push({
      field: 'startSpeed',
      message: start.reason === 'empty' ? 'Enter a starting speed.' : 'Starting speed must be a number.',
    });
  }
  if (!end.ok) {
    errors.push({
      field: 'endSpeed',
      message: end.reason === 'empty' ? 'Enter an ending speed.' : 'Ending speed must be a number.',
    });
  }
  if (!start.ok || !end.ok) return null;

  let failed = false;
  if (start.value < 0) {
    errors.push({ field: 'startSpeed', message: 'Starting speed cannot be negative.' });
    failed = true;
  }
  if (end.value < 0) {
    errors.push({ field: 'endSpeed', message: 'Ending speed cannot be negative.' });
    failed = true;
  }
  if (start.value > maxSpeed) {
    errors.push({ field: 'startSpeed', message: `Starting speed must be at most ${maxSpeed} ${unit === 'kmh' ? 'km/h' : 'mph'}.` });
    failed = true;
  }
  if (end.value > maxSpeed) {
    errors.push({ field: 'endSpeed', message: `Ending speed must be at most ${maxSpeed} ${unit === 'kmh' ? 'km/h' : 'mph'}.` });
    failed = true;
  }
  if (failed) return null;

  if (end.value <= start.value) {
    errors.push({
      field: 'endSpeed',
      message: 'Ending speed must be higher than the starting speed.',
    });
    return null;
  }
  if (end.value - start.value < minDelta) {
    errors.push({
      field: 'endSpeed',
      message: `The speed window must span at least ${minDelta} ${unit === 'kmh' ? 'km/h' : 'mph'}.`,
    });
    return null;
  }

  return { startSpeed: start.value, endSpeed: end.value, unit };
}

/** Validate a complete race entry. */
export function validateRaceInput(input: RawRaceInput): ValidationOutcome {
  const errors: FieldError[] = [];
  const warnings: FieldError[] = [];

  const window =
    input.mode === 'custom'
      ? validateCustomWindow(input, errors)
      : STANDARD_WINDOWS[input.mode];

  const specs: CarSpec[] = [];
  for (const car of input.cars) {
    const name = validateCarMeta(car, errors);
    const time = validateTime(car, input.mode, errors, warnings);
    if (time !== null) {
      specs.push({ id: car.id, name, color: car.color, testTimeSeconds: time });
    }
  }

  if (errors.length > 0 || !window || specs.length !== 2) {
    return { ok: false, errors, warnings };
  }

  return {
    ok: true,
    value: {
      mode: input.mode,
      window,
      cars: [specs[0], specs[1]] as [CarSpec, CarSpec],
    },
    warnings,
  };
}

/** Convenience: does a window make physical sense once converted to m/s? */
export function isUsableWindow(window: SpeedWindowInput): boolean {
  const v0 = toMetresPerSecond(window.startSpeed, window.unit);
  const v1 = toMetresPerSecond(window.endSpeed, window.unit);
  return Number.isFinite(v0) && Number.isFinite(v1) && v1 > v0 && v0 >= 0;
}
