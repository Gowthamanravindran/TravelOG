import { Tabs } from 'expo-router/tabs';

import { TripHeader } from '@/components/trip-header';
import { PLAN_TABS } from '@/lib/plan-tabs';
import { ModeTabBar } from '@/ui/tab-bar';
import { ModeProvider } from '@/ui/theme';

const BAR = PLAN_TABS.filter((t) => !t.hidden);

/**
 * Plan mode: Overview · Itinerary · Bookings · Budget · Memories (Plan 104). Overview draws its
 * own header over the trip's photo; the others share the trip header. Polls is reached from
 * its card on Overview.
 */
export default function PlanLayout() {
  return (
    <ModeProvider mode="plan">
      <Tabs
        screenOptions={{
          // Switching tabs cross-fades; the first tab shows at once (Plan 36).
          animation: 'fade',
          header: () => (
            <ModeProvider mode="plan">
              <TripHeader />
            </ModeProvider>
          ),
        }}
        tabBar={(props) => (
          <ModeProvider mode="plan">
            <ModeTabBar {...props} tabs={BAR} />
          </ModeProvider>
        )}
      >
        {PLAN_TABS.map((t) => (
          <Tabs.Screen
            key={t.name}
            name={t.name}
            // A hidden tab stays a route: the bar above draws only BAR. (`href: null` would also
            // make it unreachable: in this Expo Router it redirects away.)
            options={{
              title: t.label,
              ...(t.name === 'overview' ? { header: () => null } : {}),
            }}
          />
        ))}
      </Tabs>
    </ModeProvider>
  );
}
