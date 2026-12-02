import { listMembers, myMember, pollsWaiting } from '@triposaur/db';
import { type } from '@triposaur/ui';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import { useQuery } from '@/data/provider';
import { Icon } from '@/ui/icon';
import { Card } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

/**
 * Polls on Overview (Plan 104), in place of a sixth tab: how many are waiting for your vote,
 * and the way to them. Only on a group trip; alone there is no one to vote with.
 */
export function PollsCard({ tripId }: { tripId: string }) {
  const t = useTheme();
  const router = useRouter();
  const counts = useQuery(
    (db) =>
      listMembers(db, tripId).length > 1
        ? pollsWaiting(db, tripId, myMember(db, tripId)?.id ?? null)
        : null,
    [tripId],
  );
  if (!counts) return null;
  const { open, waiting } = counts;
  const line =
    waiting > 0
      ? `${waiting} ${waiting === 1 ? 'poll' : 'polls'} waiting for your vote`
      : open > 0
        ? `${open} open ${open === 1 ? 'poll' : 'polls'}`
        : 'Start a poll';
  return (
    <Card
      accessibilityLabel={`Polls, ${line}`}
      onPress={() => router.navigate(`/trip/${tripId}/plan/polls`)}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name="polls" size={22} color={t.ink} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: t.ink }]}>Polls</Text>
          <Text style={[type.caption, { color: t.ink2 }]}>{line}</Text>
        </View>
        <Icon name="right" size={18} color={t.ink2} />
      </View>
    </Card>
  );
}
