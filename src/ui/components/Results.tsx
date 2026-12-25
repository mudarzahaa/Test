/**
 * The two result snapshots and the time advantage.
 *
 * Rounding is applied here only, through `core/format`; the values behind these
 * strings keep full double precision.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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

/** Snapshot A uses the timing amber; Snapshot B gets the cool cyan accent. */
const SNAPSHOT_ACCENTS = { A: colors.amber, B: colors.accent } as const;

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
      <LinearGradient
        colors={[withAlpha(colors.amber, 0.17), colors.surface, colors.surface]}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.advantage}
      >
        <View pointerEvents="none" style={styles.advantageRail} />
        <Text pointerEvents="none" style={styles.advantageWatermark}>
          TIME
        </Text>
        <Label>Time advantage</Label>
        <Text
          style={styles.advantageValue}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.55}
        >
          {race.isTie ? '0.00 s — TIE' : formatTime(race.timeAdvantageSeconds)}
        </Text>
        <Text style={styles.advantageNote}>
          {race.isTie
            ? 'Identical entered times: both cars run the same trajectory.'
            : `${race.cars[race.fasterCarId].spec.name} completes the interval first.`}
        </Text>
      </LinearGradient>

      <View style={[styles.snapshots, landscape && styles.snapshotsLandscape]}>
        <SnapshotCard
          snapshot={race.snapshotA}
          race={race}
          unit={unit}
          title="Snapshot A"
          subtitle="Faster car reaches the ending speed"
          accent={SNAPSHOT_ACCENTS.A}
          landscape={landscape}
        />
        <SnapshotCard
          snapshot={race.snapshotB}
          race={race}
          unit={unit}
          title="Snapshot B"
          subtitle="Slower car reaches the ending speed"
          accent={SNAPSHOT_ACCENTS.B}
          landscape={landscape}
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
  accent,
  landscape,
}: {
  snapshot: Snapshot;
  race: RaceResult;
  unit: SpeedUnit;
  title: string;
  subtitle: string;
  accent: string;
  landscape: boolean;
}): React.ReactElement {
  const leader = snapshot.leaderId ? race.cars[snapshot.leaderId].spec : null;
  const subject = race.cars[snapshot.subjectCarId].spec;

  return (
    <LinearGradient
      colors={[withAlpha(accent, 0.1), colors.surface, colors.surface]}
      locations={[0, 0.42, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.card, landscape && styles.cardLandscape]}
    >
      <View pointerEvents="none" style={[styles.cardRail, { backgroundColor: accent }]} />

      <View style={styles.cardHeader}>
        <View style={styles.cardTitleGroup}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardSubtitle}>{subtitle}</Text>
        </View>
        <View style={styles.timePill}>
          <Text style={styles.cardTime}>{formatTime(snapshot.atTimeSeconds)}</Text>
        </View>
      </View>

      <View style={styles.cardRows}>
        <View style={styles.row}>
          <View style={styles.rowLabel}>
            <Label style={styles.rowLabelText}>Leading</Label>
          </View>
          {leader ? (
            <View style={styles.leaderRow}>
              <View
                style={[
                  styles.dot,
                  {
                    backgroundColor: leader.color,
                    boxShadow: `0 0 8px ${withAlpha(leader.color, 0.85)}`,
                  },
                ]}
              />
              <Text
                style={[styles.rowValue, styles.leaderName, { color: leader.color }]}
                numberOfLines={1}
              >
                {leader.name}
              </Text>
            </View>
          ) : (
            <Text style={[styles.rowValue, styles.rowValueMuted]}>Level — tie</Text>
          )}
        </View>

        <View style={[styles.row, styles.rowDivider]}>
          <View style={styles.rowLabel}>
            <Label style={styles.rowLabelText}>Distance gap</Label>
          </View>
          <Text style={[styles.rowValue, styles.rowValueInline]}>
            {formatDistance(snapshot.gapMeters)}
          </Text>
        </View>

        <View style={[styles.row, styles.rowDivider]}>
          <View style={styles.rowLabel}>
            <Label style={styles.rowLabelText}>Gap in car lengths</Label>
          </View>
          <Text style={[styles.rowValue, styles.rowValueInline]}>
            {formatCarLengths(snapshot.gapCarLengths)}
            <Text style={styles.rowUnit}> × 4.7 m</Text>
          </Text>
        </View>

        <View style={[styles.row, styles.rowDivider]}>
          <View style={styles.rowLabel}>
            <Label style={styles.rowLabelText}>{`${subject.name} speed`}</Label>
          </View>
          <Text style={[styles.rowValue, styles.rowValueInline, { color: subject.color }]}>
            {formatSpeed(snapshot.subjectSpeedMs, unit)}
          </Text>
        </View>

        {snapshot.subjectSpeedExtrapolated && (
          <Text style={styles.extrapolatedNote}>
            Extrapolated beyond the ending speed at a fitted terminal acceleration.
          </Text>
        )}
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: spacing.md,
  },
  advantage: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: withAlpha(colors.amber, 0.3),
    padding: spacing.md,
    paddingLeft: spacing.lg,
    gap: 2,
    overflow: 'hidden',
  },
  advantageRail: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: colors.amber,
    boxShadow: `0 0 16px ${withAlpha(colors.amber, 0.7)}`,
  },
  advantageWatermark: {
    ...type.title,
    position: 'absolute',
    right: 14,
    top: -18,
    fontSize: 122,
    lineHeight: 130,
    letterSpacing: 6,
    color: colors.amber,
    opacity: 0.055,
  },
  advantageValue: {
    ...type.readout,
    fontSize: 44,
    lineHeight: 50,
    color: colors.amber,
    letterSpacing: -0.5,
    textShadowColor: withAlpha(colors.amber, 0.4),
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 18,
    marginTop: 2,
  },
  advantageNote: {
    ...type.caption,
    color: colors.textMuted,
    lineHeight: 17,
    marginTop: 2,
  },
  snapshots: {
    gap: spacing.md,
  },
  snapshotsLandscape: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    paddingTop: spacing.md + 2,
    gap: spacing.sm,
    overflow: 'hidden',
  },
  cardLandscape: {
    flex: 1,
    minWidth: 0,
  },
  cardRail: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    opacity: 0.9,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitleGroup: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    ...type.title,
    fontSize: 15,
    lineHeight: 20,
    color: colors.text,
    letterSpacing: 0.3,
  },
  cardSubtitle: {
    ...type.caption,
    color: colors.textMuted,
  },
  timePill: {
    borderWidth: 1,
    borderColor: withAlpha(colors.amber, 0.35),
    backgroundColor: withAlpha(colors.amber, 0.08),
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  cardTime: {
    ...type.readoutSmall,
    fontSize: 14,
    lineHeight: 18,
    color: colors.amber,
  },
  cardRows: {
    gap: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: 7,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  rowLabel: {
    flexShrink: 1,
  },
  rowLabelText: {
    marginBottom: 0,
  },
  rowValue: {
    ...type.value,
    color: colors.text,
  },
  rowValueInline: {
    flexShrink: 0,
    textAlign: 'right',
  },
  rowValueMuted: {
    color: colors.textMuted,
  },
  rowUnit: {
    ...type.caption,
    color: colors.textDim,
  },
  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
    flexShrink: 1,
    minWidth: 0,
  },
  leaderName: {
    flexShrink: 1,
    textAlign: 'right',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  extrapolatedNote: {
    ...type.micro,
    color: colors.amber,
    lineHeight: 14,
    marginTop: spacing.xs,
    borderLeftWidth: 2,
    borderLeftColor: withAlpha(colors.amber, 0.55),
    paddingLeft: spacing.sm,
  },
  footer: {
    gap: spacing.xs,
    paddingTop: spacing.md,
    marginTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  footerNote: {
    ...type.caption,
    color: colors.textDim,
    lineHeight: 17,
  },
  footerWarn: {
    ...type.caption,
    color: colors.amber,
    lineHeight: 17,
    borderLeftWidth: 2,
    borderLeftColor: withAlpha(colors.amber, 0.55),
    paddingLeft: spacing.sm,
  },
});
