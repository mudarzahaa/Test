/**
 * Bridges the pure physics engine to React.
 *
 * The animation loop is deliberately split in two:
 *
 *   - HIGH FREQUENCY (every frame): the exact race state is computed from the
 *     clock's absolute elapsed time and written into Reanimated shared values.
 *     No React re-render happens here, so 60/120 fps costs nothing in the React
 *     tree.
 *   - LOW FREQUENCY (~10 Hz): the same state is pushed into React state for the
 *     telemetry text. Numbers do not need 120 updates a second to read well.
 *
 * Both read the SAME `race.stateAt(t)`, so what is drawn and what is printed
 * can never disagree, and neither can drift from the reported snapshots.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import type { RaceResult, RaceState } from '../core/physics/race';
import { PlaybackClock, type PlaybackStatus } from './clock';

/** How often the telemetry text is refreshed, in milliseconds. */
const TELEMETRY_INTERVAL_MS = 90;

export interface RaceControllerValues {
  /** Live world position of each car, metres. Written every frame. */
  positionA: SharedValue<number>;
  positionB: SharedValue<number>;
  /** Elapsed race time, seconds. Written every frame. */
  elapsed: SharedValue<number>;
}

export interface RaceController {
  status: PlaybackStatus;
  /** Telemetry snapshot, refreshed at ~11 Hz. */
  telemetry: RaceState;
  /** Per-frame values for the animated race view. */
  values: RaceControllerValues;
  durationSeconds: number;
  start: () => void;
  togglePause: () => void;
  replay: () => void;
  /** Jump straight to the finish - used when reduced motion is enabled. */
  skipToEnd: () => void;
}

export function useRaceController(race: RaceResult, reducedMotion: boolean): RaceController {
  const clock = useMemo(() => new PlaybackClock(race.durationSeconds), [race]);

  const positionA = useSharedValue(0);
  const positionB = useSharedValue(0);
  const elapsed = useSharedValue(0);

  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [telemetry, setTelemetry] = useState<RaceState>(() => race.stateAt(0));

  const frameRef = useRef<number | null>(null);
  const lastTelemetryRef = useRef(0);

  /**
   * Apply the race state for an absolute elapsed time.
   *
   * `force` bypasses the telemetry throttle so a pause, a replay or the finish
   * always lands on the exact final numbers rather than whatever the last
   * throttled tick happened to catch.
   */
  const applyState = useCallback(
    (t: number, force: boolean) => {
      const state = race.stateAt(t);
      positionA.value = state.cars.A.positionM;
      positionB.value = state.cars.B.positionM;
      elapsed.value = state.t;

      const now = Date.now();
      if (force || now - lastTelemetryRef.current >= TELEMETRY_INTERVAL_MS) {
        lastTelemetryRef.current = now;
        setTelemetry(state);
      }
    },
    [race, positionA, positionB, elapsed],
  );

  const stopLoop = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const runLoop = useCallback(() => {
    stopLoop();
    const tick = (): void => {
      // Time comes from the clock, never from a frame counter, so a dropped
      // frame skips a DRAW, never a piece of the calculation.
      const t = clock.elapsedSeconds();
      const clockStatus = clock.getStatus();
      const finished = clockStatus === 'finished';
      applyState(t, finished);

      if (finished) {
        setStatus('finished');
        frameRef.current = null;
        return;
      }
      if (clockStatus !== 'running') {
        frameRef.current = null;
        return;
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  }, [clock, applyState, stopLoop]);

  const start = useCallback(() => {
    if (reducedMotion) {
      // Reduced motion: no travelling animation, but the calculation is
      // identical - the clock is simply placed at the finish.
      clock.skipToEnd();
      applyState(race.durationSeconds, true);
      setStatus('finished');
      return;
    }
    clock.start();
    setStatus('running');
    runLoop();
  }, [clock, runLoop, reducedMotion, applyState, race.durationSeconds]);

  const togglePause = useCallback(() => {
    const current = clock.getStatus();
    if (current === 'running') {
      clock.pause();
      setStatus('paused');
      // Land exactly on the paused instant rather than the last throttled tick.
      applyState(clock.elapsedSeconds(), true);
      stopLoop();
      return;
    }
    if (current === 'paused') {
      clock.resume();
      setStatus('running');
      runLoop();
    }
  }, [clock, runLoop, stopLoop, applyState]);

  const replay = useCallback(() => {
    stopLoop();
    applyState(0, true);
    start();
  }, [stopLoop, applyState, start]);

  const skipToEnd = useCallback(() => {
    stopLoop();
    clock.skipToEnd();
    applyState(race.durationSeconds, true);
    setStatus('finished');
  }, [clock, stopLoop, applyState, race.durationSeconds]);

  // Reset whenever a new race is built, and always release the frame loop.
  useEffect(() => {
    clock.reset();
    setStatus('idle');
    applyState(0, true);
    return stopLoop;
  }, [clock, applyState, stopLoop]);

  return {
    status,
    telemetry,
    values: { positionA, positionB, elapsed },
    durationSeconds: race.durationSeconds,
    start,
    togglePause,
    replay,
    skipToEnd,
  };
}
