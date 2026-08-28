/**
 * Deterministic end-to-end comparisons.
 *
 * These run against the REAL shipped datasets, not a synthetic fixture, and
 * pin exact expected snapshot values. If a dataset rebuild, a curve-pipeline
 * change or a physics change moves a result, these fail and the diff has to be
 * explained.
 *
 * The expected numbers below were produced by this engine and are regression
 * anchors, not independent measurements - the shipped data is provisional, so
 * they describe what the model says, not what a real pair of cars would do.
 */
import { DATASET_LIBRARY } from '../src/core/curves/data';
import { buildRace } from '../src/core/physics/race';
import { validateRaceInput } from '../src/core/validation/inputs';
import { validateDataset } from '../src/core/curves/schema';
import {
  formatCarLengths,
  formatDistance,
  formatSpeed,
  formatTime,
  roundTo,
} from '../src/core/format';
import { STANDARD_WINDOWS, windowToMs } from '../src/core/units';
import { CAR_LENGTH_M } from '../src/core/constants';
import type { CarSpec } from '../src/core/types';

const car = (id: 'A' | 'B', name: string, seconds: number): CarSpec => ({
  id,
  name,
  color: id === 'A' ? '#ff4d3d' : '#3da9ff',
  testTimeSeconds: seconds,
});

describe('shipped datasets', () => {
  it('pass structural validation', () => {
    expect(validateDataset(DATASET_LIBRARY['kmh-100-200'])).toEqual([]);
    expect(validateDataset(DATASET_LIBRARY['mph-60-130'])).toEqual([]);
  });

  it('cover every half-second bracket from 2.0 to 30.0', () => {
    for (const dataset of Object.values(DATASET_LIBRARY)) {
      expect(dataset.curves).toHaveLength(57);
      expect(dataset.curves[0].metadata.bracketSeconds).toBe(2);
      expect(dataset.curves[56].metadata.bracketSeconds).toBe(30);
    }
  });

  it('never claim measured status without source runs', () => {
    for (const dataset of Object.values(DATASET_LIBRARY)) {
      for (const curve of dataset.curves) {
        if (curve.metadata.status === 'measured') {
          expect(curve.metadata.sourceRunCount).toBeGreaterThan(0);
        }
        if (curve.metadata.sourceRunCount === 0) {
          expect(curve.metadata.status).not.toBe('measured');
        }
      }
    }
  });
});

describe('E2E: 100-200 km/h, 8.40 s against 9.75 s', () => {
  const input = validateRaceInput({
    mode: 'kmh-100-200',
    cars: [
      { id: 'A', name: 'Alpha', color: '#ff4d3d', timeText: '8.40' },
      { id: 'B', name: 'Bravo', color: '#3da9ff', timeText: '9.75' },
    ],
    customStartText: '',
    customEndText: '',
    customUnit: 'kmh',
  });

  if (!input.ok) throw new Error('fixture must validate');
  const race = buildRace(DATASET_LIBRARY, {
    window: windowToMs(input.value.window),
    mode: 'kmh-100-200',
    cars: input.value.cars,
  });

  it('identifies the faster car and the time advantage', () => {
    expect(race.fasterCarId).toBe('A');
    expect(race.slowerCarId).toBe('B');
    expect(race.isTie).toBe(false);
    expect(roundTo(race.timeAdvantageSeconds, 2)).toBe(1.35);
    expect(formatTime(race.timeAdvantageSeconds)).toBe('1.35 s');
  });

  it('runs until the slower car finishes', () => {
    expect(race.durationSeconds).toBe(9.75);
  });

  it('produces the expected Snapshot A', () => {
    const snap = race.snapshotA;
    expect(snap.atTimeSeconds).toBe(8.4);
    expect(snap.leaderId).toBe('A');
    expect(snap.subjectCarId).toBe('B');
    expect(snap.subjectSpeedExtrapolated).toBe(false);

    expect(roundTo(snap.gapMeters, 1)).toBe(12.9);
    expect(roundTo(snap.gapCarLengths, 2)).toBe(2.75);
    expect(formatDistance(snap.gapMeters)).toBe('12.9 m');
    expect(formatCarLengths(snap.gapCarLengths)).toBe('2.75');
    expect(formatSpeed(snap.subjectSpeedMs, 'kmh')).toBe('191.1 km/h');
  });

  it('produces the expected Snapshot B', () => {
    const snap = race.snapshotB;
    expect(snap.atTimeSeconds).toBe(9.75);
    expect(snap.leaderId).toBe('A');
    expect(snap.subjectCarId).toBe('A');
    expect(snap.subjectSpeedExtrapolated).toBe(true);

    expect(roundTo(snap.gapMeters, 1)).toBe(16.6);
    expect(roundTo(snap.gapCarLengths, 2)).toBe(3.53);
    expect(formatDistance(snap.gapMeters)).toBe('16.6 m');
    // v1 + terminal acceleration * 1.35 s of extrapolation.
    expect(formatSpeed(snap.subjectSpeedMs, 'kmh')).toBe('210.7 km/h');
    expect(snap.subjectSpeedMs).toBeCloseTo(
      race.setup.window.v1 + race.cars.A.trajectory.terminalAcceleration * 1.35,
      9,
    );
  });

  it('keeps the car-length figure exactly proportional to the metre gap', () => {
    for (const snap of [race.snapshotA, race.snapshotB]) {
      expect(snap.gapCarLengths * CAR_LENGTH_M).toBeCloseTo(snap.gapMeters, 10);
    }
  });

  it('is bit-for-bit reproducible', () => {
    const again = buildRace(DATASET_LIBRARY, {
      window: windowToMs(STANDARD_WINDOWS['kmh-100-200']),
      mode: 'kmh-100-200',
      cars: [car('A', 'Alpha', 8.4), car('B', 'Bravo', 9.75)],
    });
    expect(again.snapshotA.gapMeters).toBe(race.snapshotA.gapMeters);
    expect(again.snapshotB.gapMeters).toBe(race.snapshotB.gapMeters);
    expect(again.snapshotB.subjectSpeedMs).toBe(race.snapshotB.subjectSpeedMs);
  });
});

describe('E2E: 60-130 mph, 11.20 s against 11.20 s (tie)', () => {
  const race = buildRace(DATASET_LIBRARY, {
    window: windowToMs(STANDARD_WINDOWS['mph-60-130']),
    mode: 'mph-60-130',
    cars: [car('A', 'Twin A', 11.2), car('B', 'Twin B', 11.2)],
  });

  it('reports an exact tie with no leader', () => {
    expect(race.isTie).toBe(true);
    expect(race.timeAdvantageSeconds).toBe(0);
    expect(race.snapshotA.leaderId).toBeNull();
    expect(race.snapshotB.leaderId).toBeNull();
    expect(formatDistance(race.snapshotA.gapMeters)).toBe('0.0 m');
    expect(formatCarLengths(race.snapshotB.gapCarLengths)).toBe('0.00');
  });

  it('has both cars at exactly 130 mph at the finish', () => {
    const state = race.stateAt(11.2);
    expect(formatSpeed(state.cars.A.speedMs, 'mph')).toBe('130.0 mph');
    expect(formatSpeed(state.cars.B.speedMs, 'mph')).toBe('130.0 mph');
  });
});

describe('E2E: custom 80-160 km/h window, 6.00 s against 6.50 s', () => {
  const input = validateRaceInput({
    mode: 'custom',
    cars: [
      { id: 'A', name: 'Custom A', color: '#ff4d3d', timeText: '6.00' },
      { id: 'B', name: 'Custom B', color: '#3da9ff', timeText: '6.50' },
    ],
    customStartText: '80',
    customEndText: '160',
    customUnit: 'kmh',
  });
  if (!input.ok) throw new Error('fixture must validate');

  const race = buildRace(DATASET_LIBRARY, {
    window: windowToMs(input.value.window),
    cars: input.value.cars,
  });

  it('selects a source dataset deterministically by speed-window coverage', () => {
    // 80-160 km/h is 22.2-44.4 m/s. The mph window (26.8-58.1 m/s) covers more
    // of it than the km/h window (27.8-55.6 m/s) does, because it starts lower,
    // so the documented coverage-first rule picks the mph dataset.
    expect(race.cars.A.provenance.sourceMode).toBe('mph-60-130');
    expect(race.cars.B.provenance.sourceMode).toBe('mph-60-130');
    expect(race.cars.A.provenance.windowExtrapolated).toBe(false);
  });

  it('lands both cars exactly on the custom end speed', () => {
    expect(formatSpeed(race.cars.A.trajectory.speedAt(6), 'kmh')).toBe('160.0 km/h');
    expect(formatSpeed(race.cars.B.trajectory.speedAt(6.5), 'kmh')).toBe('160.0 km/h');
  });

  it('produces the expected snapshots', () => {
    expect(roundTo(race.snapshotA.gapMeters, 1)).toBe(4.2);
    expect(roundTo(race.snapshotA.gapCarLengths, 2)).toBe(0.89);
    expect(formatSpeed(race.snapshotA.subjectSpeedMs, 'kmh')).toBe('156.0 km/h');

    expect(roundTo(race.snapshotB.gapMeters, 1)).toBe(4.8);
    expect(roundTo(race.snapshotB.gapCarLengths, 2)).toBe(1.01);
    expect(race.snapshotB.subjectSpeedExtrapolated).toBe(true);
    expect(formatSpeed(race.snapshotB.subjectSpeedMs, 'kmh')).toBe('164.5 km/h');
  });
});

describe('E2E: the bracket limits stay finite and ordered', () => {
  it('handles 2.00 s against 30.00 s', () => {
    const race = buildRace(DATASET_LIBRARY, {
      window: windowToMs(STANDARD_WINDOWS['kmh-100-200']),
      mode: 'kmh-100-200',
      cars: [car('A', 'Rocket', 2), car('B', 'Barge', 30)],
    });
    expect(race.timeAdvantageSeconds).toBe(28);
    expect(Number.isFinite(race.snapshotB.gapMeters)).toBe(true);
    expect(race.snapshotB.gapMeters).toBeGreaterThan(race.snapshotA.gapMeters);
    expect(race.snapshotB.subjectSpeedExtrapolated).toBe(true);
    // 28 s of extrapolation from a fitted terminal acceleration.
    expect(race.snapshotB.subjectSpeedMs).toBeGreaterThan(race.setup.window.v1);
  });

  it('flags a long extrapolation as unreliable', () => {
    const race = buildRace(DATASET_LIBRARY, {
      window: windowToMs(STANDARD_WINDOWS['kmh-100-200']),
      mode: 'kmh-100-200',
      cars: [car('A', 'Rocket', 2), car('B', 'Barge', 30)],
    });
    // 28 s of constant-acceleration continuation is not defensible physics; the
    // engine reports the number but marks it, rather than presenting it plainly.
    expect(race.extrapolationSeconds).toBe(28);
    expect(race.extrapolationUnreliable).toBe(true);
  });

  it('does not flag a short, ordinary extrapolation', () => {
    const race = buildRace(DATASET_LIBRARY, {
      window: windowToMs(STANDARD_WINDOWS['kmh-100-200']),
      mode: 'kmh-100-200',
      cars: [car('A', 'Alpha', 8.4), car('B', 'Bravo', 9.75)],
    });
    expect(race.extrapolationUnreliable).toBe(false);
  });
});
