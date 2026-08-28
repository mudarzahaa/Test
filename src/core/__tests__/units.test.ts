import {
  carLengthsToMetres,
  convertSpeed,
  fromMetresPerSecond,
  kmhToMs,
  metresToCarLengths,
  mphToMs,
  msToKmh,
  msToMph,
  STANDARD_WINDOWS,
  toMetresPerSecond,
  windowToMs,
} from '../units';
import { CAR_LENGTH_M } from '../constants';

describe('unit conversion', () => {
  it('converts km/h to m/s exactly', () => {
    expect(kmhToMs(3.6)).toBeCloseTo(1, 12);
    expect(kmhToMs(100)).toBeCloseTo(27.77777777777778, 12);
    expect(kmhToMs(200)).toBeCloseTo(55.55555555555556, 12);
    expect(kmhToMs(0)).toBe(0);
  });

  it('converts mph to m/s using the exact international mile', () => {
    // 1 mile = 1609.344 m exactly, so 60 mph = 1609.344 * 60 / 3600 m/s.
    expect(mphToMs(60)).toBeCloseTo(26.8224, 12);
    expect(mphToMs(130)).toBeCloseTo(58.1152, 12);
    expect(mphToMs(1)).toBeCloseTo(0.44704, 12);
  });

  it('round-trips through m/s without loss', () => {
    for (const value of [0, 1, 37.5, 100, 199.9, 613.2]) {
      expect(msToKmh(kmhToMs(value))).toBeCloseTo(value, 10);
      expect(msToMph(mphToMs(value))).toBeCloseTo(value, 10);
    }
  });

  it('converts between display units via m/s', () => {
    expect(convertSpeed(100, 'kmh', 'mph')).toBeCloseTo(62.13711922373339, 9);
    expect(convertSpeed(60, 'mph', 'kmh')).toBeCloseTo(96.56064, 9);
    expect(convertSpeed(123.4, 'kmh', 'kmh')).toBe(123.4);
  });

  it('dispatches on the unit argument', () => {
    expect(toMetresPerSecond(100, 'kmh')).toBeCloseTo(kmhToMs(100), 12);
    expect(toMetresPerSecond(100, 'mph')).toBeCloseTo(mphToMs(100), 12);
    expect(fromMetresPerSecond(30, 'kmh')).toBeCloseTo(msToKmh(30), 12);
    expect(fromMetresPerSecond(30, 'mph')).toBeCloseTo(msToMph(30), 12);
  });

  it('expresses distance in fixed 4.7 m car lengths', () => {
    expect(CAR_LENGTH_M).toBe(4.7);
    expect(metresToCarLengths(4.7)).toBeCloseTo(1, 12);
    expect(metresToCarLengths(9.4)).toBeCloseTo(2, 12);
    expect(metresToCarLengths(0)).toBe(0);
    expect(carLengthsToMetres(3)).toBeCloseTo(14.1, 12);
    expect(carLengthsToMetres(metresToCarLengths(12.34))).toBeCloseTo(12.34, 12);
  });

  it('converts the two standard windows to m/s', () => {
    const kmh = windowToMs(STANDARD_WINDOWS['kmh-100-200']);
    expect(kmh.v0).toBeCloseTo(27.7777778, 6);
    expect(kmh.v1).toBeCloseTo(55.5555556, 6);

    const mph = windowToMs(STANDARD_WINDOWS['mph-60-130']);
    expect(mph.v0).toBeCloseTo(26.8224, 6);
    expect(mph.v1).toBeCloseTo(58.1152, 6);
  });
});
