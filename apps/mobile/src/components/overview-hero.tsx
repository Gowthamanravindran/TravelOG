import { getTrip } from '@triposaur/db';
import { type } from '@triposaur/ui';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useQuery, useShown } from '@/data/provider';
import { tripArt, tripIcon, tripIconFamily } from '@/lib/labels';
import { useTripCover } from '@/lib/trip-cover';
import { Art, ArtBackdrop } from '@/ui/art';
import { RemoteImage } from '@/ui/remote-image';
import { useTheme } from '@/ui/theme';

import { TripChips, TripHeaderButtons, tripSubtitle } from './trip-header';

/**
 * Overview's header (Plan 104): the trip's photo across the top third of the screen, the
 * header's round buttons over it, and the trip's name, places and dates on a dark band at its
 * foot, readable over any photo. The status chips sit below. Without a photo, the trip's 3D
 * object, as everywhere else.
 */
export function OverviewHero({ tripId }: { tripId: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const trip = useQuery((db) => getTrip(db, tripId), [tripId]);
  const cover = useTripCover(trip, width);
  // The photo runs under the clock and battery; keep them light while Overview is in view.
  const shown = useShown();
  if (!trip) return null;
  const tall = Math.max(240, Math.round(height / 3)) + insets.top;
  const icon = tripIcon(trip.emoji);
  const subtitle = tripSubtitle(trip);

  return (
    <View testID="overview-hero">
      {shown ? <StatusBar style="light" /> : null}
      <View style={{ height: tall }}>
        <RemoteImage
          uri={cover.uri}
          blurhash={cover.photo?.blurhash}
          priority="high"
          accessibilityLabel={cover.photo ? `Photo by ${cover.photo.credit}` : undefined}
          style={StyleSheet.absoluteFill}
          fallback={
            <ArtBackdrop
              family={tripIconFamily(icon)}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <Art name={tripArt(icon)} size={120} float />
            </ArtBackdrop>
          }
        />
        <View style={[styles.buttons, { top: insets.top + 6 }]}>
          <TripHeaderButtons tripId={tripId} onPhoto />
        </View>
        <View style={[styles.band, { backgroundColor: t.scrim }]}>
          <Text style={[type.display, { color: t.onScrim }]} numberOfLines={2}>
            {trip.title}
          </Text>
          {subtitle ? (
            <Text style={[type.body, { color: t.onScrim2 }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          {cover.photo ? (
            <Text style={[type.caption, { color: t.onScrim2 }]} numberOfLines={1}>
              Photo: {cover.photo.credit}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={styles.chips}>
        <TripChips tripId={tripId} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { position: 'absolute', left: 16, right: 16 },
  band: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, gap: 2 },
  chips: { paddingHorizontal: 16, paddingTop: 12 },
});
