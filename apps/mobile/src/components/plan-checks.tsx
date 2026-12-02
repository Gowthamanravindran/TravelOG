import { type PlanCheck } from '@triposaur/core';
import { type, type TileFamily } from '@triposaur/ui';
import { useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useMutate, useShown } from '@/data/provider';
import { shortDate } from '@/lib/format';
import { applyStayFix, undoStayFix, type FixRecord } from '@/lib/plan-fix';
import { dismissCheck, nightsText, placeName, type Where } from '@/lib/where';
import { Icon, type IconName } from '@/ui/icon';
import { Body, Button, Card, Divider, IconTile, Strong } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/**
 * "Check your plan" (Plans 35, 37): gentle questions about gaps and clashes in the
 * bookings. Each question has a title, one line of detail, its actions as small
 * outlined pills, and a ✕ to dismiss it. Shown only when there is something to ask.
 *
 * Plan 104: on Overview, titled "Needs a look", with two more questions: a hotel booked in
 * another city from the plan ("Plan Kyoto instead", then Undo until you leave the tab), and a
 * stay you named there too (two places to sleep, never changed for you).
 */
export function PlanChecks({
  tripId,
  where,
  title = 'Check your plan',
}: {
  tripId: string;
  where: Where;
  title?: string;
}) {
  const t = useTheme();
  const router = useRouter();
  const mutate = useMutate();
  // The last "Plan … instead": what to undo, and the line shown in its place.
  const [fixed, setFixed] = useState<{ record: FixRecord; text: string; refused: boolean } | null>(
    null,
  );
  // Undo lasts while this tab is in view (Plan 104).
  const shown = useShown();
  useEffect(() => {
    if (!shown) setFixed(null);
  }, [shown]);
  if (!where.checks.length && !fixed) return null;
  const dismiss = (c: PlanCheck) => mutate((db) => dismissCheck(db, tripId, c.key));
  const name = (id: string | null) => placeName(where.places, id);
  const count = where.checks.length;

  return (
    <Card>
      {/* A small label, so each question's title leads (Plan 37). */}
      <Text style={[type.label, styles.eyebrow, { color: t.ink2 }]}>
        {title}
        {count ? ` · ${count} ${count === 1 ? 'question' : 'questions'}` : ''}
      </Text>
      {fixed ? (
        <View style={styles.undo}>
          {fixed.refused ? (
            <Body muted small>
              The plan changed since; undo is no longer possible.
            </Body>
          ) : (
            <>
              <Body small>{fixed.text}</Body>
              <Button
                label="Undo"
                icon="undo"
                variant="secondary"
                small
                onPress={() => {
                  const ok = mutate((db) => undoStayFix(db, fixed.record));
                  setFixed(ok ? null : { ...fixed, refused: true });
                }}
              />
            </>
          )}
        </View>
      ) : null}
      {where.checks.map((c, i) => (
        <View key={c.key} style={{ gap: 12 }}>
          {i > 0 ? <Divider /> : null}
          {c.kind === 'noStay' ? (
            <CheckItem
              icon="stay"
              family="clay"
              title={`No stay for ${nightsText(c.startDate, c.endDate)}`}
              line={`${name(c.placeId) ? `You'll probably be in ${name(c.placeId)}. ` : ''}Where will you sleep?`}
              onDismiss={() => dismiss(c)}
            >
              <Button
                label="Add stay"
                icon="add"
                variant="secondary"
                small
                onPress={() =>
                  router.push(
                    `/trip/${tripId}/booking?type=stay&start=${c.startDate}&end=${c.endDate}`,
                  )
                }
              />
              <Button
                label="I'm sorted"
                variant="secondary"
                small
                onPress={() =>
                  router.push(
                    `/trip/${tripId}/stop?kind=stay&start=${c.startDate}&end=${c.endDate}${
                      c.placeId ? `&placeId=${encodeURIComponent(c.placeId)}` : ''
                    }`,
                  )
                }
              />
            </CheckItem>
          ) : c.kind === 'arrivalMismatch' ? (
            <CheckItem
              icon="route"
              family="sea"
              title={`Landing in ${name(c.arrivePlaceId)}, sleeping in ${name(c.stayPlaceId)}`}
              line={`On ${shortDate(c.date)}. Is that right?`}
            >
              <Button
                label="That's right"
                icon="check"
                variant="secondary"
                small
                onPress={() => dismiss(c)}
              />
              <Button
                label="Open booking"
                variant="secondary"
                small
                onPress={() => router.push(`/trip/${tripId}/booking?bookingId=${c.bookingId}`)}
              />
            </CheckItem>
          ) : c.kind === 'stayElsewhere' ? (
            <CheckItem
              icon="stay"
              family="clay"
              title={`Hotel in ${name(c.bookedPlaceId)} on ${nightsText(c.startDate, c.endDate)}`}
              line={`Those days are planned in ${name(c.plannedPlaceId)}.`}
              onDismiss={() => dismiss(c)}
            >
              <Button
                label={`Plan ${name(c.bookedPlaceId)} instead`}
                icon="check"
                variant="secondary"
                small
                onPress={() =>
                  setFixed({
                    record: mutate((db) => applyStayFix(db, tripId, c)),
                    text: `Planned ${name(c.bookedPlaceId)} for ${nightsText(c.startDate, c.endDate)}`,
                    refused: false,
                  })
                }
              />
              <Button
                label="See booking"
                variant="secondary"
                small
                onPress={() => router.push(`/trip/${tripId}/booking?bookingId=${c.bookingId}`)}
              />
            </CheckItem>
          ) : c.kind === 'twoPlacesToSleep' ? (
            <CheckItem
              icon="stay"
              family="clay"
              title={`Two places to sleep on ${nightsText(c.startDate, c.endDate)}`}
              line={`${c.stopLabel} in ${name(c.stopPlaceId)} and a hotel in ${name(c.bookedPlaceId)}.`}
              onDismiss={() => dismiss(c)}
            >
              <Button
                label="Edit stay"
                variant="secondary"
                small
                onPress={() => router.push(`/trip/${tripId}/stop?stopId=${c.stopId}`)}
              />
              <Button
                label="See booking"
                variant="secondary"
                small
                onPress={() => router.push(`/trip/${tripId}/booking?bookingId=${c.bookingId}`)}
              />
            </CheckItem>
          ) : (
            <CheckItem
              icon="stay"
              family="clay"
              title={`Two stays on ${shortDate(c.date)}`}
              line="Is one of them cancelled?"
              onDismiss={() => dismiss(c)}
            >
              {c.sourceIds.slice(0, 2).map((id, n) => (
                <Button
                  key={id}
                  label={n === 0 ? 'Open first' : 'Open second'}
                  variant="secondary"
                  small
                  onPress={() => router.push(`/trip/${tripId}/booking?bookingId=${id}`)}
                />
              ))}
            </CheckItem>
          )}
        </View>
      ))}
    </Card>
  );
}

function CheckItem({
  icon,
  family,
  title,
  line,
  onDismiss,
  children,
}: {
  icon: IconName;
  family: TileFamily;
  title: string;
  line: string;
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.item}>
      <IconTile icon={icon} family={family} size={32} />
      <View style={styles.text}>
        <Strong>{title}</Strong>
        <Body muted small>
          {line}
        </Body>
        <View style={styles.actions}>{children}</View>
      </View>
      {onDismiss ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={onDismiss}
          hitSlop={10}
          style={({ pressed }) => [styles.close, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Icon name="close" size={18} color={t.ink2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { textTransform: 'uppercase', letterSpacing: 0.8 },
  undo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  text: { flex: 1, gap: 4 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  // 24 pt visible, 44 pt to tap with the hit slop.
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});
