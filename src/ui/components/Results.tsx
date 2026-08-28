/**
 * The two result snapshots and the time advantage.
 *
 * Rounding is applied here only, through `core/format`; the values behind these
 * strings keep full double precision.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RaceResult, Snapshot } from '../../core/physics/race';
import type { SpeedUnit } from '../../core/types';
import {
  formatCarLengths,
  formatDistance,
  formatSpeed,
  formatTime,
} from '../../core/format';
import { colors, radius, spacing, type } from '../theme';
import { Chip, Label } from './Primitives';

interface Props {
  race: RaceResult;
  unit: SpeedUnit;
  landscape: boolean;
}

export function Results({ race, unit, landscape }: Props): React.ReactElement {
  const provenance = race.cars.A.provenance;
  const worstStatus =
    provenance.status === 'measured' && race.cars.B.provenance.status === 'measured'
      ? 'measured'
      : provenance.status === 'provisional' || race.cars.B.provenance.status === 'provisional'
        ? 'provisional'
        : 'interpolated';

  return (
    <View style={styles.root}>
      <View style={styles.advantage}>
        <Label>Time advantage</Label>
        <Text style={styles.advantageValue}>
          {race.isTie ? '0.00 s — TIE' : formatTime(race.timeAdvantageSeconds)}
        </Text>
        <Text style={styles.advantageNote}>
          {race.isTie
            ? 'Identical entered times: both cars run the same trajectory.'
            : `${race.cars[race.fasterCarId].spec.name} completes the interval first.`}
        </Text>
      </View>

      <View style={[styles.snapshots, landscape && styles.snapshotsLandscape]}>
        <SnapshotCard
          snapshot={race.snapshotA}
          race={race}
          unit={unit}
          title="Snapshot A"
          subtitle="Faster car reaches the ending speed"
        />
        <SnapshotCard
          snapshot={race.snapshotB}
          race={race}
          unit={unit}
          title="Snapshot B"
          subtitle="Slower car reaches the ending speed"
        />
      </View>

      <View style={styles.footer}>
        <Chip
          text={`REFERENCE DATA: ${worstStatus.toUpperCase()}`}
          tone={worstStatus === 'measured' ? 'ok' : 'warning'}
        />
        <Text style={styles.footerNote}>{provenance.summary}</Text>
        {worstStatus === 'provisional' && (
          <Text style={styles.footerWarn}>
            These curves come from a physics model, not from Dragy measurements. Gaps are
            shape-plausible, not measured. See docs/PROVENANCE.md.
          </Text>
        )}
        {provenance.windowExtrapolated && (
          <Text style={styles.footerWarn}>
            The requested speed window sits outside both reference windows; the curve shape is
            being used beyond the speeds it was curated for.
          </Text>
        )}
        {race.extrapolationUnreliable && (
          <Text style={styles.footerWarn}>
            The faster car is extrapolated for {formatTime(race.extrapolationSeconds)} past its own
            interval at a constant terminal acceleration. Over an interval this long that
            assumption overstates the real speed and gap.
          </Text>
        )}
      </View>
    </View>
  );
}

function SnapshotCard({
  snapshot,
  race,
  unit,
  title,
  subtitle,
}: {
  snapshot: Snapshot;
  race: RaceResult;
  unit: SpeedUnit;
  title: string;
  subtitle: string;
}): React.ReactElement {
  const leader = snapshot.leaderId ? race.cars[snapshot.leaderId].spec : null;
  const subject = race.cars[snapshot.subjectCarId].spec;

  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardTime}>{formatTime(snapshot.atTimeSeconds)}</Text>
      </View>
      <Text style={styles.cardSubtitle}>{subtitle}</Text>

      <View style={styles.row}>
        <Label>Leading</Label>
        {leader ? (
          <View style={styles.leaderRow}>
            <View style={[styles.dot, { backgroundColor: leader.color }]} />
            <Text style={[styles.rowValue, { color: leader.color }]} numberOfLines={1}>
              {leader.name}
            </Text>
          </View>
        ) : (
          <Text style={styles.rowValueMuted}>Level — tie</Text>
        )}
      </View>

      <View style={styles.row}>
        <Label>Distance gap</Label>
        <Text style={styles.rowValue}>{formatDistance(snapshot.gapMeters)}</Text>
      </View>

      <View style={styles.row}>
        <Label>Gap in car lengths</Label>
        <Text style={styles.rowValue}>
          {formatCarLengths(snapshot.gapCarLengths)}
          <Text style={styles.rowUnit}> × 4.7 m</Text>
        </Text>
      </View>

      <View style={styles.row}>
        <Label>{`${subject.name} speed`}</Label>
        <Text style={[styles.rowValue, { color: subject.color }]}>
          {formatSpeed(snapshot.subjectSpeedMs, unit)}
        </Text>
        {snapshot.subjectSpeedExtrapolated && (
          <Text style={styles.extrapolatedNote}>
            Extrapolated beyond the ending speed at a fitted terminal acceleration.
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  advantage: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 3,
    borderLeftColor: colors.amber,
    padding: spacing.md,
  },
  advantageValue: {
    ...type.readout,
    color: colors.text,
  },
  advantageNote: {
    ...type.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  snapshots: {
    gap: spacing.md,
  },
  snapshotsLandscape: {
    flexDirection: 'row',
  },
  card: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  cardTitle: {
    ...type.body,
    fontWeight: '700',
    color: colors.text,
  },
  cardTime: {
    ...type.value,
    color: colors.amber,
  },
  cardSubtitle: {
    ...type.caption,
    color: colors.textMuted,
  },
  row: {
    gap: 2,
  },
  rowValue: {
    ...type.value,
    color: colors.text,
    fontWeight: '600',
  },
  rowValueMuted: {
    ...type.value,
    color: colors.textMuted,
  },
  rowUnit: {
    ...type.caption,
    color: colors.textDim,
  },
  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  extrapolatedNote: {
    ...type.micro,
    color: colors.amber,
    marginTop: 2,
  },
  footer: {
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  footerNote: {
    ...type.caption,
    color: colors.textDim,
  },
  footerWarn: {
    ...type.caption,
    color: colors.amber,
  },
});
