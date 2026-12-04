import { spacing } from '@triposaur/ui';
import { Pressable, View } from 'react-native';

import { useSyncStatus } from '@/data/sync';
import { Body } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const LABELS: Record<string, string> = {
  trips: 'a trip',
  trip_members: 'a member',
  plan_variants: 'a plan',
  itinerary_items: 'a plan stop',
  polls: 'a poll',
  poll_options: 'a poll option',
  votes: 'a vote',
  budgets: 'a budget',
  expenses: 'an expense',
  expense_splits: 'an expense split',
  settlements: 'a payment',
  bookings: 'a booking',
  attachments: 'a document',
  photos: 'a photo',
  check_ins: 'a check-in',
  studio_projects: 'a Studio post',
  trip_stops: 'a stop',
  saved_places: 'a saved place',
  checklist_items: 'a checklist item',
};

/**
 * What sync wants the person to know (Plan 106), or nothing when all is well: an app too old to
 * sync, a change the server refused and put back, changes waiting for a connection, or a new
 * phone that hasn't got its trips yet.
 */
export function SyncNote() {
  const t = useTheme();
  const s = useSyncStatus();
  const lines: string[] = [];
  if (s.tooOld) lines.push('Update Triposaur to keep syncing');
  const first = s.rejected[0];
  if (first) {
    lines.push(
      `Couldn't save a change to ${LABELS[first.table] ?? 'a trip'}. It's back to how it was.`,
    );
  }
  if (!s.tooOld && s.failed) {
    lines.push(
      `Sync isn't working right now${s.pending ? ` · ${s.pending} ${s.pending === 1 ? 'change' : 'changes'} waiting` : ''}`,
    );
  }
  if (!s.tooOld && s.offline && s.pending > 0) {
    lines.push(`Will sync when you're online${s.pending > 1 ? ` · ${s.pending} changes` : ''}`);
  }
  if (!s.tooOld && s.offline && s.neverSynced) {
    lines.push("Your trips will appear once you're online.");
  }
  // Development builds also show why (Plan 106), to fix the setup.
  if (__DEV__ && s.error && lines.length) lines.push(s.error);
  if (!lines.length) return null;
  return (
    <Pressable
      accessibilityRole={first ? 'button' : undefined}
      accessibilityHint={first ? 'Dismisses the message' : undefined}
      onPress={first ? s.dismissRejected : undefined}
      style={{
        backgroundColor: t.surface2,
        borderRadius: 12,
        padding: spacing.md,
        gap: spacing.xs,
      }}
    >
      {lines.map((line) => (
        <View key={line}>
          <Body small>{line}</Body>
        </View>
      ))}
    </Pressable>
  );
}
