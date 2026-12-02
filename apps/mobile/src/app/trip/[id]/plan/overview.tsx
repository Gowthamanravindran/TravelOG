import { spacing } from '@triposaur/ui';
import { ScrollView, View } from 'react-native';

import { OverviewHero } from '@/components/overview-hero';
import { PlanChecks } from '@/components/plan-checks';
import { PollsCard } from '@/components/polls-card';
import { ReadyCard } from '@/components/ready-card';
import { useTripId } from '@/lib/use-trip-id';
import { useWhere } from '@/lib/where';
import { useTheme } from '@/ui/theme';

/**
 * Overview (Plan 104): is everything for this trip done? The trip over its photo, Ready for
 * the trip with a button on every unfinished line, the questions where the bookings and the
 * plan disagree, and polls on a group trip. Trips still to come open here.
 */
export default function OverviewTab() {
  const t = useTheme();
  const id = useTripId();
  const where = useWhere(id);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.bg }}>
      <OverviewHero tripId={id} />
      <View style={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl }}>
        <ReadyCard tripId={id} />
        {where ? <PlanChecks tripId={id} where={where} title="Needs a look" /> : null}
        <PollsCard tripId={id} />
      </View>
    </ScrollView>
  );
}
