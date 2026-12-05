import { font } from '@triposaur/ui';
import { getTrip, listAttachments, listBookings } from '@triposaur/db';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useDb, useQuery } from '@/data/provider';
import {
  buildImport,
  knownInTrip,
  readBookingDocument,
  stashImport,
  type FileRead,
} from '@/lib/booking-import';
import { resolveDraftPlaces } from '@/lib/booking-places';
import { MAX_UPLOADS, pickAttachments, pickRefusalMessage } from '@/lib/files';
import { dateTimeIn, errorMessage, money } from '@/lib/format';
import { BOOKING_LABELS } from '@/lib/labels';
import { ChoiceSheet } from '@/ui/choice-sheet';
import {
  Between,
  Body,
  Button,
  Card,
  Empty,
  ErrorText,
  IconTile,
  Row,
  Section,
  Strong,
  WithIcon,
} from '@/ui/kit';
import { Appear } from '@/ui/motion';
import { useTheme } from '@/ui/theme';

export function BookingsView({ tripId }: { tripId: string }) {
  const t = useTheme();
  const router = useRouter();
  const db = useDb();
  const trip = useQuery((db) => getTrip(db, tripId), [tripId]);
  const bookings = useQuery(
    (db) =>
      listBookings(db, tripId).map((b) => ({ ...b, files: listAttachments(db, b.id).length })),
    [tripId],
  );
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Said when an upload held nothing new (Plan 88).
  const [notice, setNotice] = useState<string | null>(null);
  if (!trip) return null;

  // Add booking: upload the ticket (read on the phone, Plan 31) or type it in.
  const add = () => {
    setError(null);
    setNotice(null);
    setChoosing(true);
  };
  const upload = async () => {
    try {
      setBusy('Opening your files…');
      const picked = await pickAttachments();
      if (!picked) return;
      // Files over 5 MB, or not PDFs or images, were left out (Plan 108): say so.
      if (picked.refused?.length) setNotice(pickRefusalMessage(picked.refused));
      if (!picked.files.length) return;
      // Each file is read on its own; one that can't be read never stops the others (Plan 39).
      const reads: FileRead[] = [];
      for (const [n, file] of picked.files.entries()) {
        setBusy(
          picked.files.length > 1
            ? `Reading ${n + 1} of ${picked.files.length}…`
            : 'Reading your document…',
        );
        const read = await readBookingDocument(file, trip);
        reads.push({ file, ...read });
      }
      setBusy('Finding the places…');
      for (const r of reads)
        if (r.readable)
          r.drafts = await Promise.all(r.drafts.map((d) => resolveDraftPlaces(db, d)));
      setChoosing(false);
      // Bookings already in the trip are left out; if nothing new is left, say so here.
      const built = buildImport(reads, picked.truncated, knownInTrip(db, tripId, trip.timeZone));
      if (!built.steps.length && built.already) {
        setNotice(
          built.already === 1
            ? 'That booking is already in this trip.'
            : 'Those bookings are already in this trip.',
        );
        return;
      }
      const id = stashImport(built);
      router.push(`/trip/${tripId}/booking?importId=${id}`);
    } catch (e) {
      setChoosing(false);
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const manual = () => {
    setChoosing(false);
    router.push(`/trip/${tripId}/booking`);
  };
  const next = bookings.find((b) => b.startsAt && new Date(b.startsAt) > new Date());

  return (
    <View style={{ gap: 16 }}>
      <Card>
        <Row style={{ gap: 12 }}>
          <IconTile icon="bookings" size={44} />
          <View style={{ flex: 1 }}>
            <Strong>
              {bookings.length} {bookings.length === 1 ? 'booking' : 'bookings'}
            </Strong>
            <Body muted small numberOfLines={2}>
              {next?.startsAt
                ? `Next: ${next.title} · ${dateTimeIn(next.startsAt, trip.timeZone)}`
                : 'Tickets and stays, saved on this phone so they open without signal.'}
            </Body>
          </View>
        </Row>
        <Button label="Add booking" icon="add" onPress={add} />
        <ErrorText>{error}</ErrorText>
        {notice ? (
          <View accessibilityLiveRegion="polite">
            <Body small muted>
              {notice}
            </Body>
          </View>
        ) : null}
      </Card>
      <ChoiceSheet
        visible={choosing}
        title="Add a booking"
        busy={busy}
        onClose={() => setChoosing(false)}
        choices={[
          {
            icon: 'upload',
            label: 'Upload documents',
            body: `PDF tickets or vouchers, up to ${MAX_UPLOADS}: we fill in the details for you`,
            primary: true,
            onPress: upload,
          },
          {
            icon: 'edit',
            label: 'Enter booking details',
            body: 'Type in the dates, PNR and price yourself',
            onPress: manual,
          },
        ]}
      />

      {bookings.length ? (
        <Section title="All bookings">
          {bookings.map((b, i) => (
            <Appear key={b.id} index={i}>
              <Card
                onPress={() => router.push(`/trip/${tripId}/booking?bookingId=${b.id}`)}
                accessibilityLabel={b.title}
              >
                <Row style={{ gap: 12, alignItems: 'flex-start' }}>
                  <IconTile
                    icon={BOOKING_LABELS[b.type].icon}
                    family={BOOKING_LABELS[b.type].family}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Between>
                      <Body small style={{ color: t.accent, ...font('text', 600) }}>
                        {BOOKING_LABELS[b.type].label.toUpperCase()}
                        {b.provider ? ` · ${b.provider}` : ''}
                      </Body>
                      {b.files ? (
                        <WithIcon icon="attach" size={14}>
                          <Body small muted>
                            {b.files}
                          </Body>
                        </WithIcon>
                      ) : null}
                    </Between>
                    <Strong>{b.title}</Strong>
                    <Body muted small>
                      {b.startsAt ? dateTimeIn(b.startsAt, trip.timeZone) : 'No date yet'}
                      {b.endsAt ? ` → ${dateTimeIn(b.endsAt, trip.timeZone)}` : ''}
                    </Body>
                    {b.reference || b.costMinor ? (
                      <Between>
                        {b.reference ? (
                          <Strong style={{ fontSize: 14 }}>{b.reference}</Strong>
                        ) : (
                          <View />
                        )}
                        {b.costMinor ? (
                          <Body muted small>
                            {money(b.costMinor, b.currency ?? trip.currency)}
                          </Body>
                        ) : null}
                      </Between>
                    ) : null}
                  </View>
                </Row>
              </Card>
            </Appear>
          ))}
        </Section>
      ) : (
        <Empty
          icon="bookings"
          art="ticket"
          artFamily="sea"
          title="No bookings yet"
          body="Add flights, trains, buses, stays and event tickets with their PDFs."
          action={<Button label="Add your first booking" icon="add" onPress={add} />}
        />
      )}
    </View>
  );
}
