import { spacing } from '@triposaur/ui';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { signInErrorDetail, signInErrorMessage, signInWithGoogle } from '@/auth/google';
import { Body, Button, ErrorText, H1, Screen } from '@/ui/kit';
import { useScheme } from '@/ui/theme';

/**
 * The only screen anyone sees signed out (Plan 105). Drawn outside the account's data, so its
 * colours are the default appearance's.
 */
export function SignInScreen({ onSignIn = signInWithGoogle }: { onSignIn?: () => Promise<void> }) {
  const scheme = useScheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  // A second tap before the first one's state has drawn must not start a second sign-in.
  const running = useRef(false);

  const signIn = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    setDetail(null);
    try {
      await onSignIn();
    } catch (e) {
      setError(signInErrorMessage(e));
      if (__DEV__) {
        // Development builds show and log the real reason, to fix the setup (Plan 105).
        setDetail(signInErrorDetail(e));
        console.warn('Sign-in failed', e);
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen scroll={false} edges={['top', 'bottom']}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <View style={styles.fill}>
        <View style={styles.words}>
          <H1>Triposaur</H1>
          <Body>Plan trips with your friends, from every phone.</Body>
        </View>
        <View style={styles.actions}>
          <Button
            label={busy ? 'Signing in…' : 'Continue with Google'}
            onPress={() => void signIn()}
            disabled={busy}
          />
          {error ? <ErrorText>{error}</ErrorText> : null}
          {error && detail ? (
            <Body muted small>
              {detail}
            </Body>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'space-between', padding: spacing.xl },
  words: { gap: spacing.sm, marginTop: spacing.xxl },
  actions: { gap: spacing.md },
});
