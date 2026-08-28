import {
  chooseGridPitchMeters,
  computeCameraFrame,
  smoothTowards,
  worldToScreenX,
} from '../camera';
import { CAR_LENGTH_M } from '../../constants';

const VIEWPORT = 800;
const options = { viewportWidth: VIEWPORT };

describe('camera framing', () => {
  it('centres on the midpoint of the two cars', () => {
    expect(computeCameraFrame(100, 140, options).centerMeters).toBeCloseTo(120, 12);
    expect(computeCameraFrame(0, 0, options).centerMeters).toBe(0);
  });

  it('zooms out as the gap grows', () => {
    const near = computeCameraFrame(0, 20, options);
    const far = computeCameraFrame(0, 200, options);
    expect(far.pixelsPerMeter).toBeLessThan(near.pixelsPerMeter);
    expect(far.visibleSpanMeters).toBeGreaterThan(near.visibleSpanMeters);
  });

  it('frames the gap plus a whole car so neither is clipped', () => {
    const gap = 60;
    const frame = computeCameraFrame(0, gap, { viewportWidth: VIEWPORT, edgeMarginFraction: 0.1 });
    // Both car centres, plus half a car at each end, must fit the usable width.
    const drawnSpan = (gap + CAR_LENGTH_M) * frame.pixelsPerMeter;
    expect(drawnSpan).toBeLessThanOrEqual(VIEWPORT * 0.8 + 1e-9);
  });

  it('bounds the zoom-in when the cars are level', () => {
    const frame = computeCameraFrame(50, 50, options);
    expect(Number.isFinite(frame.pixelsPerMeter)).toBe(true);
    expect(frame.visibleSpanMeters).toBeGreaterThanOrEqual(16);
  });

  it('bounds the zoom-out and reports when the floor bit', () => {
    const normal = computeCameraFrame(0, 100, options);
    expect(normal.scaleFloored).toBe(false);
    // A pathological 5 km gap hits the scale floor.
    const extreme = computeCameraFrame(0, 5000, options);
    expect(extreme.scaleFloored).toBe(true);
    expect(extreme.pixelsPerMeter).toBeCloseTo(0.25, 12);
  });

  describe('one world scale for everything', () => {
    it('derives the car length from the same scale as the gap', () => {
      for (const gap of [0, 5, 25, 120, 400]) {
        const frame = computeCameraFrame(0, gap, options);
        expect(frame.carPixelLength).toBeCloseTo(CAR_LENGTH_M * frame.pixelsPerMeter, 12);
      }
    });

    it('keeps the drawn gap in exact proportion to the drawn car', () => {
      // This is the anti-exaggeration invariant: the on-screen ratio of gap to
      // car length must always equal the physical ratio, at every zoom level.
      for (const gap of [3, 9.4, 47, 235]) {
        const frame = computeCameraFrame(0, gap, options);
        const drawnGap = gap * frame.pixelsPerMeter;
        expect(drawnGap / frame.carPixelLength).toBeCloseTo(gap / CAR_LENGTH_M, 9);
      }
    });

    it('maps world positions to screen with the same scale', () => {
      const frame = computeCameraFrame(0, 40, options);
      const xA = worldToScreenX(0, frame, VIEWPORT);
      const xB = worldToScreenX(40, frame, VIEWPORT);
      expect(xB - xA).toBeCloseTo(40 * frame.pixelsPerMeter, 9);
      // The midpoint sits dead centre.
      expect(worldToScreenX(20, frame, VIEWPORT)).toBeCloseTo(VIEWPORT / 2, 9);
    });
  });

  it('handles a degenerate viewport width', () => {
    const frame = computeCameraFrame(0, 10, { viewportWidth: 0 });
    expect(Number.isFinite(frame.pixelsPerMeter)).toBe(true);
    expect(frame.pixelsPerMeter).toBeGreaterThan(0);
  });
});

describe('camera smoothing is cosmetic only', () => {
  it('moves towards the target and converges', () => {
    let value = 0;
    for (let i = 0; i < 200; i += 1) value = smoothTowards(value, 10, 1 / 60);
    expect(value).toBeCloseTo(10, 6);
  });

  it('gives the same visual result at any frame rate', () => {
    const run = (dt: number): number => {
      let value = 0;
      for (let t = 0; t < 1 - 1e-12; t += dt) value = smoothTowards(value, 10, dt);
      return value;
    };
    // One second of smoothing lands in the same place at 30, 60 and 120 fps.
    expect(run(1 / 30)).toBeCloseTo(run(1 / 120), 3);
    expect(run(1 / 60)).toBeCloseTo(run(1 / 120), 3);
  });

  it('snaps to the target from a non-finite start', () => {
    expect(smoothTowards(Number.NaN, 7, 1 / 60)).toBe(7);
  });

  it('does not move on a zero or negative time step', () => {
    expect(smoothTowards(3, 10, 0)).toBeCloseTo(3, 12);
    expect(smoothTowards(3, 10, -1)).toBeCloseTo(3, 12);
  });
});

describe('grid pitch selection', () => {
  it('chooses round 1-2-5 pitches', () => {
    for (const scale of [0.3, 1, 4, 17, 60]) {
      const pitch = chooseGridPitchMeters(scale);
      const mantissa = pitch / 10 ** Math.floor(Math.log10(pitch));
      expect([1, 2, 5, 10]).toContain(Math.round(mantissa));
    }
  });

  it('keeps markings roughly the target spacing apart', () => {
    for (const scale of [0.5, 2, 8, 30]) {
      const pixels = chooseGridPitchMeters(scale, 90) * scale;
      expect(pixels).toBeGreaterThan(30);
      expect(pixels).toBeLessThan(200);
    }
  });

  it('widens the pitch as the view zooms out', () => {
    expect(chooseGridPitchMeters(0.5)).toBeGreaterThan(chooseGridPitchMeters(20));
  });
});
