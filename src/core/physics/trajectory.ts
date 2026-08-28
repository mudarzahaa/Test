/**
 * Single-car trajectory.
 *
 * Velocity inside the entered interval:
 *     v(t) = v0 + (v1 - v0) * p(t / T)
 * Position:
 *     x(t) = integral from 0 to t of v(tau) dtau
 *
 * The position integral is EXACT, not stepped. p is a piecewise-cubic PCHIP
 * spline, so its antiderivative is available in closed form:
 *
 *     x(t) = v0 * t + (v1 - v0) * T * P(t / T),   P(u) = integral of p over [0, u]
 *
 * Consequences that matter for this app:
 *   - position is a pure function of absolute elapsed time, so a dropped frame,
 *     a slow frame, or a pause cannot change the answer;
 *   - there is no step size to tune and no accumulated integration drift;
 *   - `positionAt` is O(log n), cheap enough to call every frame.
 *
 * Past the entered interval the car is extrapolated at a fitted terminal
 * acceleration - see `extrapolation.ts`. Everything past t = T is flagged.
 */
import { MonotoneCubicSpline } from '../numeric/pchip';
import type { SpeedWindowMs } from '../types';
import { fitTerminalAcceleration, type TerminalFit } from './extrapolation';

export interface TrajectoryOptions {
  /** Normalized time at which the terminal-acceleration fit window starts. */
  terminalFitStartU?: number;
  /** Number of samples used in the terminal fit. */
  terminalFitSamples?: number;
}

/** Instantaneous state of one car. */
export interface CarState {
  /** Elapsed race time, seconds. */
  t: number;
  /** Speed, m/s. */
  speedMs: number;
  /** Longitudinal position from the common start line, metres. */
  positionM: number;
  /** Acceleration, m/s^2. */
  accelerationMs2: number;
  /** True once the car is past its entered interval and being extrapolated. */
  extrapolated: boolean;
}

export class Trajectory {
  /** Entered acceleration time for the window, seconds. */
  readonly T: number;
  readonly v0: number;
  readonly v1: number;
  /** Normalized speed-progress curve p(u). */
  readonly curve: MonotoneCubicSpline;
  /** Fitted terminal acceleration and the fit diagnostics behind it. */
  readonly terminal: TerminalFit;
  /** Distance covered during the entered interval, metres. */
  readonly positionAtEnd: number;

  constructor(curve: MonotoneCubicSpline, window: SpeedWindowMs, T: number, options: TrajectoryOptions = {}) {
    if (!(T > 0) || !Number.isFinite(T)) {
      throw new Error(`Trajectory: test time must be a positive number, got ${T}`);
    }
    if (!Number.isFinite(window.v0) || !Number.isFinite(window.v1)) {
      throw new Error('Trajectory: speed window must be finite');
    }
    if (!(window.v1 > window.v0)) {
      throw new Error('Trajectory: end speed must exceed start speed');
    }
    this.curve = curve;
    this.v0 = window.v0;
    this.v1 = window.v1;
    this.T = T;
    this.terminal = fitTerminalAcceleration(curve, window, T, options);
    // x(T) = v0*T + (v1 - v0)*T*P(1), with P(1) the exact spline integral.
    this.positionAtEnd = this.v0 * T + (this.v1 - this.v0) * T * this.curve.integralTo(1);
  }

  /** Terminal acceleration used beyond the entered interval, m/s^2. */
  get terminalAcceleration(): number {
    return this.terminal.accelerationMs2;
  }

  /** True once `t` is past the entered interval. */
  isExtrapolated(t: number): boolean {
    return t > this.T;
  }

  /** Speed at absolute elapsed time `t`, m/s. */
  speedAt(t: number): number {
    if (t <= 0) return this.v0;
    if (t <= this.T) {
      return this.v0 + (this.v1 - this.v0) * this.curve.at(t / this.T);
    }
    return this.v1 + this.terminal.accelerationMs2 * (t - this.T);
  }

  /** Position at absolute elapsed time `t`, metres from the start line. */
  positionAt(t: number): number {
    if (t <= 0) return this.v0 * t;
    if (t <= this.T) {
      const u = t / this.T;
      return this.v0 * t + (this.v1 - this.v0) * this.T * this.curve.integralTo(u);
    }
    const dt = t - this.T;
    // Constant-acceleration continuation from the end of the measured interval.
    return this.positionAtEnd + this.v1 * dt + 0.5 * this.terminal.accelerationMs2 * dt * dt;
  }

  /** Acceleration at absolute elapsed time `t`, m/s^2. */
  accelerationAt(t: number): number {
    if (t < 0) return 0;
    if (t <= this.T) {
      return ((this.v1 - this.v0) / this.T) * this.curve.derivativeAt(t / this.T);
    }
    return this.terminal.accelerationMs2;
  }

  /** Full state at `t`. */
  stateAt(t: number): CarState {
    return {
      t,
      speedMs: this.speedAt(t),
      positionM: this.positionAt(t),
      accelerationMs2: this.accelerationAt(t),
      extrapolated: this.isExtrapolated(t),
    };
  }
}
