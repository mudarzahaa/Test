/**
 * Race-view camera.
 *
 * ONE WORLD SCALE. `pixelsPerMeter` is applied to the gap, to the cars, to the
 * lane dashes and to the distance ruler alike. There is no separate "gap
 * exaggeration" factor anywhere in the app: if two cars look two car lengths
 * apart on screen, the physics says they are 9.4 m apart. Zooming changes how
 * many metres fit on screen, never the ratio between the drawn gap and the
 * drawn car.
 *
 * The camera centres on the midpoint of the two cars and zooms so that both,
 * plus their full 4.7 m bodies and a margin, fit the viewport.
 */
import { CAR_LENGTH_M } from '../constants';

export interface CameraOptions {
  /** Viewport width in points. */
  viewportWidth: number;
  /** Fraction of the viewport left empty at each edge. */
  edgeMarginFraction?: number;
  /**
   * Smallest world span the camera will ever frame, metres. Bounds the zoom-in
   * so two level cars at a 0 m gap do not zoom to infinity.
   */
  minSpanMeters?: number;
  /**
   * Absolute floor on world scale, points per metre. Bounds the zoom-out for a
   * pathological pairing (a 2 s car against a 30 s car opens a gap of several
   * hundred metres).
   */
  minPixelsPerMeter?: number;
}

export interface CameraFrame {
  /** World scale, points per metre. Applied to EVERYTHING drawn. */
  pixelsPerMeter: number;
  /** World position rendered at the horizontal centre of the viewport, metres. */
  centerMeters: number;
  /** Rendered length of a 4.7 m car at this scale, points. */
  carPixelLength: number;
  /** World span currently visible, metres. */
  visibleSpanMeters: number;
  /**
   * True when `minPixelsPerMeter` bound the scale, so the cars are drawn at the
   * floor scale and may be pushed past the viewport edge. Surfaced in the UI
   * rather than silently distorting the gap.
   */
  scaleFloored: boolean;
}

export const DEFAULT_CAMERA = {
  edgeMarginFraction: 0.12,
  minSpanMeters: 16,
  minPixelsPerMeter: 0.25,
} as const;

/**
 * Compute the frame for one instant.
 *
 * `positionA` and `positionB` are the two cars' world positions in metres.
 */
export function computeCameraFrame(
  positionA: number,
  positionB: number,
  options: CameraOptions,
): CameraFrame {
  const edgeMargin = options.edgeMarginFraction ?? DEFAULT_CAMERA.edgeMarginFraction;
  const minSpan = options.minSpanMeters ?? DEFAULT_CAMERA.minSpanMeters;
  const minScale = options.minPixelsPerMeter ?? DEFAULT_CAMERA.minPixelsPerMeter;
  const width = Math.max(options.viewportWidth, 1);

  const gap = Math.abs(positionA - positionB);
  // The cars are drawn centred on their positions, so framing the gap alone
  // would clip half a car at each end.
  const requiredSpan = Math.max(gap + CAR_LENGTH_M, minSpan);
  const usableWidth = width * (1 - 2 * edgeMargin);

  const idealScale = usableWidth / requiredSpan;
  const pixelsPerMeter = Math.max(idealScale, minScale);

  return {
    pixelsPerMeter,
    centerMeters: (positionA + positionB) / 2,
    carPixelLength: CAR_LENGTH_M * pixelsPerMeter,
    visibleSpanMeters: width / pixelsPerMeter,
    scaleFloored: idealScale < minScale,
  };
}

/**
 * Critically damped exponential smoothing of the camera between frames.
 *
 * Purely cosmetic: it damps the scale and centre so the view does not jitter,
 * and it reads NOTHING back into the physics. Car positions are always taken
 * from `Trajectory.positionAt(t)` at the true elapsed time, so a smoothed
 * camera can shift what is on screen but never what is calculated.
 *
 * `rateHz` is the smoothing rate; the step is frame-rate corrected with dt, so
 * the visual result is the same at 30, 60 or 120 fps.
 */
export function smoothTowards(current: number, target: number, dt: number, rateHz = 6): number {
  if (!Number.isFinite(current)) return target;
  const alpha = 1 - Math.exp(-rateHz * Math.max(dt, 0));
  return current + (target - current) * alpha;
}

/** World metres -> viewport x, in points, for a given frame. */
export function worldToScreenX(
  worldMeters: number,
  frame: CameraFrame,
  viewportWidth: number,
): number {
  return viewportWidth / 2 + (worldMeters - frame.centerMeters) * frame.pixelsPerMeter;
}

/**
 * Pick a lane-marking / ruler pitch that stays legible at the current zoom.
 * Steps through a 1-2-5 sequence so the labels are always round numbers.
 */
export function chooseGridPitchMeters(pixelsPerMeter: number, targetPixels = 90): number {
  const rawPitch = targetPixels / Math.max(pixelsPerMeter, 1e-6);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(rawPitch, 1e-6)));
  const normalized = rawPitch / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}
