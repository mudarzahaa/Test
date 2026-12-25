/**
 * The animated race view.
 *
 * WORLD SCALE INVARIANT
 * ---------------------
 * Everything on screen - the two cars, the gap between them, the lane dashes,
 * the start marker and the distance ruler - is placed through the SAME
 * `pixelsPerMeter` produced by `computeCameraFrame`. There is no separate gap
 * multiplier. Zooming changes how many metres fit across the viewport; it
 * never changes the ratio between the drawn gap and the drawn 4.7 m car.
 *
 * HOW IT ANIMATES
 * ---------------
 * `useRaceController` writes the exact physics positions into shared values
 * every frame. This component derives the camera from those shared values
 * inside worklets, so the whole transform chain runs on the UI thread and no
 * React re-render is involved in playback.
 *
 * The camera scale and centre are exponentially smoothed for comfort. That
 * smoothing is applied to the CAMERA only - the cars' world positions are
 * always the unmodified physics values, so a smoothed camera can change what is
 * on screen but never what is calculated.
 */
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { CAR_LENGTH_M } from '../../core/constants';
import {
  DEFAULT_CAMERA,
  chooseGridPitchMeters,
} from '../../core/view/camera';
import type { RaceControllerValues } from '../../state/useRaceController';
import type { CarSpec } from '../../core/types';
import { colors, radius, spacing, type } from '../theme';
import {
  CAR_VIEWBOX_HEIGHT,
  CAR_VIEWBOX_WIDTH,
  CarSilhouette,
} from './CarSilhouette';

/** Base pixel width the silhouette is authored at; scaled by the camera. */
const CAR_BASE_WIDTH = 200;

/**
 * Half the authored silhouette height (150 viewBox units) at CAR_BASE_WIDTH.
 * Cosmetic only: used to place the lane name pills and speed streaks around
 * the cars' vertical centre, which scaling about the layer centre preserves.
 */
const CAR_HALF_HEIGHT = (CAR_BASE_WIDTH * CAR_VIEWBOX_HEIGHT) / CAR_VIEWBOX_WIDTH / 2;

/**
 * Smallest pitch `chooseGridPitchMeters` can return at its 90 pt target, in
 * points. The 1-2-5 sequence never lands tighter than this, so it bounds how
 * many dashes are needed to span a viewport.
 */
const MIN_LANE_PITCH_PX = 30;

/** Hard cap on the dash pool, so a very wide display cannot balloon the tree. */
const MAX_LANE_DASHES = 64;

/** Camera smoothing rate, Hz. Cosmetic only. */
const CAMERA_SMOOTH_HZ = 5;

/** Width of the world-x = 0 start marker, points. */
const START_LINE_WIDTH = 3;

/** Distant skyline silhouettes: width in points and height as a fraction of the sky band. */
const SKYLINE: ReadonlyArray<{ w: number; f: number; lit?: 'amber' | 'pink' | 'cyan' }> = [
  { w: 16, f: 0.34 },
  { w: 11, f: 0.52, lit: 'cyan' },
  { w: 20, f: 0.42 },
  { w: 13, f: 0.66, lit: 'amber' },
  { w: 24, f: 0.5 },
  { w: 12, f: 0.8, lit: 'pink' },
  { w: 18, f: 0.58 },
  { w: 22, f: 0.72, lit: 'amber' },
  { w: 12, f: 0.46 },
  { w: 19, f: 0.92, lit: 'cyan' },
  { w: 14, f: 0.6 },
  { w: 17, f: 0.38, lit: 'pink' },
  { w: 12, f: 0.54 },
  { w: 22, f: 0.44, lit: 'amber' },
  { w: 15, f: 0.3 },
  { w: 18, f: 0.62, lit: 'cyan' },
];

/** Cosmetic speed streaks in each lane, relative to the car centre line. */
const STREAKS: ReadonlyArray<{ lane: 'A' | 'B'; y: number; x: number; w: number; o: number }> = [
  { lane: 'A', y: -14, x: 0.04, w: 38, o: 0.75 },
  { lane: 'A', y: 1, x: 0.22, w: 62, o: 0.5 },
  { lane: 'A', y: 14, x: 0.44, w: 44, o: 0.6 },
  { lane: 'A', y: -5, x: 0.69, w: 54, o: 0.45 },
  { lane: 'B', y: -12, x: 0.1, w: 48, o: 0.55 },
  { lane: 'B', y: 4, x: 0.33, w: 36, o: 0.7 },
  { lane: 'B', y: 16, x: 0.57, w: 58, o: 0.5 },
  { lane: 'B', y: -1, x: 0.8, w: 42, o: 0.6 },
];

/** Adds an alpha channel to a #rgb / #rrggbb theme colour; passes other values through. */
function withAlpha(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return hex;
  let h = match[1];
  if (h.length === 3) {
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface Props {
  values: RaceControllerValues;
  carA: CarSpec;
  carB: CarSpec;
  width: number;
  height: number;
  /** Disables the scrolling decoration; the cars and gap still animate. */
  reducedMotion: boolean;
}

export function RaceView({
  values,
  carA,
  carB,
  width,
  height,
  reducedMotion,
}: Props): React.ReactElement {
  const { positionA, positionB, elapsed } = values;

  // Smoothed camera state. Seeded negative so the first frame snaps.
  const camScale = useSharedValue(-1);
  const camCenter = useSharedValue(0);

  // Cosmetic speed-streak envelope. Never read by the camera or the cars.
  const motion = useSharedValue(0);
  const previousA = useSharedValue(positionA.value);
  const previousB = useSharedValue(positionB.value);

  const edgeMargin = DEFAULT_CAMERA.edgeMarginFraction;
  const minSpan = DEFAULT_CAMERA.minSpanMeters;
  const minScale = DEFAULT_CAMERA.minPixelsPerMeter;
  const smoothHz = reducedMotion ? 1e6 : CAMERA_SMOOTH_HZ;

  // The camera is advanced once per frame on the UI thread.
  useFrameCallback((frame) => {
    'worklet';
    const dt = Math.min((frame.timeSincePreviousFrame ?? 16) / 1000, 0.1);

    // Cosmetic only: fade the speed streaks with how far the cars actually
    // travelled this frame, and let them fall to zero whenever the scene is
    // paused or reduced motion is on.
    const travel =
      (Math.abs(positionA.value - previousA.value) + Math.abs(positionB.value - previousB.value)) /
      2;
    previousA.value = positionA.value;
    previousB.value = positionB.value;
    const targetMotion = reducedMotion ? 0 : Math.min(1, travel * 3);
    motion.value += (targetMotion - motion.value) * (1 - Math.exp(-14 * dt));

    const gap = Math.abs(positionA.value - positionB.value);
    const requiredSpan = Math.max(gap + CAR_LENGTH_M, minSpan);
    const usableWidth = Math.max(width, 1) * (1 - 2 * edgeMargin);
    const targetScale = Math.max(usableWidth / requiredSpan, minScale);
    const targetCenter = (positionA.value + positionB.value) / 2;

    if (camScale.value < 0) {
      camScale.value = targetScale;
      camCenter.value = targetCenter;
      return;
    }
    const alpha = 1 - Math.exp(-smoothHz * dt);
    camScale.value += (targetScale - camScale.value) * alpha;
    camCenter.value += (targetCenter - camCenter.value) * alpha;
  }, true);

  // Both cars use the identical transform chain, differing only in which
  // shared position they read - the guarantee that neither is scaled or offset
  // independently of the other.
  const styleA = useAnimatedStyle(() => {
    'worklet';
    const scale = camScale.value > 0 ? camScale.value : 1;
    const x = width / 2 + (positionA.value - camCenter.value) * scale;
    // The silhouette is authored 4.7 m wide, so scaling it by (metres -> points)
    // puts the car on the same world scale as the gap.
    return {
      transform: [
        { translateX: x - CAR_BASE_WIDTH / 2 },
        { scale: (CAR_LENGTH_M * scale) / CAR_BASE_WIDTH },
      ],
    };
  });

  const styleB = useAnimatedStyle(() => {
    'worklet';
    const scale = camScale.value > 0 ? camScale.value : 1;
    const x = width / 2 + (positionB.value - camCenter.value) * scale;
    return {
      transform: [
        { translateX: x - CAR_BASE_WIDTH / 2 },
        { scale: (CAR_LENGTH_M * scale) / CAR_BASE_WIDTH },
      ],
    };
  });

  /**
   * Gap bracket: a rule drawn between the two car centres, at world scale.
   * Its on-screen length IS the measured gap - nothing is added to it.
   */
  const gapBracketStyle = useAnimatedStyle(() => {
    'worklet';
    const scale = camScale.value > 0 ? camScale.value : 1;
    const xA = width / 2 + (positionA.value - camCenter.value) * scale;
    const xB = width / 2 + (positionB.value - camCenter.value) * scale;
    const left = Math.min(xA, xB);
    return {
      transform: [{ translateX: left }],
      width: Math.abs(xB - xA),
      opacity: Math.abs(xB - xA) > 6 ? 1 : 0,
    };
  });

  /**
   * Start marker: world x = 0 (where both cars begin), placed through the same
   * camera and world scale as the cars and the gap bracket. It simply scrolls
   * off to the left as the race progresses.
   */
  const startLineStyle = useAnimatedStyle(() => {
    'worklet';
    const scale = camScale.value > 0 ? camScale.value : 1;
    const x = width / 2 + (0 - camCenter.value) * scale;
    return {
      transform: [{ translateX: x - START_LINE_WIDTH / 2 }],
      opacity: x < -START_LINE_WIDTH - 8 || x > width + 8 ? 0 : 1,
    };
  });

  /** Travel + fade for the decorative speed streaks. */
  const streaksStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      opacity: motion.value * 0.55,
      transform: [{ translateX: -((elapsed.value * 150) % 80) }],
    };
  });

  /**
   * Lane-dash pitch in points: a round 1-2-5 number of METRES converted through
   * the same world scale as everything else, so the markings genuinely measure
   * the road rather than just sliding past.
   */
  const lanePitchPx = useDerivedValue(() => {
    'worklet';
    const scale = camScale.value > 0 ? camScale.value : 1;
    return chooseGridPitchMeters(scale, 90) * scale;
  });

  /** World-x of the dash the camera is currently sitting on, in points. */
  const laneOffsetPx = useDerivedValue(() => {
    'worklet';
    const scale = camScale.value > 0 ? camScale.value : 1;
    const pitchPx = lanePitchPx.value;
    // Modulo recycles a fixed pool of dashes instead of allocating more.
    return (((-camCenter.value * scale) % pitchPx) + pitchPx) % pitchPx;
  });

  // Sized from the viewport rather than fixed: at the tightest pitch a phone
  // needs ~15 dashes and a landscape tablet ~48. The pool is allocated once and
  // then recycled by the modulo above; it never grows during playback.
  const dashes = useMemo(() => {
    const needed = Math.min(Math.ceil(width / MIN_LANE_PITCH_PX) + 2, MAX_LANE_DASHES);
    return Array.from({ length: needed }, (_, i) => i);
  }, [width]);

  const laneY = height * 0.5;
  const laneAHeight = height * 0.34;
  const horizonY = height * 0.28;
  const roadHeight = Math.max(height - horizonY, 1);
  const sunSize = Math.max(42, Math.min(height * 0.3, 96));
  const laneACenterY = laneY - laneAHeight + CAR_HALF_HEIGHT;
  const laneBCenterY = laneY + spacing.xs + CAR_HALF_HEIGHT;
  const tagTopA = Math.max(laneY - laneAHeight - 22, spacing.sm);
  const tagTopB = laneY + spacing.xs;

  return (
    <View style={[styles.root, { width, height }]}>
      {/* Night sky, low sun and distant skyline. */}
      <LinearGradient
        pointerEvents="none"
        colors={['#05060E', '#0B0C22', '#1D1233']}
        locations={[0, 0.58, 1]}
        style={[styles.sky, { height: horizonY }]}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255, 182, 39, 0.5)', 'rgba(255, 90, 217, 0.38)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={[
          styles.sun,
          {
            width: sunSize,
            height: sunSize,
            borderRadius: sunSize / 2,
            bottom: height - horizonY - 14,
          },
        ]}
      >
        <View style={[styles.sunStripe, { top: sunSize * 0.58 }]} />
        <View style={[styles.sunStripe, { top: sunSize * 0.72, opacity: 0.4 }]} />
      </LinearGradient>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255, 90, 217, 0)', 'rgba(255, 90, 217, 0.18)', 'rgba(255, 182, 39, 0.3)']}
        style={[styles.horizonGlow, { top: horizonY - 40 }]}
      />
      <View
        pointerEvents="none"
        style={[styles.skyline, { bottom: height - horizonY }]}
      >
        {SKYLINE.map((building, i) => (
          <View
            key={i}
            style={[
              styles.skylineBar,
              { width: building.w, height: Math.max(4, horizonY * building.f * 0.86) },
            ]}
          >
            {building.lit ? (
              <View
                style={[
                  styles.skylineLight,
                  {
                    backgroundColor:
                      building.lit === 'amber'
                        ? 'rgba(255, 182, 39, 0.75)'
                        : building.lit === 'pink'
                          ? 'rgba(255, 90, 217, 0.72)'
                          : 'rgba(47, 227, 255, 0.75)',
                  },
                ]}
              />
            ) : null}
          </View>
        ))}
      </View>

      {/* Night road. */}
      <LinearGradient
        pointerEvents="none"
        colors={['#151B2D', colors.road, '#070910']}
        locations={[0, 0.38, 1]}
        style={[styles.road, { top: horizonY, height: roadHeight }]}
      />
      {[0.16, 0.36, 0.62].map((fraction) => (
        <View
          key={fraction}
          pointerEvents="none"
          style={[styles.roadGridLine, { top: horizonY + roadHeight * fraction }]}
        />
      ))}
      <LinearGradient
        pointerEvents="none"
        colors={[
          'rgba(255, 90, 217, 0)',
          'rgba(255, 182, 39, 0.9)',
          'rgba(255, 90, 217, 0.75)',
          'rgba(47, 227, 255, 0)',
        ]}
        locations={[0, 0.28, 0.68, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.horizonLine, { top: horizonY - 1 }]}
      />

      {/* Start marker at world x = 0, drawn at world scale through the camera. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.startLine, { top: horizonY, height: roadHeight }, startLineStyle]}
      >
        <LinearGradient
          colors={['rgba(245, 247, 250, 0.78)', 'rgba(245, 247, 250, 0.3)', 'rgba(245, 247, 250, 0.05)']}
          locations={[0, 0.45, 1]}
          style={styles.startLineFill}
        />
        <View style={styles.startLineCap} />
      </Animated.View>

      {/* Speed streaks fade in with actual travel; omitted for reduced motion. */}
      {!reducedMotion && (
        <Animated.View
          pointerEvents="none"
          style={[styles.streakLayer, { width: width + 80, height }, streaksStyle]}
        >
          {STREAKS.map((streak, i) => (
            <View
              key={i}
              style={[
                styles.streak,
                {
                  top: (streak.lane === 'A' ? laneACenterY : laneBCenterY) + streak.y,
                  left: (width + 80) * streak.x,
                  width: Math.max(22, Math.min(72, streak.w * (width / 480))),
                  backgroundColor: withAlpha(
                    streak.lane === 'A' ? carA.color : carB.color,
                    streak.o,
                  ),
                },
              ]}
            />
          ))}
        </Animated.View>
      )}

      {/* Scrolling lane markings, spaced at a world-metre pitch. */}
      {!reducedMotion && (
        <View style={[styles.laneRow, { top: laneY - 2 }]} pointerEvents="none">
          {dashes.map((i) => (
            <LaneDash key={i} index={i} pitchPx={lanePitchPx} offsetPx={laneOffsetPx} />
          ))}
        </View>
      )}

      {/* Lane separator between the two cars. */}
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255, 255, 255, 0)', 'rgba(255, 255, 255, 0.16)', 'rgba(255, 255, 255, 0)']}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={[styles.laneSplit, { top: laneY }]}
      />

      {/* Gap bracket - drawn at world scale, so its length is the real gap. */}
      <Animated.View
        style={[styles.gapBracket, { top: laneY - 7 }, gapBracketStyle]}
        pointerEvents="none"
      >
        <View style={styles.gapBracketLine} />
        <View style={[styles.gapBracketCap, styles.gapBracketCapLeft]} />
        <View style={[styles.gapBracketCap, styles.gapBracketCapRight]} />
      </Animated.View>

      {/* Car A lane (upper). */}
      <Animated.View
        style={[styles.carLayer, { top: laneY - laneAHeight }, styleA]}
        pointerEvents="none"
      >
        <CarSilhouette color={carA.color} width={CAR_BASE_WIDTH} />
      </Animated.View>

      {/* Car B lane (lower). */}
      <Animated.View
        style={[styles.carLayer, { top: laneY + spacing.xs }, styleB]}
        pointerEvents="none"
      >
        <CarSilhouette color={carB.color} width={CAR_BASE_WIDTH} />
      </Animated.View>

      {/* Static lane name pills, anchored to the screen rather than the world. */}
      <LinearGradient
        colors={[withAlpha(carA.color, 0.3), 'rgba(8, 10, 14, 0.88)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.tag, { top: tagTopA, borderColor: withAlpha(carA.color, 0.55) }]}
      >
        <View
          style={[
            styles.tagDot,
            { backgroundColor: carA.color, boxShadow: `0 0 8px ${withAlpha(carA.color, 0.9)}` },
          ]}
        />
        <Text style={[styles.tagText, { color: carA.color }]} numberOfLines={1}>
          {carA.name}
        </Text>
      </LinearGradient>
      <LinearGradient
        colors={[withAlpha(carB.color, 0.3), 'rgba(8, 10, 14, 0.88)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.tag, { top: tagTopB, borderColor: withAlpha(carB.color, 0.55) }]}
      >
        <View
          style={[
            styles.tagDot,
            { backgroundColor: carB.color, boxShadow: `0 0 8px ${withAlpha(carB.color, 0.9)}` },
          ]}
        />
        <Text style={[styles.tagText, { color: carB.color }]} numberOfLines={1}>
          {carB.name}
        </Text>
      </LinearGradient>
    </View>
  );
}

/**
 * One lane dash. Its own component so each can carry an animated style without
 * calling a hook inside a loop, and so its position is derived from the pitch
 * rather than from the viewport width.
 */
function LaneDash({
  index,
  pitchPx,
  offsetPx,
}: {
  index: number;
  pitchPx: SharedValue<number>;
  offsetPx: SharedValue<number>;
}): React.ReactElement {
  const style = useAnimatedStyle(() => {
    'worklet';
    const pitch = pitchPx.value;
    return {
      // One pitch of lead-in keeps the leftmost dash off-screen as it recycles.
      transform: [{ translateX: index * pitch + offsetPx.value - pitch }],
      width: Math.max(pitch * 0.45, 2),
    };
  });
  return <Animated.View style={[styles.laneDash, style]} />;
}

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
    borderRadius: radius.lg,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sky: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
  },
  sun: {
    position: 'absolute',
    right: '13%',
    overflow: 'hidden',
    opacity: 0.85,
    boxShadow: '0 0 38px rgba(255, 90, 217, 0.28)',
  },
  sunStripe: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: 'rgba(7, 8, 18, 0.55)',
  },
  horizonGlow: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 40,
  },
  skyline: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
    paddingHorizontal: spacing.lg,
    overflow: 'hidden',
  },
  skylineBar: {
    backgroundColor: '#0B1022',
    borderTopLeftRadius: 1,
    borderTopRightRadius: 1,
    borderTopWidth: 1,
    borderTopColor: 'rgba(130, 150, 255, 0.3)',
    overflow: 'hidden',
  },
  skylineLight: {
    width: 2,
    height: 4,
    marginTop: 3,
    marginLeft: 3,
    borderRadius: 1,
  },
  road: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  roadGridLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.035)',
  },
  horizonLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
    boxShadow: '0 0 18px rgba(255, 120, 90, 0.55)',
  },
  startLine: {
    position: 'absolute',
    left: 0,
    width: START_LINE_WIDTH,
    boxShadow: '0 0 12px rgba(245, 247, 250, 0.35)',
  },
  startLineFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  startLineCap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    borderRadius: 1,
    backgroundColor: colors.amber,
  },
  streakLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  streak: {
    position: 'absolute',
    height: 2,
    borderRadius: 1,
  },
  laneRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 4,
  },
  laneDash: {
    position: 'absolute',
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.laneMark,
    opacity: 0.75,
    boxShadow: `0 0 10px ${withAlpha(colors.laneMark, 0.75)}`,
  },
  laneSplit: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
  },
  gapBracket: {
    position: 'absolute',
    left: 0,
    height: 14,
  },
  gapBracketLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 6,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.timingLine,
    boxShadow: `0 0 12px ${withAlpha(colors.timingLine, 0.85)}`,
  },
  gapBracketCap: {
    position: 'absolute',
    top: -2,
    width: 2,
    height: 18,
    borderRadius: 1,
    backgroundColor: colors.timingLine,
    boxShadow: `0 0 10px ${withAlpha(colors.timingLine, 0.85)}`,
  },
  gapBracketCapLeft: {
    left: 0,
  },
  gapBracketCapRight: {
    right: 0,
  },
  carLayer: {
    position: 'absolute',
    left: 0,
    width: CAR_BASE_WIDTH,
  },
  tag: {
    position: 'absolute',
    left: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    maxWidth: '52%',
    overflow: 'hidden',
  },
  tagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  tagText: {
    ...type.label,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.8,
    flexShrink: 1,
  },
});
