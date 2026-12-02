import { getTrip, listMembers } from '@triposaur/db';
import { daysUntilStart, tripDayNumber, tripState } from '@triposaur/core';
import { font, type } from '@triposaur/ui';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { InsetView } from '@/ui/inset-view';

import { useQuery } from '@/data/provider';
import { dateRange } from '@/lib/format';
import { tripArt, tripIcon, tripIconFamily } from '@/lib/labels';
import { Art, ArtBackdrop } from '@/ui/art';
import { RemoteImage } from '@/ui/remote-image';
import { useTripCover } from '@/lib/trip-cover';
import { useTripId } from '@/lib/use-trip-id';
import { Icon, type IconName } from '@/ui/icon';
import { useMode, useTheme } from '@/ui/theme';

/**
 * Trip hero header for Plan and Trip mode (Plan 18): round back and more
 * buttons, a large trip icon tile, title, place and dates, and status chips
 * (countdown or day of trip, people). Switches between Plan and Trip mode.
 */
export function TripHeader() {
  const t = useTheme();
  const id = useTripId();
  const trip = useQuery((db) => getTrip(db, id), [id]);
  const cover = useTripCover(trip, 76);
  if (!trip) return null;

  const subtitle = tripSubtitle(trip);
  // Sunset draws the header on a band of the mode tint; chips and the tile then sit on the card colour.
  const ground = t.band ?? t.bg;
  const icon = tripIcon(trip.emoji);

  return (
    <InsetView
      edges={['top']}
      testID="trip-header"
      style={{
        backgroundColor: ground,
        borderBottomLeftRadius: t.band ? 26 : 0,
        borderBottomRightRadius: t.band ? 26 : 0,
      }}
    >
      <View
        style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: t.band ? 18 : 12, gap: 12 }}
      >
        <TripHeaderButtons tripId={id} />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {/* The trip's destination photo over its 3D object (Plans 52, 53). */}
          <RemoteImage
            uri={cover.uri}
            blurhash={cover.photo?.blurhash}
            priority="high"
            accessibilityLabel={cover.photo ? `Photo by ${cover.photo.credit}` : undefined}
            style={{ width: 76, height: 76, borderRadius: 24 }}
            fallback={
              <ArtBackdrop
                family={tripIconFamily(icon)}
                style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
              >
                <Art name={tripArt(icon)} size={64} float />
              </ArtBackdrop>
            }
          />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.display, { color: t.ink }]} numberOfLines={1}>
              {trip.title}
            </Text>
            {subtitle ? (
              <Text style={[type.body, { color: t.ink2 }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>

        <TripChips tripId={id} />
      </View>
    </InsetView>
  );
}

/** "Osaka, Tokyo · 10 Dec – 13 Dec". */
export function tripSubtitle(trip: {
  destination: string | null;
  startDate: string | null;
  endDate: string | null;
}): string {
  return [trip.destination, trip.startDate ? dateRange(trip.startDate, trip.endDate) : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The header's round buttons: back to the trips, switching mode, Documents and the trip's
 * settings. On a photo (Overview, Plan 104) they sit on the dark band colour.
 */
export function TripHeaderButtons({
  tripId,
  onPhoto = false,
}: {
  tripId: string;
  onPhoto?: boolean;
}) {
  const t = useTheme();
  const mode = useMode();
  const router = useRouter();
  const trip = useQuery((db) => getTrip(db, tripId), [tripId]);
  if (!trip) return null;
  const state = tripState(trip);
  const id = tripId;

  const roundButton = (icon: IconName, label: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: onPhoto ? t.scrim : t.surface,
        borderWidth: t.band || onPhoto ? 0 : 1,
        borderColor: t.line,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={20} color={onPhoto ? t.onScrim : t.ink} />
    </Pressable>
  );

  const switchTo =
    mode === 'plan' && state === 'live'
      ? { label: 'Open trip mode', icon: 'today' as IconName, href: `/trip/${id}/live` as const }
      : mode === 'trip'
        ? {
            label: 'Edit the plan',
            icon: 'itinerary' as IconName,
            href: `/trip/${id}/plan` as const,
          }
        : null;

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {/* Back to the Trips screen already there: navigate would push a second one on top,
          with a second globe (Plan 90). */}
      {roundButton('back', mode === 'trip' ? 'Exit trip mode' : 'Back to trips', () =>
        router.dismissTo('/'),
      )}
      <View style={{ flex: 1 }} />
      {switchTo ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={switchTo.label}
          onPress={() => router.replace(switchTo.href)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 14,
            height: 40,
            borderRadius: 20,
            backgroundColor: t.accent,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Icon name={switchTo.icon} size={18} color={t.onAccent} />
          <Text style={[type.label, { color: t.onAccent }]}>{switchTo.label}</Text>
        </Pressable>
      ) : null}
      {/* Tickets one tap away (Plan 40): Bookings → Documents, or its own page in Trip mode. */}
      {roundButton('document', 'Documents', () =>
        mode === 'trip'
          ? router.push(`/trip/${id}/documents?mode=trip`)
          : router.navigate(`/trip/${id}/plan/bookings?view=documents`),
      )}
      {roundButton('more', 'Trip settings', () => router.push(`/trip/${id}/edit`))}
    </View>
  );
}

/** The trip's status chips: when (countdown or day of trip), people and currency. */
export function TripChips({ tripId }: { tripId: string }) {
  const t = useTheme();
  const trip = useQuery((db) => getTrip(db, tripId), [tripId]);
  const people = useQuery((db) => listMembers(db, tripId).length, [tripId]);
  if (!trip) return null;
  const state = tripState(trip);
  const day = tripDayNumber(trip);
  const until = daysUntilStart(trip);
  const status: { icon: IconName; text: string } =
    state === 'live' && day
      ? { icon: 'today', text: `Day ${day.day} of ${day.of}` }
      : state === 'upcoming' && until != null
        ? { icon: 'dates', text: until === 1 ? 'Tomorrow' : `In ${until} days` }
        : state === 'planning'
          ? { icon: 'edit', text: 'Planning · dates not set' }
          : { icon: 'check', text: 'Completed' };
  const chipBg = t.band ? t.surface : t.surface2;

  const chip = (icon: IconName, text: string, strong = false) => (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        backgroundColor: strong && !t.band ? t.accentSoft : chipBg,
      }}
    >
      <Icon name={icon} size={14} color={strong ? t.accent : t.ink2} />
      <Text style={[type.caption, { color: strong ? t.accent : t.ink2, ...font('text', 600) }]}>
        {text}
      </Text>
    </View>
  );

  return (
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      {chip(status.icon, status.text, true)}
      {chip('people', `${people} ${people === 1 ? 'person' : 'people'}`)}
      {chip('budget', trip.currency)}
    </View>
  );
}
