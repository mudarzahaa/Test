import { PlaybackClock } from '../clock';

/** A controllable monotonic clock, in milliseconds. */
class FakeClock {
  private ms = 1000;
  now = (): number => this.ms;
  advance(seconds: number): void {
    this.ms += seconds * 1000;
  }
}

describe('PlaybackClock', () => {
  it('starts idle at zero', () => {
    const clock = new PlaybackClock(10, new FakeClock().now);
    expect(clock.getStatus()).toBe('idle');
    expect(clock.elapsedSeconds()).toBe(0);
    expect(clock.progress()).toBe(0);
  });

  it('rejects a non-positive duration', () => {
    expect(() => new PlaybackClock(0)).toThrow(/positive/);
    expect(() => new PlaybackClock(-1)).toThrow(/positive/);
  });

  it('tracks elapsed time while running', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(10, fake.now);
    clock.start();
    fake.advance(3);
    expect(clock.elapsedSeconds()).toBeCloseTo(3, 12);
    expect(clock.getStatus()).toBe('running');
    expect(clock.progress()).toBeCloseTo(0.3, 12);
  });

  it('clamps at the duration and reports finished', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(5, fake.now);
    clock.start();
    fake.advance(7);
    expect(clock.elapsedSeconds()).toBe(5);
    expect(clock.getStatus()).toBe('finished');
    expect(clock.progress()).toBe(1);
  });

  describe('pause and resume do not drift', () => {
    it('excludes the paused interval exactly', () => {
      const fake = new FakeClock();
      const clock = new PlaybackClock(20, fake.now);
      clock.start();
      fake.advance(3);
      clock.pause();
      expect(clock.getStatus()).toBe('paused');

      // Time passes while paused; none of it may count.
      fake.advance(100);
      expect(clock.elapsedSeconds()).toBeCloseTo(3, 12);

      clock.resume();
      fake.advance(2);
      expect(clock.elapsedSeconds()).toBeCloseTo(5, 12);
    });

    it('accumulates no error across many pause cycles', () => {
      const fake = new FakeClock();
      const clock = new PlaybackClock(60, fake.now);
      clock.start();
      for (let i = 0; i < 200; i += 1) {
        fake.advance(0.1);
        clock.pause();
        fake.advance(0.37); // arbitrary paused time, must never count
        clock.resume();
      }
      // Exactly 200 * 0.1 s of running time, to the last bit.
      expect(clock.elapsedSeconds()).toBeCloseTo(20, 9);
    });

    it('freezes elapsed time while paused, however often it is read', () => {
      const fake = new FakeClock();
      const clock = new PlaybackClock(20, fake.now);
      clock.start();
      fake.advance(4);
      clock.pause();
      const readings = [];
      for (let i = 0; i < 10; i += 1) {
        fake.advance(1);
        readings.push(clock.elapsedSeconds());
      }
      readings.forEach((r) => expect(r).toBeCloseTo(4, 12));
    });

    it('ignores pause when not running and resume when not paused', () => {
      const fake = new FakeClock();
      const clock = new PlaybackClock(10, fake.now);
      clock.pause();
      expect(clock.getStatus()).toBe('idle');
      clock.resume();
      expect(clock.getStatus()).toBe('idle');

      clock.start();
      clock.resume();
      expect(clock.getStatus()).toBe('running');
      clock.pause();
      clock.pause();
      expect(clock.getStatus()).toBe('paused');
    });
  });

  it('is frame-rate independent - the read cadence cannot change elapsed time', () => {
    const run = (frameSeconds: number): number => {
      const fake = new FakeClock();
      const clock = new PlaybackClock(30, fake.now);
      clock.start();
      let steps = 0;
      // Advance to exactly 10 s of wall time in different frame sizes.
      while (steps * frameSeconds < 10 - 1e-12) {
        fake.advance(frameSeconds);
        clock.elapsedSeconds(); // a frame read, as the render loop would do
        steps += 1;
      }
      return clock.elapsedSeconds();
    };
    // 120 fps, 60 fps, 30 fps and a pathological 4 fps all land on 10 s.
    expect(run(1 / 120)).toBeCloseTo(10, 9);
    expect(run(1 / 60)).toBeCloseTo(10, 9);
    expect(run(1 / 30)).toBeCloseTo(10, 9);
    expect(run(0.25)).toBeCloseTo(10, 9);
  });

  it('is unaffected by a long dropped-frame stall', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(30, fake.now);
    clock.start();
    fake.advance(0.016);
    clock.elapsedSeconds();
    fake.advance(4.984); // one enormous stalled frame
    expect(clock.elapsedSeconds()).toBeCloseTo(5, 9);
  });

  it('replays from zero', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(10, fake.now);
    clock.start();
    fake.advance(6);
    clock.replay();
    expect(clock.elapsedSeconds()).toBe(0);
    expect(clock.getStatus()).toBe('running');
    fake.advance(1);
    expect(clock.elapsedSeconds()).toBeCloseTo(1, 12);
  });

  it('resets to a stopped start line', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(10, fake.now);
    clock.start();
    fake.advance(4);
    clock.reset();
    expect(clock.getStatus()).toBe('idle');
    expect(clock.elapsedSeconds()).toBe(0);
    fake.advance(5);
    expect(clock.elapsedSeconds()).toBe(0);
  });

  it('toggles through the states', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(10, fake.now);
    clock.toggle();
    expect(clock.getStatus()).toBe('running');
    clock.toggle();
    expect(clock.getStatus()).toBe('paused');
    clock.toggle();
    expect(clock.getStatus()).toBe('running');

    fake.advance(20);
    expect(clock.getStatus()).toBe('finished');
    clock.toggle(); // restarts from a finished state
    expect(clock.getStatus()).toBe('running');
    expect(clock.elapsedSeconds()).toBe(0);
  });

  it('skips to the end for the reduced-motion path', () => {
    const clock = new PlaybackClock(12, new FakeClock().now);
    clock.skipToEnd();
    expect(clock.elapsedSeconds()).toBe(12);
    expect(clock.getStatus()).toBe('finished');
  });

  it('resets when the duration changes', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(10, fake.now);
    clock.start();
    fake.advance(5);
    clock.setDuration(20);
    expect(clock.getDuration()).toBe(20);
    expect(clock.elapsedSeconds()).toBe(0);
    expect(clock.getStatus()).toBe('idle');
    expect(() => clock.setDuration(0)).toThrow(/positive/);
  });

  it('never returns a negative elapsed time', () => {
    const fake = new FakeClock();
    const clock = new PlaybackClock(10, fake.now);
    clock.start();
    expect(clock.elapsedSeconds()).toBeGreaterThanOrEqual(0);
  });
});
