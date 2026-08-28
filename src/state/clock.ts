/**
 * Playback clock.
 *
 * The single source of animation time. Elapsed time is derived from a monotonic
 * wall clock and never from a frame counter, so:
 *
 *   - a dropped or slow frame changes nothing; the next frame simply reads a
 *     later elapsed time and the physics lookup is exact at that time,
 *   - pause/resume cannot drift: paused time is banked once, at the moment of
 *     the pause, and the running segment is measured from a fresh origin,
 *   - playback is always 1x real time; there is no speed multiplier anywhere in
 *     the app, by design.
 *
 * `now` is injected so tests can drive it deterministically.
 */

export type NowFn = () => number;

export type PlaybackStatus = 'idle' | 'running' | 'paused' | 'finished';

/**
 * Monotonic time source in milliseconds.
 *
 * `performance.now()` is preferred because it is monotonic - `Date.now()` can
 * jump backwards when the device clock is corrected, which would rewind the
 * race. It is present in Hermes and on both platforms; the fallback exists only
 * for exotic runtimes.
 */
export const defaultNow: NowFn = () => {
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  return typeof perf?.now === 'function' ? perf.now() : Date.now();
};

export class PlaybackClock {
  private readonly now: NowFn;
  /** Total race length in seconds; elapsed time is clamped to it. */
  private duration: number;
  /** Milliseconds banked from previously completed running segments. */
  private bankedMs = 0;
  /** Monotonic timestamp the current running segment started at. */
  private segmentStartMs = 0;
  private status: PlaybackStatus = 'idle';

  constructor(durationSeconds: number, now: NowFn = defaultNow) {
    if (!(durationSeconds > 0)) {
      throw new Error(`PlaybackClock: duration must be positive, got ${durationSeconds}`);
    }
    this.duration = durationSeconds;
    this.now = now;
  }

  getStatus(): PlaybackStatus {
    // Re-evaluate lazily: the clock can cross the finish line between frames.
    if (this.status === 'running' && this.rawElapsedSeconds() >= this.duration) {
      this.bankedMs = this.duration * 1000;
      this.status = 'finished';
    }
    return this.status;
  }

  getDuration(): number {
    return this.duration;
  }

  /** Change the race length, e.g. after a new race is built. Resets the clock. */
  setDuration(durationSeconds: number): void {
    if (!(durationSeconds > 0)) {
      throw new Error(`PlaybackClock: duration must be positive, got ${durationSeconds}`);
    }
    this.duration = durationSeconds;
    this.reset();
  }

  /** Uncapped elapsed time, seconds. */
  private rawElapsedSeconds(): number {
    const runningMs = this.status === 'running' ? this.now() - this.segmentStartMs : 0;
    return (this.bankedMs + runningMs) / 1000;
  }

  /** Elapsed race time, seconds, clamped to [0, duration]. */
  elapsedSeconds(): number {
    return Math.min(Math.max(this.rawElapsedSeconds(), 0), this.duration);
  }

  /** Playback progress in [0, 1]. */
  progress(): number {
    return this.elapsedSeconds() / this.duration;
  }

  /** Begin from zero. Safe to call at any time. */
  start(): void {
    this.bankedMs = 0;
    this.segmentStartMs = this.now();
    this.status = 'running';
  }

  /** Bank the current segment and hold. No-op unless running. */
  pause(): void {
    if (this.getStatus() !== 'running') return;
    this.bankedMs += this.now() - this.segmentStartMs;
    this.status = 'paused';
  }

  /** Continue from exactly where the pause banked. No-op unless paused. */
  resume(): void {
    if (this.status !== 'paused') return;
    // A fresh origin: the pause interval is never included in elapsed time.
    this.segmentStartMs = this.now();
    this.status = 'running';
  }

  /** Toggle between running and paused. Starts a finished or idle clock over. */
  toggle(): void {
    const status = this.getStatus();
    if (status === 'running') this.pause();
    else if (status === 'paused') this.resume();
    else this.start();
  }

  /** Return to the start line, stopped. */
  reset(): void {
    this.bankedMs = 0;
    this.segmentStartMs = 0;
    this.status = 'idle';
  }

  /** Return to the start line and run again. */
  replay(): void {
    this.start();
  }

  /** Jump to the finish, stopped there. Used by the reduced-motion path. */
  skipToEnd(): void {
    this.bankedMs = this.duration * 1000;
    this.status = 'finished';
  }
}
