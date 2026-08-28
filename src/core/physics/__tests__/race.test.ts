import { buildRace } from '../race';
import { CAR_LENGTH_M } from '../../constants';
import { kmhToMs, metresToCarLengths, mphToMs, windowToMs, STANDARD_WINDOWS } from '../../units';
import type { CarSpec } from '../../types';
import { makeSyntheticLibrary } from '../../../../tests/helpers/syntheticCurves';

const LIBRARY = makeSyntheticLibrary();
const KMH = windowToMs(STANDARD_WINDOWS['kmh-100-200']);

const car = (id: 'A' | 'B', name: string, seconds: number): CarSpec => ({
  id,
  name,
  color: id === 'A' ? '#e0533d' : '#3d8fe0',
  testTimeSeconds: seconds,
});

const race = (tA: number, tB: number) =>
  buildRace(LIBRARY, {
    window: KMH,
    mode: 'kmh-100-200',
    cars: [car('A', 'Car A', tA), car('B', 'Car B', tB)],
  });

describe('race setup invariants', () => {
  const r = race(8, 10);

  it('starts both cars level, at the same speed, at the same instant', () => {
    const start = r.stateAt(0);
    expect(start.cars.A.positionM).toBeCloseTo(0, 12);
    expect(start.cars.B.positionM).toBeCloseTo(0, 12);
    expect(start.cars.A.speedMs).toBeCloseTo(KMH.v0, 12);
    expect(start.cars.B.speedMs).toBeCloseTo(KMH.v0, 12);
    expect(start.gapMeters).toBeCloseTo(0, 12);
    expect(start.leaderId).toBeNull();
  });

  it('identifies the faster and slower car by entered time', () => {
    expect(r.fasterCarId).toBe('A');
    expect(r.slowerCarId).toBe('B');
    expect(race(12, 9).fasterCarId).toBe('B');
  });

  it('runs until the slower car finishes', () => {
    expect(r.durationSeconds).toBe(10);
    expect(r.stateAt(9.99).finished).toBe(false);
    expect(r.stateAt(10).finished).toBe(true);
  });

  it('reports the time advantage as |T1 - T2|', () => {
    expect(r.timeAdvantageSeconds).toBeCloseTo(2, 12);
    expect(race(10, 8).timeAdvantageSeconds).toBeCloseTo(2, 12);
    expect(race(7.3, 7.3).timeAdvantageSeconds).toBe(0);
  });

  it('uses the fixed 4.7 m car length', () => {
    expect(r.carLengthM).toBe(CAR_LENGTH_M);
  });

  it('keeps the faster car ahead throughout', () => {
    for (let t = 0.1; t <= 10; t += 0.1) {
      expect(r.stateAt(t).leaderId).toBe('A');
    }
  });

  it('clamps negative times to the start line', () => {
    expect(r.stateAt(-5).t).toBe(0);
    expect(r.stateAt(-5).gapMeters).toBeCloseTo(0, 12);
  });
});

describe('Snapshot A - faster car reaches the ending speed', () => {
  const r = race(8, 10);
  const snap = r.snapshotA;

  it('is taken at the faster car\'s entered time', () => {
    expect(snap.atTimeSeconds).toBe(8);
    expect(snap.key).toBe('A');
  });

  it('reports the leading car', () => {
    expect(snap.leaderId).toBe('A');
  });

  it('reports the gap in metres and in 4.7 m car lengths consistently', () => {
    const state = r.stateAt(8);
    expect(snap.gapMeters).toBeCloseTo(state.gapMeters, 12);
    expect(snap.gapCarLengths).toBeCloseTo(metresToCarLengths(snap.gapMeters), 12);
    expect(snap.gapMeters).toBeGreaterThan(0);
  });

  it('reports the SLOWER car\'s speed at that instant', () => {
    expect(snap.subjectCarId).toBe('B');
    expect(snap.subjectSpeedMs).toBeCloseTo(r.cars.B.trajectory.speedAt(8), 12);
    // The slower car has not finished, so it is below the ending speed.
    expect(snap.subjectSpeedMs).toBeLessThan(KMH.v1);
    expect(snap.subjectSpeedMs).toBeGreaterThan(KMH.v0);
  });

  it('is not extrapolated - the slower car is still inside its own interval', () => {
    expect(snap.subjectSpeedExtrapolated).toBe(false);
  });

  it('has the faster car exactly at the ending speed', () => {
    expect(r.stateAt(snap.atTimeSeconds).cars.A.speedMs).toBeCloseTo(KMH.v1, 9);
  });
});

describe('Snapshot B - slower car reaches the ending speed', () => {
  const r = race(8, 10);
  const snap = r.snapshotB;

  it('is taken at the slower car\'s entered time', () => {
    expect(snap.atTimeSeconds).toBe(10);
    expect(snap.key).toBe('B');
  });

  it('reports the leading car and the final gap', () => {
    expect(snap.leaderId).toBe('A');
    expect(snap.gapCarLengths).toBeCloseTo(metresToCarLengths(snap.gapMeters), 12);
    // The gap has grown since snapshot A.
    expect(snap.gapMeters).toBeGreaterThan(r.snapshotA.gapMeters);
  });

  it('reports the FASTER car\'s extrapolated speed at that instant', () => {
    expect(snap.subjectCarId).toBe('A');
    expect(snap.subjectSpeedExtrapolated).toBe(true);
    // Past the window end, continued at the fitted terminal acceleration.
    expect(snap.subjectSpeedMs).toBeGreaterThan(KMH.v1);
    const expected = KMH.v1 + r.cars.A.trajectory.terminalAcceleration * 2;
    expect(snap.subjectSpeedMs).toBeCloseTo(expected, 9);
  });

  it('has the slower car exactly at the ending speed', () => {
    expect(r.stateAt(snap.atTimeSeconds).cars.B.speedMs).toBeCloseTo(KMH.v1, 9);
  });
});

describe('equal times produce an exact tie', () => {
  const r = race(9.4, 9.4);

  it('flags the tie', () => {
    expect(r.isTie).toBe(true);
    expect(r.timeAdvantageSeconds).toBe(0);
  });

  it('keeps the two cars level for the whole race', () => {
    for (let t = 0; t <= 9.4; t += 0.05) {
      const state = r.stateAt(t);
      expect(state.gapMeters).toBeCloseTo(0, 10);
      expect(state.leaderId).toBeNull();
    }
  });

  it('reports no leader and a zero gap in both snapshots', () => {
    for (const snap of [r.snapshotA, r.snapshotB]) {
      expect(snap.leaderId).toBeNull();
      expect(snap.gapMeters).toBeCloseTo(0, 10);
      expect(snap.gapCarLengths).toBeCloseTo(0, 10);
    }
  });

  it('collapses both snapshots onto the same instant', () => {
    expect(r.snapshotA.atTimeSeconds).toBe(9.4);
    expect(r.snapshotB.atTimeSeconds).toBe(9.4);
    expect(r.durationSeconds).toBe(9.4);
  });

  it('reports neither snapshot subject as extrapolated', () => {
    expect(r.snapshotA.subjectSpeedExtrapolated).toBe(false);
    expect(r.snapshotB.subjectSpeedExtrapolated).toBe(false);
  });
});

describe('bracket limits', () => {
  it('handles the 2.0 second lower limit', () => {
    const r = race(2, 2.5);
    expect(r.durationSeconds).toBe(2.5);
    expect(r.snapshotA.atTimeSeconds).toBe(2);
    expect(r.snapshotA.gapMeters).toBeGreaterThan(0);
    expect(Number.isFinite(r.snapshotB.gapMeters)).toBe(true);
    expect(r.cars.A.trajectory.speedAt(2)).toBeCloseTo(KMH.v1, 9);
  });

  it('handles the 30.0 second upper limit', () => {
    const r = race(29.5, 30);
    expect(r.durationSeconds).toBe(30);
    expect(r.snapshotB.atTimeSeconds).toBe(30);
    expect(r.cars.B.trajectory.speedAt(30)).toBeCloseTo(KMH.v1, 9);
    expect(r.snapshotB.gapMeters).toBeGreaterThan(0);
  });

  it('handles the widest legal spread, 2.0 against 30.0', () => {
    const r = race(2, 30);
    expect(r.timeAdvantageSeconds).toBe(28);
    expect(r.snapshotB.subjectSpeedExtrapolated).toBe(true);
    // 28 s of extrapolation stays finite and ordered.
    expect(Number.isFinite(r.snapshotB.gapMeters)).toBe(true);
    expect(r.snapshotB.gapMeters).toBeGreaterThan(r.snapshotA.gapMeters);
    expect(r.snapshotB.leaderId).toBe('A');
  });
});

describe('custom speed windows', () => {
  it('runs a custom km/h window and lands on its end speed', () => {
    const window = { v0: kmhToMs(80), v1: kmhToMs(160) };
    const r = buildRace(LIBRARY, {
      window,
      cars: [car('A', 'Custom A', 6), car('B', 'Custom B', 7.5)],
    });
    expect(r.cars.A.trajectory.speedAt(6)).toBeCloseTo(window.v1, 9);
    expect(r.cars.B.trajectory.speedAt(7.5)).toBeCloseTo(window.v1, 9);
    expect(r.stateAt(0).cars.A.speedMs).toBeCloseTo(window.v0, 12);
    expect(r.snapshotA.gapMeters).toBeGreaterThan(0);
  });

  it('runs a custom mph window', () => {
    const window = { v0: mphToMs(50), v1: mphToMs(110) };
    const r = buildRace(LIBRARY, {
      window,
      cars: [car('A', 'A', 9), car('B', 'B', 9)],
    });
    expect(r.isTie).toBe(true);
    expect(r.cars.A.trajectory.speedAt(9)).toBeCloseTo(window.v1, 9);
  });

  it('selects a source dataset deterministically and records it', () => {
    const window = { v0: kmhToMs(120), v1: kmhToMs(190) };
    const first = buildRace(LIBRARY, { window, cars: [car('A', 'A', 8), car('B', 'B', 9)] });
    const second = buildRace(LIBRARY, { window, cars: [car('A', 'A', 8), car('B', 'B', 9)] });
    expect(first.cars.A.provenance.sourceMode).toBe(second.cars.A.provenance.sourceMode);
    expect(first.snapshotB.gapMeters).toBeCloseTo(second.snapshotB.gapMeters, 12);
  });

  it('flags a window outside the reference speed range', () => {
    const window = { v0: kmhToMs(10), v1: kmhToMs(45) };
    const r = buildRace(LIBRARY, { window, cars: [car('A', 'A', 5), car('B', 'B', 6)] });
    expect(r.cars.A.provenance.windowExtrapolated).toBe(true);
    // The physics still lands exactly on the requested window.
    expect(r.cars.A.trajectory.speedAt(5)).toBeCloseTo(window.v1, 9);
  });

  it('handles a very narrow custom window', () => {
    const window = { v0: kmhToMs(100), v1: kmhToMs(105) };
    const r = buildRace(LIBRARY, { window, cars: [car('A', 'A', 2), car('B', 'B', 3)] });
    expect(Number.isFinite(r.snapshotB.gapMeters)).toBe(true);
    expect(r.cars.A.trajectory.speedAt(2)).toBeCloseTo(window.v1, 9);
  });
});

describe('the animation and the results read the same trajectories', () => {
  const r = race(7.5, 9);

  it('agrees between stateAt and the snapshots', () => {
    const atA = r.stateAt(r.snapshotA.atTimeSeconds);
    expect(atA.gapMeters).toBeCloseTo(r.snapshotA.gapMeters, 12);
    expect(atA.leaderId).toBe(r.snapshotA.leaderId);

    const atB = r.stateAt(r.snapshotB.atTimeSeconds);
    expect(atB.gapMeters).toBeCloseTo(r.snapshotB.gapMeters, 12);
    expect(atB.leaderId).toBe(r.snapshotB.leaderId);
  });

  it('keeps the gap and the car-length figure in exact proportion', () => {
    for (let t = 0; t <= 9; t += 0.25) {
      const state = r.stateAt(t);
      expect(state.gapCarLengths * CAR_LENGTH_M).toBeCloseTo(state.gapMeters, 10);
    }
  });

  it('grows the gap monotonically when one car is strictly quicker', () => {
    let prev = -1;
    for (let t = 0; t <= 9; t += 0.05) {
      const gap = r.stateAt(t).gapMeters;
      expect(gap).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = gap;
    }
  });
});
