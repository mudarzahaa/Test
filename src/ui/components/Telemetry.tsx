/**
 * Live telemetry strip shown during playback.
 *
 * Deliberately limited to the four things the spec asks for - each car's speed,
 * who is leading, the live gap in metres, and the live lead in car lengths.
 * No tachometers, no g-meters, no progress bars.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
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

export function Telemetry({ state, carA, carB, unit, landscape }: Props): React.ReactElement {
  const leader = state.leaderId === 'A' ? carA : state.leaderId === 'B' ? carB : null;

  return (
    <View style={[styles.root, landscape && styles.rootLandscape]}>
      <View style={styles.speeds}>
        <SpeedCell
          car={carA}
          speedMs={state.cars.A.speedMs}
          unit={unit}
          extrapolated={state.cars.A.extrapolated}
          leading={state.leaderId === 'A'}
        />
        <SpeedCell
          car={carB}
          speedMs={state.cars.B.speedMs}
          unit={unit}
          extrapolated={state.cars.B.extrapolated}
          leading={state.leaderId === 'B'}
        />
      </View>

      <View style={styles.gapBlock}>
        <Readout
          label="Gap"
          value={formatDistance(state.gapMeters)}
          size="md"
          color={colors.text}
        />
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
            <View style={styles.leaderChip}>
              <View style={[styles.leaderDot, { backgroundColor: leader.color }]} />
              <Text style={[styles.leaderName, { color: leader.color }]} numberOfLines={1}>
                {leader.name}
              </Text>
            </View>
          ) : (
            <Text style={styles.leaderTie}>LEVEL</Text>
          )}
        </View>
      </View>
    </View>
  );
}

function SpeedCell({
  car,
  speedMs,
  unit,
  extrapolated,
  leading,
}: {
  car: CarSpec;
  speedMs: number;
  unit: SpeedUnit;
  extrapolated: boolean;
  leading: boolean;
}): React.ReactElement {
  return (
    <View
      style={[styles.speedCell, leading && { borderColor: car.color }]}
      accessibilityLabel={`${car.name} ${formatSpeed(speedMs, unit)}${extrapolated ? ', extrapolated' : ''}`}
    >
      <View style={styles.speedHeader}>
        <View style={[styles.dot, { backgroundColor: car.color }]} />
        <Text style={styles.carName} numberOfLines={1}>
          {car.name}
        </Text>
      </View>
      <Text
        style={[styles.speedValue, { color: car.color }]}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
      >
        {formatSpeed(speedMs, unit, false)}
      </Text>
      <Text style={styles.speedUnit}>
        {UNIT_LABEL[unit]}
        {extrapolated ? '  · EXTRAPOLATED' : ''}
      </Text>
    </View>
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
    flex: 1,
  },
  speedCell: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    minWidth: 0,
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
    ...type.micro,
    color: colors.textMuted,
    flexShrink: 1,
  },
  speedValue: {
    ...type.readout,
  },
  speedUnit: {
    ...type.micro,
    color: colors.textDim,
  },
  gapBlock: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    justifyContent: 'space-between',
    minWidth: 150,
  },
  leaderRow: {
    gap: 2,
  },
  leaderLabel: {
    ...type.label,
    color: colors.textMuted,
  },
  leaderChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  leaderDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  leaderName: {
    ...type.value,
    fontWeight: '700',
    flexShrink: 1,
  },
  leaderTie: {
    ...type.value,
    color: colors.textMuted,
  },
});
