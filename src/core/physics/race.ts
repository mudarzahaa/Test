/**
 * The two-car race model.
 *
 * Both cars start at the same instant, from the same longitudinal position, at
 * the same starting speed. Each follows its own reference-derived trajectory.
 * The race runs until the SLOWER car reaches the ending speed; the faster car
 * is extrapolated past its own finish for that remaining time.
 *
 * Everything here is a pure function of the setup - there is no clock, no
 * frame, no animation. The UI samples `stateAt(t)`; the results panel reads the
 * two snapshots. Both read the same trajectories, so what is drawn and what is
 * reported can never disagree.
 */
import { CAR_LENGTH_M } from '../constants';
import { metresToCarLengths } from '../units';
import type { CarId, CarSpec, SpeedWindowMs, StandardMode } from '../types';
import type { DatasetLibrary, ResolvedProvenance } from '../curves/registry';
import { resolveCurve } from '../curves/registry';
import { Trajectory, type CarState, type TrajectoryOptions } from './trajectory';

/**
 * Extrapolating a constant acceleration for longer than this is flagged as
 * unreliable, in absolute seconds...
 */
export const EXTRAPOLATION_WARN_SECONDS = 4;

/** ...or when it exceeds this multiple of the faster car's own interval. */
export const EXTRAPOLATION_WARN_RATIO = 0.5;

export interface RaceSetup {
  /** The speed window both cars run, in m/s. */
  window: SpeedWindowMs;
  /**
   * Standard mode to read the reference dataset from. Omitted for a custom
   * window, in which case the source dataset is selected from the window.
   */
  mode?: StandardMode;
  /** Exactly two cars. */
  cars: readonly [CarSpec, CarSpec];
}

/** One car, resolved and ready to race. */
export interface RaceCar {
  spec: CarSpec;
  trajectory: Trajectory;
  provenance: ResolvedProvenance;
}

/** Live state of the whole race at one instant. */
export interface RaceState {
  /** Absolute elapsed time since the common start, seconds. */
  t: number;
  cars: Record<CarId, CarState>;
  /** Leading car, or null when the two are exactly level. */
  leaderId: CarId | null;
  /** Absolute longitudinal separation, metres. */
  gapMeters: number;
  /** The same separation in fixed 4.7 m car lengths. */
  gapCarLengths: number;
  /** True once both cars have reached the ending speed. */
  finished: boolean;
}

/** A reported result snapshot. */
export interface Snapshot {
  /** 'A' = the moment the faster car finishes; 'B' = the slower car finishes. */
  key: 'A' | 'B';
  /** Human-readable description of the instant. */
  label: string;
  /** Elapsed time of the snapshot, seconds. */
  atTimeSeconds: number;
  /** Car that is ahead, or null on an exact tie. */
  leaderId: CarId | null;
  gapMeters: number;
  gapCarLengths: number;
  /**
   * The car the snapshot reports a speed for: the SLOWER car in snapshot A,
   * the FASTER car in snapshot B.
   */
  subjectCarId: CarId;
  subjectSpeedMs: number;
  /** True when the subject speed comes from the extrapolated continuation. */
  subjectSpeedExtrapolated: boolean;
}

export interface RaceResult {
  setup: RaceSetup;
  cars: Record<CarId, RaceCar>;
  /** Car with the shorter entered time. On a tie this is 'A'. */
  fasterCarId: CarId;
  /** Car with the longer entered time. On a tie this is 'B'. */
  slowerCarId: CarId;
  /** True when both entered times are equal. */
  isTie: boolean;
  /** Total race duration = the slower car's entered time, seconds. */
  durationSeconds: number;
  /** |T_A - T_B|, seconds. */
  timeAdvantageSeconds: number;
  /**
   * How long the faster car is extrapolated past its own interval, seconds.
   * Equal to `timeAdvantageSeconds`; named separately because it is what makes
   * the tail of the calculation uncertain.
   */
  extrapolationSeconds: number;
  /**
   * True when the extrapolated section is long enough that a CONSTANT terminal
   * acceleration stops being a defensible model - drag would flatten a real car
   * out long before. The UI surfaces this; the numbers are still reported, but
   * as a clearly-labelled extrapolation. See `docs/LIMITATIONS.md`.
   */
  extrapolationUnreliable: boolean;
  snapshotA: Snapshot;
  snapshotB: Snapshot;
  /** Fixed car length used for the car-length figures, metres. */
  carLengthM: number;
  stateAt(t: number): RaceState;
}

/** Build the trajectories and both snapshots for a validated setup. */
export function buildRace(
  library: DatasetLibrary,
  setup: RaceSetup,
  options: TrajectoryOptions = {},
): RaceResult {
  const [specA, specB] = setup.cars;

  const make = (spec: CarSpec): RaceCar => {
    const resolved = resolveCurve(library, {
      seconds: spec.testTimeSeconds,
      window: setup.window,
      mode: setup.mode,
    });
    return {
      spec,
      trajectory: new Trajectory(resolved.spline, setup.window, spec.testTimeSeconds, options),
      provenance: resolved.provenance,
    };
  };

  const cars: Record<CarId, RaceCar> = { A: make(specA), B: make(specB) };

  const tA = specA.testTimeSeconds;
  const tB = specB.testTimeSeconds;
  const isTie = tA === tB;
  // On a tie the labels are arbitrary but must be stable, so A is called faster.
  const fasterCarId: CarId = tA <= tB ? 'A' : 'B';
  const slowerCarId: CarId = fasterCarId === 'A' ? 'B' : 'A';

  const fasterT = cars[fasterCarId].trajectory.T;
  const slowerT = cars[slowerCarId].trajectory.T;

  const stateAt = (t: number): RaceState => {
    const clamped = Math.max(t, 0);
    const stateA = cars.A.trajectory.stateAt(clamped);
    const stateB = cars.B.trajectory.stateAt(clamped);
    const delta = stateA.positionM - stateB.positionM;
    const gapMeters = Math.abs(delta);
    return {
      t: clamped,
      cars: { A: stateA, B: stateB },
      leaderId: delta === 0 ? null : delta > 0 ? 'A' : 'B',
      gapMeters,
      gapCarLengths: metresToCarLengths(gapMeters),
      finished: clamped >= slowerT,
    };
  };

  const snapshotAt = (key: 'A' | 'B', t: number, subjectCarId: CarId, label: string): Snapshot => {
    const state = stateAt(t);
    const subject = state.cars[subjectCarId];
    return {
      key,
      label,
      atTimeSeconds: t,
      leaderId: state.leaderId,
      gapMeters: state.gapMeters,
      gapCarLengths: state.gapCarLengths,
      subjectCarId,
      subjectSpeedMs: subject.speedMs,
      subjectSpeedExtrapolated: subject.extrapolated,
    };
  };

  return {
    setup,
    cars,
    fasterCarId,
    slowerCarId,
    isTie,
    durationSeconds: slowerT,
    timeAdvantageSeconds: Math.abs(tA - tB),
    extrapolationSeconds: Math.abs(tA - tB),
    extrapolationUnreliable:
      Math.abs(tA - tB) > EXTRAPOLATION_WARN_SECONDS ||
      Math.abs(tA - tB) > fasterT * EXTRAPOLATION_WARN_RATIO,
    // Snapshot A reports the SLOWER car's speed at the faster car's finish.
    snapshotA: snapshotAt('A', fasterT, slowerCarId, 'Faster car reaches the ending speed'),
    // Snapshot B reports the FASTER car's extrapolated speed at the slower
    // car's finish. On a tie both snapshots collapse onto the same instant.
    snapshotB: snapshotAt('B', slowerT, fasterCarId, 'Slower car reaches the ending speed'),
    carLengthM: CAR_LENGTH_M,
    stateAt,
  };
}
