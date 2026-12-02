import { addDays, nightsWithoutStay, type AutoItem } from '@triposaur/core';
import { getTrip } from '@triposaur/db';
import { type } from '@triposaur/ui';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useQuery } from '@/data/provider';
import { shortDate } from '@/lib/format';
import { useTripReadiness } from '@/lib/readiness';
import { useWhere } from '@/lib/where';
import { Icon } from '@/ui/icon';
import { Button, Card, Divider } from '@/ui/kit';
import { ProgressRing } from '@/ui/progress-ring';
import { useTheme } from '@/ui/theme';

/**
 * "Ready for the trip" on Overview (Plan 104): everything still to do, in one card. Each item
 * the app ticks itself has a line; an unfinished one has a button that goes straight to doing
 * it. Your own checklist is one line that opens it.
 */
export function ReadyCard({ tripId }: { tripId: string }) {
  const t = useTheme();
  const router = useRouter();
  const r = useTripReadiness(tripId);
  const where = useWhere(tripId);
  const trip = useQuery((db) => getTrip(db, tripId), [tripId]);
  if (!r || !trip) return null;
  const { done, total, next } = r.summary;

  // The first run of nights with nowhere to sleep, for "Add stay".
  const nights = where ? nightsWithoutStay(where.inputs, where.w) : [];
  let end = nights[0] ? addDays(nights[0], 1) : null;
  for (const n of nights.slice(1)) if (n === end) end = addDays(n, 1);
  const stayHref = nights[0]
    ? `/trip/${tripId}/booking?type=stay&start=${nights[0]}&end=${end}`
    : `/trip/${tripId}/booking?type=stay`;

  const action = (item: AutoItem): { label: string; name: string; go: () => void } => {
    switch (item.key) {
      case 'transport': {
        const day = item.missing === 'back' ? trip.endDate : trip.startDate;
        const href = `/trip/${tripId}/booking?type=flight${day ? `&start=${day}` : ''}`;
        return { label: 'Add', name: 'Add transport', go: () => router.push(href) };
      }
      case 'stays':
        return { label: 'Add stay', name: 'Add stay', go: () => router.push(stayHref) };
      case 'budget':
        return {
          label: 'Set',
          name: 'Set budget',
          go: () => router.navigate(`/trip/${tripId}/plan/budget`),
        };
      case 'plan':
        return {
          label: 'Plan',
          name: 'Plan the first stops',
          go: () => router.navigate(`/trip/${tripId}/plan`),
        };
    }
  };

  const mine = r.manual;
  const mineDone = mine.filter((m) => m.doneAt).length;
  const mineLine = mine.length
    ? `${mine
        .slice(0, 3)
        .map((m) => m.title)
        .join(', ')} · ${mineDone} of ${mine.length}`
    : 'Visa, tickets, packing: start your checklist';

  return (
    <Card>
      <View style={styles.head}>
        <ProgressRing done={done} total={total} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: t.ink }]}>Ready for the trip</Text>
          <Text style={[type.caption, { color: t.ink2 }]} numberOfLines={1}>
            {next
              ? `Next: ${next.title}${next.dueDate ? ` by ${shortDate(next.dueDate)}` : ''}`
              : 'All done'}
          </Text>
        </View>
      </View>
      {r.auto.map((item) => {
        const a = item.done ? null : action(item);
        return (
          <View key={item.key}>
            <Divider />
            <View style={styles.row}>
              <Icon
                name={item.done ? 'check' : 'circle'}
                size={18}
                color={item.done ? t.success : t.ink2}
              />
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: t.ink }]}>{item.title}</Text>
                <Text style={[type.caption, { color: t.ink2 }]}>{item.detail}</Text>
              </View>
              {a ? (
                <Button
                  label={a.label}
                  accessibilityLabel={a.name}
                  variant="secondary"
                  small
                  onPress={a.go}
                />
              ) : null}
            </View>
          </View>
        );
      })}
      <Divider />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Your checklist, ${mineDone} of ${mine.length} done`}
        onPress={() => router.push(`/trip/${tripId}/ready`)}
        style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Icon name="check" size={18} color={t.ink2} />
        <View style={{ flex: 1 }}>
          <Text style={[type.body, { color: t.ink }]}>Your checklist</Text>
          <Text style={[type.caption, { color: t.ink2 }]} numberOfLines={1}>
            {mineLine}
          </Text>
        </View>
        <Icon name="right" size={18} color={t.ink2} />
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
});
