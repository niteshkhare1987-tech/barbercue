import { useEffect, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppleSignInButton } from '../../components/auth/AppleSignInButton';
import { useAuth } from '../../lib/auth-context';
import { getGoogleIdToken, GOOGLE_SIGNIN_CONFIGURED } from '../../lib/google-signin';
import { useLanguage } from '../../lib/language-context';
import { here } from '../here';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { jsx } = require('../jsx-runtime') as { jsx: (type: unknown, props: Record<string, unknown>, key?: string) => ReactElement };

const G: Array<[string, string]> = [
  ['#EA4335', 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z'],
  ['#4285F4', 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z'],
  ['#FBBC05', 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z'],
  ['#34A853', 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z'],
];

/** The website's Google button, signing in through the phone's own account picker; on iPhone Apple's button too. */
export function GoogleIdentityButton({ onCredential, audienceLabel, disabled = false }: { onCredential: (idToken: string) => void; audienceLabel: string; disabled?: boolean }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Apple's button signs in by itself; the sign-in page then moves on as it does after Google.
  const { status } = useAuth();
  const apple = useRef(false);
  useEffect(() => {
    if (status !== 'authenticated' || !apple.current) return;
    apple.current = false;
    const page = here.page;
    if (page?.pathname !== '/login') return;
    const next = new URLSearchParams(page.href.split('?')[1] ?? '').get('next');
    page.go(next && /^\/(?!\/)/.test(next) ? next : '/account', 'replace');
  }, [status]);
  const press = async () => {
    setProblem(null);
    setBusy(true);
    try {
      const result = await getGoogleIdToken(t);
      if (result.type === 'success') onCredential(result.idToken); else if (result.type === 'error') setProblem(result.message);
    } finally { setBusy(false); }
  };
  return (
    <View style={styles.holder}>
      {GOOGLE_SIGNIN_CONFIGURED || Platform.OS === 'web' ? (
        <Pressable onPress={() => { void press(); }} disabled={disabled || busy} style={({ pressed }) => [styles.button, (disabled || pressed) && styles.quiet]} accessibilityRole="button" accessibilityLabel={`Continue with Google as ${audienceLabel}`}>
          <View style={styles.sign}>{jsx('svg', { viewBox: '0 0 48 48', width: 18, height: 18, children: G.map(([fill, d]) => jsx('path', { fill, d }, fill)) })}</View>
          {busy ? <ActivityIndicator color="#ffffff" style={styles.wait} /> : <Text style={styles.words}>Continue with Google</Text>}
        </Pressable>
      ) : null}
      {problem ? <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text> : null}
      <AppleSignInButton audience={/customer/i.test(audienceLabel) ? 'customer' : 'staff'} onBeforeSignIn={() => { apple.current = true; }} />
    </View>
  );
}

const styles = StyleSheet.create({
  holder: { width: '100%', gap: 10 },
  button: { alignSelf: 'center', width: '100%', maxWidth: 400, height: 40, marginVertical: 2, borderRadius: 4, backgroundColor: '#202124', flexDirection: 'row', alignItems: 'center', padding: 2 },
  quiet: { opacity: 0.6 },
  sign: { width: 36, height: 36, borderRadius: 3, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, textAlign: 'center', marginRight: 36, color: '#ffffff', fontFamily: 'WorkSans_500Medium', fontSize: 14, letterSpacing: 0.25 },
  wait: { flex: 1, marginRight: 36 },
  problem: { color: '#c62828', fontFamily: 'WorkSans_500Medium', fontSize: 13, textAlign: 'center' },
});
