/**
 * Digitization / import utility.
 *
 * Dragy has no normal CSV export, so a run reaches the pipeline through one of
 * three documented routes. This module turns each route's output into a
 * `RawRun` ready for validation. It does no smoothing and no repair - the
 * curator's numbers go in unchanged so that a reviewer can always trace a
 * stored sample back to a pixel on a graph or a frame in a video.
 *
 * ROUTE 1 - GRAPH TRACE (`fromGraphTrace`)
 *   A publicly shared Dragy speed-vs-time graph is traced in any plot digitizer
 *   (WebPlotDigitizer, Engauge, ...). The curator exports pixel coordinates plus
 *   two axis calibration points per axis. This function performs the affine
 *   pixel -> (time, speed) mapping, which is the step most often got wrong by
 *   hand.
 *
 * ROUTE 2 - TIMESLIP POINTS (`fromTimeslipPoints`)
 *   A Dragy result card lists split times (0-100, 100-200, 60-130, ...). Those
 *   are (speed, cumulative time) pairs and go in directly. Coarse, but exact at
 *   the points given.
 *
 * ROUTE 3 - SPEED-OVERLAY VIDEO (`fromVideoFrames`)
 *   A recording with a speed overlay is read frame by frame. The curator
 *   supplies the frame rate and (frameIndex, speed) readings; times are derived
 *   as frameIndex / fps relative to the first frame.
 *
 * Whichever route is used, the caller must supply a `SourceReference` - there is
 * no parameter default that would let an unattributed run into the dataset.
 */
import type { RawRun, RawSample } from '../../src/core/curves/rawRun';
import type { ExtractionMethod, SourceReference } from '../../src/core/curves/schema';
import type { SpeedUnit, StandardMode } from '../../src/core/types';

/** Fields every route needs, whatever the digitization method. */
export interface RunIdentity {
  id: string;
  mode: StandardMode;
  unit: SpeedUnit;
  source: SourceReference;
  curatedBy: string;
  /** ISO date. Defaults to today when omitted. */
  curatedDate?: string;
  vehicle?: RawRun['vehicle'];
  notes?: string;
}

/** A point in a digitizer's pixel space. */
export interface PixelPoint {
  x: number;
  y: number;
}

/**
 * Two known points on an axis: their pixel coordinate and their real value.
 * Taken from the graph's own tick labels.
 */
export interface AxisCalibration {
  /** Pixel coordinate of the first reference tick. */
  pixelA: number;
  /** Real value at that tick. */
  valueA: number;
  /** Pixel coordinate of the second reference tick. */
  pixelB: number;
  /** Real value at that tick. */
  valueB: number;
}

/** Build the affine pixel -> value map for one axis. */
export function axisMapper(cal: AxisCalibration): (pixel: number) => number {
  const dPixel = cal.pixelB - cal.pixelA;
  if (dPixel === 0) {
    throw new Error('axisMapper: calibration points must have distinct pixel coordinates');
  }
  const scale = (cal.valueB - cal.valueA) / dPixel;
  return (pixel: number) => cal.valueA + (pixel - cal.pixelA) * scale;
}

function identityToRun(
  identity: RunIdentity,
  extractionMethod: ExtractionMethod,
  samples: RawSample[],
): RawRun {
  if (!identity.source?.id) {
    throw new Error(`digitize: run ${identity.id} has no source reference`);
  }
  if (!identity.curatedBy) {
    throw new Error(`digitize: run ${identity.id} has no curatedBy`);
  }
  return {
    id: identity.id,
    mode: identity.mode,
    unit: identity.unit,
    source: identity.source,
    extractionMethod,
    curatedBy: identity.curatedBy,
    curatedDate: identity.curatedDate ?? new Date().toISOString().slice(0, 10),
    vehicle: identity.vehicle,
    samples,
    notes: identity.notes,
  };
}

/**
 * ROUTE 1: traced graph pixels -> a RawRun.
 *
 * Note that the y axis is normally calibrated with the pixel origin at the TOP,
 * so `yAxis.pixelA` will usually be the LARGER pixel value (the low-speed tick).
 * The affine map handles either orientation.
 */
export function fromGraphTrace(
  identity: RunIdentity,
  points: readonly PixelPoint[],
  xAxis: AxisCalibration,
  yAxis: AxisCalibration,
): RawRun {
  if (points.length < 2) throw new Error('fromGraphTrace: need at least 2 traced points');
  const toTime = axisMapper(xAxis);
  const toSpeed = axisMapper(yAxis);
  const samples = points
    .map((pt) => ({ t: toTime(pt.x), speed: toSpeed(pt.y) }))
    .sort((a, b) => a.t - b.t);
  return identityToRun(identity, 'dragy-graph-digitized', samples);
}

/**
 * ROUTE 2: timeslip split points -> a RawRun.
 * `points` are (speed in `identity.unit`, cumulative time in seconds).
 */
export function fromTimeslipPoints(
  identity: RunIdentity,
  points: readonly { speed: number; cumulativeSeconds: number }[],
): RawRun {
  if (points.length < 2) throw new Error('fromTimeslipPoints: need at least 2 points');
  const samples = points
    .map((pt) => ({ t: pt.cumulativeSeconds, speed: pt.speed }))
    .sort((a, b) => a.t - b.t);
  return identityToRun(identity, 'dragy-timeslip-points', samples);
}

/**
 * ROUTE 3: speed-overlay video frame readings -> a RawRun.
 * Times are relative to the first supplied frame.
 */
export function fromVideoFrames(
  identity: RunIdentity,
  fps: number,
  frames: readonly { frameIndex: number; speed: number }[],
): RawRun {
  if (!(fps > 0)) throw new Error('fromVideoFrames: fps must be positive');
  if (frames.length < 2) throw new Error('fromVideoFrames: need at least 2 frames');
  const sorted = [...frames].sort((a, b) => a.frameIndex - b.frameIndex);
  const firstFrame = sorted[0].frameIndex;
  const samples = sorted.map((f) => ({
    t: (f.frameIndex - firstFrame) / fps,
    speed: f.speed,
  }));
  return identityToRun(identity, 'speed-overlay-video-frames', samples);
}

/**
 * Import a delimited text export from a plot digitizer.
 *
 * Accepts comma, semicolon or tab separated `x,y` rows, ignoring blank lines and
 * `#` comments. The values are still PIXELS at this stage - pass the result to
 * `fromGraphTrace` with the axis calibration.
 */
export function parseDigitizerExport(text: string): PixelPoint[] {
  const out: PixelPoint[] = [];
  const lines = text.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    const parts = line.split(/[,;\t]/).map((s) => s.trim());
    if (parts.length < 2) continue;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    // Skip a header row rather than failing the whole import.
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({ x, y });
  }
  return out;
}
