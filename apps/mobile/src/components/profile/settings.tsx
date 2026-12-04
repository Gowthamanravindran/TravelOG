import { spacing, type } from '@triposaur/ui';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import { signOutOfGoogle } from '@/auth/google';
import { authClient } from '@/auth/supabase';
import { AppearanceCard, appearanceSummary } from '@/components/appearance-card';
import { useMutate, useQuery } from '@/data/provider';
import { useAppearance } from '@/lib/appearance';
import { clearReminders, remindersEnabled, setRemindersEnabled } from '@/lib/reminders';
import { globeProblem, globeStatus, isExpoGo } from '@/lib/runtime';
import { sharingBuildLevel } from '@/lib/social-share';
import { Between, Body, Button, Card, Expander, Strong } from '@/ui/kit';
import { useTheme } from '@/ui/theme';
import { SyncNote } from '@/components/sync-note';
import { useSyncStatus } from '@/data/sync';

/** The way back and the title; a drawer shows it in the part that drags. */
export function SettingsHeader({ onBack }: { onBack: () => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <View style={{ alignSelf: 'flex-start' }}>
        <Button label="Back to Profile" icon="back" variant="link" onPress={onBack} />
      </View>
      <Text accessibilityRole="header" style={[type.display, { color: t.ink }]}>
        Settings
      </Text>
    </View>
  );
}

type SectionName = 'account' | 'reminders' | 'appearance' | 'about';

/**
 * Signing out (Plan 105) asks first. Then the account's reminders are cancelled, Google forgets
 * the account (so the next sign-in asks which one) and the session ends on this phone only, so
 * it works offline. The account's trips stay on this phone for its next sign-in.
 */
export function useSignOut(): () => void {
  return () =>
    Alert.alert(
      'Sign out?',
      'Your trips stay on this phone and come back when you sign in again.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: async () => {
            await clearReminders().catch(() => {});
            await signOutOfGoogle();
            await authClient()?.auth.signOut({ scope: 'local' });
          },
        },
      ],
    );
}

/**
 * Profile → Settings (Plan 74): everything that is a setting or about the app, each in a
 * section that opens in place. One section is open at a time.
 */
export function ProfileSettings() {
  const router = useRouter();
  const mutate = useMutate();
  const appearance = useAppearance();
  const reminders = useQuery((db) => remindersEnabled(db));
  const sharing = sharingBuildLevel();
  const expoGo = isExpoGo();
  const globe = globeStatus();
  const problem = globeProblem();
  const [open, setOpen] = useState<SectionName | null>(null);
  const section = (name: SectionName) => ({
    open: open === name,
    onToggle: () => setOpen(open === name ? null : name),
  });

  const signOut = useSignOut();
  const sync = useSyncStatus();

  return (
    <View style={{ gap: spacing.md }}>
      <Expander title="Account" summary="Signed in with Google" {...section('account')}>
        <Body muted small>
          Your trips are backed up to this account and come back on any phone you sign in on. Photos
          and tickets stay on the phone that added them for now.
        </Body>
        <SyncNote />
        <Button
          label={sync.syncing ? 'Syncing…' : 'Sync now'}
          variant="secondary"
          onPress={() => void sync.refresh()}
          disabled={sync.syncing}
        />
        <Button label="Sign out" variant="secondary" onPress={signOut} />
      </Expander>
      <Expander title="Trip reminders" summary={reminders ? 'On' : 'Off'} {...section('reminders')}>
        <Between>
          <Strong>Remind me</Strong>
          <Switch
            accessibilityLabel="Trip reminders"
            value={reminders}
            onValueChange={(on) => mutate((db) => setRemindersEnabled(db, on))}
          />
        </Between>
        <Body muted small>
          Before flights, trains and buses (3 h), other bookings (1 h), planned stops (30 min) and
          poll deadlines (1 h).
        </Body>
      </Expander>
      <Expander
        title="Appearance"
        summary={appearanceSummary(appearance)}
        {...section('appearance')}
      >
        <AppearanceCard />
      </Expander>
      <Expander title="About" summary="Licences, this app build and version" {...section('about')}>
        <Card onPress={() => router.push('/licenses')} accessibilityLabel="Licences and credits">
          <Strong>Licences and credits</Strong>
          <Body muted small>
            3D art by Microsoft (Fluent Emoji, MIT), fonts, icons, place data from GeoNames and
            OpenStreetMap, and the open-source packages Triposaur is built with.
          </Body>
        </Card>
        <Card>
          <Strong>This app build</Strong>
          <Body muted small>
            {expoGo
              ? "Running in Expo Go: test data is kept apart and isn't encrypted; Instagram posting uses the share sheet."
              : sharing === 2
                ? 'Up to date: posting collages to Instagram and Facebook is included.'
                : sharing === 1
                  ? 'Older build: install the latest build to open Instagram with your slides.'
                  : 'Older build without Instagram/Facebook posting. Install the latest build from GitHub Actions.'}
          </Body>
          {/* Says outright why the Trips tab is a globe or a list on this phone (Plan 71). */}
          <Body muted small>
            {globe.ok
              ? `Globe: included.${problem ? ` Last problem starting it: ${problem}` : ''}`
              : `Globe: not in this build, so Trips shows the list. Install the latest build. (${globe.why})`}
          </Body>
        </Card>
        <Body small muted>
          Triposaur {Constants.expoConfig?.version ?? ''}
        </Body>
      </Expander>
    </View>
  );
}
