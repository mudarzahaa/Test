/**
 * Live telemetry strip shown during playback.
 *
 * Deliberately limited to the four things the spec asks for - each car's speed,
 * who is leading, the live gap in metres, and the live lead in car lengths.
 * No tachometers, no g-meters, no progress bars.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { RaceState } from '../../core/physics/race';
import type { CarSpec, SpeedUnit } from '../../core/types';
import { formatCarLengths, formatDistance, formatSpeed, UNIT_LABEL } from '../../core/format';
import { colors, radius, spacing, type } from '../theme';
import { Readout } from './Primitives';

interface Props {
  state: RaceState;
  carA: CarSpec;
  carB: CarSpec;
  unit: SpeedUnit;
  /** Stack vertically in portrait, spread horizontally in landscape. */
  landscape: boolean;
}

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

export function Telemetry({ state, carA, carB, unit, landscape }: Props): React.ReactElement {
  const leader = state.leaderId === 'A' ? carA : state.leaderId === 'B' ? carB : null;

  return (
    <View style={[styles.root, landscape && styles.rootLandscape]}>
      <View style={[styles.speeds, landscape && styles.speedsLandscape]}>
        <SpeedCell
          car={carA}
          speedMs={state.cars.A.speedMs}
          unit={unit}
          extrapolated={state.cars.A.extrapolated}
          leading={state.leaderId === 'A'}
          landscape={landscape}
        />
        <SpeedCell
          car={carB}
          speedMs={state.cars.B.speedMs}
          unit={unit}
          extrapolated={state.cars.B.extrapolated}
          leading={state.leaderId === 'B'}
          landscape={landscape}
        />
      </View>

      <LinearGradient
        colors={[withAlpha(colors.amber, 0.12), colors.surface, colors.surface]}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={[styles.gapBlock, landscape && styles.gapBlockLandscape]}
      >
        <View pointerEvents="none" style={styles.gapRail} />
        <Readout
          label="Gap"
          value={formatDistance(state.gapMeters)}
          size="lg"
          color={colors.text}
        />
        <View style={styles.gapDivider} />
        <Readout
          label="Car lengths"
          value={formatCarLengths(state.gapCarLengths)}
          unit="× 4.7 m"
          size="md"
          color={colors.textMuted}
        />
        <View style={styles.leaderRow}>
          <Text style={styles.leaderLabel}>LEADING</Text>
          {leader ? (
            <View
              style={[
                styles.leaderChip,
                {
                  borderColor: withAlpha(leader.color, 0.55),
                  backgroundColor: withAlpha(leader.color, 0.12),
                },
              ]}
            >
              <View
                style={[
                  styles.leaderDot,
                  {
                    backgroundColor: leader.color,
                    boxShadow: `0 0 8px ${withAlpha(leader.color, 0.85)}`,
                  },
                ]}
              />
              <Text style={[styles.leaderName, { color: leader.color }]} numberOfLines={1}>
                {leader.name}
              </Text>
            </View>
          ) : (
            <Text style={styles.leaderTie}>LEVEL</Text>
          )}
        </View>
      </LinearGradient>
    </View>
  );
}

function SpeedCell({
  car,
  speedMs,
  unit,
  extrapolated,
  leading,
  landscape,
}: {
  car: CarSpec;
  speedMs: number;
  unit: SpeedUnit;
  extrapolated: boolean;
  leading: boolean;
  landscape: boolean;
}): React.ReactElement {
  return (
    <LinearGradient
      colors={[withAlpha(car.color, 0.22), withAlpha(car.color, 0.06), colors.surface]}
      locations={[0, 0.55, 1]}
      start={{ x: 0.5, y: 0 }}
      end={{ x: 0.5, y: 1 }}
      style={[
        styles.speedCell,
        leading && {
          borderColor: withAlpha(car.color, 0.8),
          boxShadow: `0 0 26px ${withAlpha(car.color, 0.2)}`,
        },
      ]}
      accessibilityLabel={`${car.name} ${formatSpeed(speedMs, unit)}${extrapolated ? ', extrapolated' : ''}`}
    >
      <View
        pointerEvents="none"
        style={[
          styles.speedRail,
          { backgroundColor: car.color, boxShadow: `0 0 12px ${withAlpha(car.color, 0.75)}` },
        ]}
      />
      <View style={styles.speedHeader}>
        <View
          style={[
            styles.dot,
            { backgroundColor: car.color, boxShadow: `0 0 8px ${withAlpha(car.color, 0.85)}` },
          ]}
        />
        <Text style={styles.carName} numberOfLines={1}>
          {car.name}
        </Text>
        {leading && (
          <View
            style={[
              styles.leaderTag,
              {
                borderColor: withAlpha(car.color, 0.6),
                backgroundColor: withAlpha(car.color, 0.14),
              },
            ]}
          >
            <Text style={[styles.leaderTagText, { color: car.color }]}>LEADER</Text>
          </View>
        )}
      </View>
      <View style={[styles.speedBody, landscape && styles.speedBodyLandscape]}>
        <Text
          style={[
            type.readout,
            styles.speedValue,
            { color: car.color, textShadowColor: withAlpha(car.color, 0.45) },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
        >
          {formatSpeed(speedMs, unit, false)}
        </Text>
        <Text
          style={styles.speedUnit}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {UNIT_LABEL[unit]}
          {extrapolated ? '  ·  ' : ''}
          {extrapolated ? <Text style={styles.extrapolatedText}>EXTRAPOLATED</Text> : null}
        </Text>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  rootLandscape: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  speeds: {
    flexDirection: 'row',
    gap: spacing.sm,
    minWidth: 0,
  },
  speedsLandscape: {
    flex: 1,
  },
  speedCell: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    paddingTop: spacing.md + 2,
    overflow: 'hidden',
  },
  speedRail: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    opacity: 0.95,
  },
  speedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  carName: {
    ...type.label,
    color: colors.textMuted,
    flexShrink: 1,
    letterSpacing: 0.8,
  },
  leaderTag: {
    marginLeft: 'auto',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  leaderTagText: {
    ...type.micro,
    fontSize: 9,
    letterSpacing: 1,
  },
  speedBody: {},
  speedBodyLandscape: {
    flex: 1,
    justifyContent: 'center',
  },
  speedValue: {
    fontSize: 36,
    lineHeight: 42,
    letterSpacing: -1,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 14,
  },
  speedUnit: {
    ...type.micro,
    color: colors.textDim,
    letterSpacing: 0.8,
  },
  extrapolatedText: {
    color: colors.amber,
  },
  gapBlock: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    paddingTop: spacing.md + 2,
    gap: spacing.sm,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  gapBlockLandscape: {
    width: 236,
  },
  gapRail: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: colors.amber,
    opacity: 0.8,
  },
  gapDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  leaderLabel: {
    ...type.label,
    color: colors.textMuted,
  },
  leaderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 1,
    minWidth: 0,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  leaderDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  leaderName: {
    ...type.readoutSmall,
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: 0,
    flexShrink: 1,
  },
  leaderTie: {
    ...type.value,
    color: colors.textMuted,
    letterSpacing: 1.5,
  },
});
