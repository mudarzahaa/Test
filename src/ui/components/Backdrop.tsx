/**
 * Ambient night-strip backdrop.
 *
 * Sits behind every screen: deep indigo gradient, three neon light sources
 * (cyan top-right, magenta mid-left, amber at the horizon) and a faint
 * one-point-perspective floor grid that fades into the ground. Purely
 * decorative, static (zero animation frames) and GPU-light.
 */
import React, { useId } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Defs,
  Ellipse,
  Line,
  LinearGradient as SvgLinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { colors } from '../theme';

const HORIZON_RATIO = 0.68;

function buildFloorGrid(width: number, height: number, horizon: number) {
  const vpX = width * 0.5;
  const floor = Math.max(height - horizon, 1);

  // Horizontal rungs bunch up toward the horizon.
  const rungs: { y: number; opacity: number }[] = [];
  const RUNGS = 7;
  for (let i = 1; i <= RUNGS; i += 1) {
    const t = i / RUNGS;
    rungs.push({
      y: horizon + floor * Math.pow(t, 2.1),
      opacity: 0.08 + 0.2 * t,
    });
  }

  // Rails run from the vanishing point to evenly spaced points on the bottom
  // edge, reaching past the viewport on both sides.
  const rails: { x: number }[] = [];
  const RAILS = 15;
  for (let i = 0; i < RAILS; i += 1) {
    const spread = 1.7; // widen the fan so edges stay filled
    const t = i / (RAILS - 1) - 0.5;
    rails.push({ x: vpX + t * width * spread * 1.35 });
  }

  return { vpX, floor, rungs, rails };
}

function BackdropImpl(): React.ReactElement {
  const { width, height } = useWindowDimensions();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const horizon = Math.round(h * HORIZON_RATIO);
  const { vpX, rungs, rails } = buildFloorGrid(w, h, horizon);

  const id = (name: string) => `${name}-${uid}`;
  const url = (name: string) => `url(#${id(name)})`;

  return (
    <View
      pointerEvents="none"
      style={styles.root}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <LinearGradient
        colors={['#080C1A', '#06070C', '#04050A']}
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />

      <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id={id('cyan')} cx="0.72" cy="0.0" r="0.74">
            <Stop offset="0" stopColor={colors.cyan} stopOpacity="0.30" />
            <Stop offset="0.42" stopColor={colors.cyan} stopOpacity="0.09" />
            <Stop offset="1" stopColor={colors.cyan} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={id('magenta')} cx="0.02" cy="0.5" r="0.58">
            <Stop offset="0" stopColor={colors.magenta} stopOpacity="0.26" />
            <Stop offset="0.5" stopColor={colors.magenta} stopOpacity="0.07" />
            <Stop offset="1" stopColor={colors.magenta} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={id('indigo')} cx="0.3" cy="0.02" r="0.55">
            <Stop offset="0" stopColor="#3D5BFF" stopOpacity="0.2" />
            <Stop offset="1" stopColor="#3D5BFF" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={id('amber')} cx="0.58" cy="0.68" r="0.42">
            <Stop offset="0" stopColor={colors.amber} stopOpacity="0.14" />
            <Stop offset="0.6" stopColor={colors.amber} stopOpacity="0.04" />
            <Stop offset="1" stopColor={colors.amber} stopOpacity="0" />
          </RadialGradient>
          <SvgLinearGradient id={id('horizonLine')} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.cyan} stopOpacity="0" />
            <Stop offset="0.32" stopColor={colors.cyan} stopOpacity="0.5" />
            <Stop offset="0.68" stopColor={colors.magenta} stopOpacity="0.42" />
            <Stop offset="1" stopColor={colors.magenta} stopOpacity="0" />
          </SvgLinearGradient>
          <SvgLinearGradient id={id('railFade')} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.cyan} stopOpacity="0" />
            <Stop offset="0.35" stopColor={colors.cyan} stopOpacity="0.5" />
            <Stop offset="1" stopColor={colors.cyan} stopOpacity="0.25" />
          </SvgLinearGradient>
        </Defs>

        {/* Light sources */}
        <Rect x={0} y={0} width={w} height={h} fill={url('cyan')} />
        <Rect x={0} y={0} width={w} height={h} fill={url('magenta')} />
        <Rect x={0} y={0} width={w} height={h} fill={url('indigo')} />
        <Rect x={0} y={0} width={w} height={h} fill={url('amber')} />

        {/* Distant ring rising from the horizon */}
        <Ellipse
          cx={vpX}
          cy={horizon}
          rx={Math.min(w * 0.34, 380)}
          ry={Math.min(w * 0.058, 66)}
          fill="none"
          stroke={colors.cyan}
          strokeOpacity={0.09}
          strokeWidth={1}
        />
        <Ellipse
          cx={vpX}
          cy={horizon}
          rx={Math.min(w * 0.23, 255)}
          ry={Math.min(w * 0.038, 44)}
          fill="none"
          stroke={colors.amber}
          strokeOpacity={0.07}
          strokeWidth={1}
        />

        {/* Perspective floor */}
        {rungs.map((rung, index) => (
          <Line
            key={`rung-${index}`}
            x1={0}
            y1={rung.y}
            x2={w}
            y2={rung.y}
            stroke={colors.cyan}
            strokeOpacity={rung.opacity}
            strokeWidth={1}
          />
        ))}
        {rails.map((rail, index) => (
          <Line
            key={`rail-${index}`}
            x1={vpX}
            y1={horizon}
            x2={rail.x}
            y2={h}
            stroke={url('railFade')}
            strokeOpacity={0.55}
            strokeWidth={1}
          />
        ))}

        {/* Horizon light bar */}
        <Rect x={0} y={horizon - 1} width={w} height={2} fill={url('horizonLine')} />
        <Rect x={0} y={horizon - 26} width={w} height={26} fill={colors.cyan} opacity={0.028} />
      </Svg>

      {/* Ground fades the grid out so foreground panels stay crisp. */}
      <LinearGradient
        colors={['rgba(6,7,12,0)', 'rgba(5,6,11,0.26)', 'rgba(4,5,10,0.7)']}
        locations={[0, 0.5, 1]}
        style={styles.bottomFade}
      />
      {/* Top scrim guards header readability. */}
      <LinearGradient
        colors={['rgba(6,7,12,0.6)', 'rgba(6,7,12,0)']}
        style={styles.topFade}
      />
    </View>
  );
}

export const Backdrop = React.memo(BackdropImpl);

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
    overflow: 'hidden',
  },
  bottomFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '46%',
  },
  topFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 140,
  },
});
