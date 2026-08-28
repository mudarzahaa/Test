/**
 * The animated race view.
 *
 * WORLD SCALE INVARIANT
 * ---------------------
 * Everything on screen - the two cars, the gap between them, the lane dashes
 * and the distance ruler - is placed through the SAME `pixelsPerMeter` produced
 * by `computeCameraFrame`. There is no separate gap multiplier. Zooming changes
 * how many metres fit across the viewport; it never changes the ratio between
 * the drawn gap and the drawn 4.7 m car.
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
import { CarSilhouette } from './CarSilhouette';

/** Base pixel width the silhouette is authored at; scaled by the camera. */
const CAR_BASE_WIDTH = 200;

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
  const { positionA, positionB } = values;

  // Smoothed camera state. Seeded negative so the first frame snaps.
  const camScale = useSharedValue(-1);
  const camCenter = useSharedValue(0);

  const edgeMargin = DEFAULT_CAMERA.edgeMarginFraction;
  const minSpan = DEFAULT_CAMERA.minSpanMeters;
  const minScale = DEFAULT_CAMERA.minPixelsPerMeter;
  const smoothHz = reducedMotion ? 1e6 : CAMERA_SMOOTH_HZ;

  // The camera is advanced once per frame on the UI thread.
  useFrameCallback((frame) => {
    'worklet';
    const dt = Math.min((frame.timeSincePreviousFrame ?? 16) / 1000, 0.1);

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

  return (
    <View style={[styles.root, { width, height }]}>
      {/* Ground and horizon banding. */}
      <View style={[styles.sky, { height: height * 0.28 }]} />
      <View style={[styles.road, { top: height * 0.28, height: height * 0.72 }]} />
      <View style={[styles.roadEdge, { top: height * 0.28 }]} />
      <View style={[styles.roadEdge, { top: height - 1 }]} />

      {/* Scrolling lane markings, spaced at a world-metre pitch. */}
      {!reducedMotion && (
        <View style={[styles.laneRow, { top: laneY - 2 }]} pointerEvents="none">
          {dashes.map((i) => (
            <LaneDash key={i} index={i} pitchPx={lanePitchPx} offsetPx={laneOffsetPx} />
          ))}
        </View>
      )}

      {/* Lane separator between the two cars. */}
      <View style={[styles.laneSplit, { top: laneY }]} />

      {/* Gap bracket - drawn at world scale, so its length is the real gap. */}
      <Animated.View
        style={[styles.gapBracket, { top: laneY - 1 }, gapBracketStyle]}
        pointerEvents="none"
      />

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

      {/* Static lane name tags, anchored to the screen rather than the world. */}
      <View style={[styles.tag, { top: laneY - laneAHeight - 2, borderColor: carA.color }]}>
        <Text style={[styles.tagText, { color: carA.color }]} numberOfLines={1}>
          {carA.name}
        </Text>
      </View>
      <View style={[styles.tag, { top: laneY + spacing.xs, borderColor: carB.color }]}>
        <Text style={[styles.tagText, { color: carB.color }]} numberOfLines={1}>
          {carB.name}
        </Text>
      </View>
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
    backgroundColor: colors.background,
  },
  road: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: colors.road,
  },
  roadEdge: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: colors.roadEdge,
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
    opacity: 0.5,
  },
  laneSplit: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  gapBracket: {
    position: 'absolute',
    left: 0,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.timingLine,
    opacity: 0.85,
  },
  carLayer: {
    position: 'absolute',
    left: 0,
    width: CAR_BASE_WIDTH,
  },
  tag: {
    position: 'absolute',
    left: spacing.sm,
    borderLeftWidth: 2,
    paddingLeft: spacing.xs,
  },
  tagText: {
    ...type.micro,
    fontWeight: '700',
  },
});
