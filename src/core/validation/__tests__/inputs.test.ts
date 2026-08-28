import { parseDecimal, validateRaceInput, type RawRaceInput } from '../inputs';

const base = (over: Partial<RawRaceInput> = {}): RawRaceInput => ({
  mode: 'kmh-100-200',
  cars: [
    { id: 'A', name: 'Car A', color: '#e0533d', timeText: '8.4' },
    { id: 'B', name: 'Car B', color: '#3d8fe0', timeText: '9.1' },
  ],
  customStartText: '',
  customEndText: '',
  customUnit: 'kmh',
  ...over,
});

const errorFor = (input: RawRaceInput, field: string): string | undefined => {
  const result = validateRaceInput(input);
  return result.ok ? undefined : result.errors.find((e) => e.field === field)?.message;
};

describe('parseDecimal', () => {
  it('accepts ordinary decimals', () => {
    expect(parseDecimal('8.4')).toEqual({ ok: true, value: 8.4 });
    expect(parseDecimal(' 12 ')).toEqual({ ok: true, value: 12 });
    expect(parseDecimal('.5')).toEqual({ ok: true, value: 0.5 });
    expect(parseDecimal('+3')).toEqual({ ok: true, value: 3 });
    expect(parseDecimal('-2.5')).toEqual({ ok: true, value: -2.5 });
  });

  it('accepts a comma decimal separator', () => {
    expect(parseDecimal('8,4')).toEqual({ ok: true, value: 8.4 });
  });

  it('distinguishes missing from non-numeric', () => {
    expect(parseDecimal('')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDecimal('   ')).toEqual({ ok: false, reason: 'empty' });
    expect(parseDecimal('abc')).toEqual({ ok: false, reason: 'not-a-number' });
    expect(parseDecimal('12abc')).toEqual({ ok: false, reason: 'not-a-number' });
    expect(parseDecimal('1.2.3')).toEqual({ ok: false, reason: 'not-a-number' });
    expect(parseDecimal('Infinity')).toEqual({ ok: false, reason: 'not-a-number' });
    expect(parseDecimal('1e3')).toEqual({ ok: false, reason: 'not-a-number' });
  });
});

describe('race input validation', () => {
  it('accepts a well-formed standard entry', () => {
    const result = validateRaceInput(base());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.cars[0].testTimeSeconds).toBe(8.4);
      expect(result.value.window).toEqual({ startSpeed: 100, endSpeed: 200, unit: 'kmh' });
    }
  });

  it('supplies the mph window for the 60-130 mode', () => {
    const result = validateRaceInput(base({ mode: 'mph-60-130' }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.window).toEqual({ startSpeed: 60, endSpeed: 130, unit: 'mph' });
    }
  });

  describe('acceleration time', () => {
    const withTime = (text: string): RawRaceInput =>
      base({
        cars: [
          { id: 'A', name: 'Car A', color: '#e0533d', timeText: text },
          { id: 'B', name: 'Car B', color: '#3d8fe0', timeText: '9.1' },
        ],
      });

    it('rejects a missing time', () => {
      expect(errorFor(withTime(''), 'car.A.time')).toMatch(/Enter an acceleration time/);
    });

    it('rejects a non-numeric time', () => {
      expect(errorFor(withTime('fast'), 'car.A.time')).toMatch(/must be a number/);
    });

    it('rejects a negative time', () => {
      expect(errorFor(withTime('-4'), 'car.A.time')).toMatch(/cannot be negative/);
    });

    it('rejects zero', () => {
      expect(errorFor(withTime('0'), 'car.A.time')).toMatch(/greater than zero/);
    });

    it('rejects times outside 2.0-30.0 in standard modes', () => {
      expect(errorFor(withTime('1.9'), 'car.A.time')).toMatch(/between 2.0 and 30.0/);
      expect(errorFor(withTime('30.1'), 'car.A.time')).toMatch(/between 2.0 and 30.0/);
    });

    it('accepts exactly the 2.0 and 30.0 limits', () => {
      expect(validateRaceInput(withTime('2.0')).ok).toBe(true);
      expect(validateRaceInput(withTime('30.0')).ok).toBe(true);
    });

    it('accepts equal times for a tie', () => {
      const result = validateRaceInput(
        base({
          cars: [
            { id: 'A', name: 'A', color: '#ffffff', timeText: '7.7' },
            { id: 'B', name: 'B', color: '#000000', timeText: '7.7' },
          ],
        }),
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.cars[0].testTimeSeconds).toBe(result.value.cars[1].testTimeSeconds);
      }
    });

    it('reports both cars independently', () => {
      const result = validateRaceInput(
        base({
          cars: [
            { id: 'A', name: 'A', color: '#ffffff', timeText: '' },
            { id: 'B', name: 'B', color: '#000000', timeText: '99' },
          ],
        }),
      );
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.map((e) => e.field)).toEqual(
          expect.arrayContaining(['car.A.time', 'car.B.time']),
        );
      }
    });
  });

  describe('name and colour', () => {
    it('rejects an empty name', () => {
      const input = base();
      input.cars[0].name = '   ';
      expect(errorFor(input, 'car.A.name')).toMatch(/Enter a name/);
    });

    it('rejects an over-long name', () => {
      const input = base();
      input.cars[0].name = 'x'.repeat(25);
      expect(errorFor(input, 'car.A.name')).toMatch(/24 characters/);
    });

    it('rejects a malformed colour', () => {
      const input = base();
      input.cars[0].color = 'red';
      expect(errorFor(input, 'car.A.color')).toMatch(/Pick a colour/);
    });

    it('accepts 3- and 6-digit hex colours', () => {
      const input = base();
      input.cars[0].color = '#fa0';
      expect(validateRaceInput(input).ok).toBe(true);
    });

    it('trims the stored name', () => {
      const input = base();
      input.cars[0].name = '  Blue  ';
      const result = validateRaceInput(input);
      if (result.ok) expect(result.value.cars[0].name).toBe('Blue');
    });
  });

  describe('custom speed window', () => {
    const custom = (start: string, end: string, unit: 'kmh' | 'mph' = 'kmh'): RawRaceInput =>
      base({ mode: 'custom', customStartText: start, customEndText: end, customUnit: unit });

    it('accepts a valid custom window', () => {
      const result = validateRaceInput(custom('80', '160'));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.window).toEqual({ startSpeed: 80, endSpeed: 160, unit: 'kmh' });
      }
    });

    it('rejects missing speeds', () => {
      expect(errorFor(custom('', '160'), 'startSpeed')).toMatch(/Enter a starting speed/);
      expect(errorFor(custom('80', ''), 'endSpeed')).toMatch(/Enter an ending speed/);
    });

    it('rejects non-numeric speeds', () => {
      expect(errorFor(custom('fast', '160'), 'startSpeed')).toMatch(/must be a number/);
    });

    it('rejects negative speeds', () => {
      expect(errorFor(custom('-10', '160'), 'startSpeed')).toMatch(/cannot be negative/);
    });

    it('rejects a reversed window', () => {
      expect(errorFor(custom('160', '80'), 'endSpeed')).toMatch(/higher than the starting speed/);
    });

    it('rejects an equal-speed window', () => {
      expect(errorFor(custom('100', '100'), 'endSpeed')).toMatch(/higher than the starting speed/);
    });

    it('rejects a window that is too narrow to race', () => {
      expect(errorFor(custom('100', '103'), 'endSpeed')).toMatch(/at least 5 km\/h/);
      expect(errorFor(custom('60', '62', 'mph'), 'endSpeed')).toMatch(/at least 3 mph/);
    });

    it('rejects out-of-range speeds', () => {
      expect(errorFor(custom('100', '1200'), 'endSpeed')).toMatch(/at most 1000 km\/h/);
      expect(errorFor(custom('50', '700', 'mph'), 'endSpeed')).toMatch(/at most 620 mph/);
    });

    it('accepts a zero starting speed', () => {
      expect(validateRaceInput(custom('0', '100')).ok).toBe(true);
    });

    it('allows times outside the bracket range but warns', () => {
      const input = custom('80', '160');
      input.cars[0].timeText = '1.2';
      const result = validateRaceInput(input);
      expect(result.ok).toBe(true);
      expect(result.warnings.some((w) => w.field === 'car.A.time')).toBe(true);
      expect(result.warnings[0].message).toMatch(/clamped/);
    });

    it('rejects an absurd custom time', () => {
      const input = custom('80', '160');
      input.cars[0].timeText = '900';
      expect(errorFor(input, 'car.A.time')).toMatch(/between 0.2 and 600/);
    });

    it('does not warn for an in-range custom time', () => {
      const result = validateRaceInput(custom('80', '160'));
      expect(result.ok && result.warnings).toHaveLength(0);
    });
  });

  it('collects every problem at once rather than stopping at the first', () => {
    const result = validateRaceInput(
      base({
        mode: 'custom',
        customStartText: '',
        customEndText: 'abc',
        cars: [
          { id: 'A', name: '', color: 'nope', timeText: '' },
          { id: 'B', name: 'B', color: '#000', timeText: '-1' },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThanOrEqual(5);
    }
  });
});
