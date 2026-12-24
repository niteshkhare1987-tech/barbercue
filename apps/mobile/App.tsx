import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Fraunces_500Medium, Fraunces_500Medium_Italic, Fraunces_600SemiBold, Fraunces_600SemiBold_Italic } from '@expo-google-fonts/fraunces';
import {
  WorkSans_400Regular,
  WorkSans_400Regular_Italic,
  WorkSans_500Medium,
  WorkSans_600SemiBold,
  WorkSans_700Bold,
} from '@expo-google-fonts/work-sans';
import type { MeResponse } from '@barbercue/shared';
import { AuthProvider, useAuth } from './lib/auth-context';
import { LanguageProvider } from './lib/language-context';
import { ThemeProvider, useStatusBarStyle } from './lib/theme-mode';

/** The app-wide status bar, following the theme ("As designed": light text, as before). */
function ThemedStatusBar() {
  const themed = useStatusBarStyle('light');
  const { status, user } = useAuth();
  // Guests and customers: each page sets its own (site/SitePage).
  if (status !== 'loading' && (!user || getAuthenticatedDestination(user) === 'customer')) return null;
  // Signed in, every other page sits under the dark FastQue brand bar (components/TopBrandBar), so the
  // status bar icons are always light there.
  return <StatusBar style={status === 'authenticated' ? 'light' : themed} />;
}
import { hasIntroPlayed, markIntroPlayed } from './lib/startup-intro';
import { color } from './lib/theme';
import { OfflineBanner } from './components/OfflineBanner';
import { StartupIntro, StartupIntroErrorBoundary } from './components/StartupIntro';
import AuthStack from './navigation/AuthStack';
import { BrandedShell } from './components/TopBrandBar';
import { MaintenanceOverlay } from './components/MaintenanceOverlay';
import RootNavigator from './navigation/RootNavigator';
import OwnerNavigator from './navigation/OwnerNavigator';
import StaffNavigator from './navigation/StaffNavigator';
import EmployeeNavigator from './navigation/EmployeeNavigator';
import SiteNavigator, { SiteOrEarlier } from './navigation/SiteNavigator';
import RestrictedSessionScreen from './screens/RestrictedSessionScreen';
import { getAuthenticatedDestination } from './lib/auth-routing';
import { navigationRef } from './navigation/navigation-ref';
import { replayPendingOwnerBookingPushNavigation } from './lib/push-navigation';
import { PushNotificationCoordinator } from './components/PushNotificationCoordinator';
import { FieldTrackingCoordinator } from './components/employee/FieldTrackingCoordinator';
import { TermsGate } from './time/Terms';

const FOREGROUND_UPDATE_MIN_BACKGROUND_MS = 30_000;

function useAppUpdates(): void {
  const checkingRef = useRef(false);
  const backgroundedAtRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function checkAndApplyUpdate(): Promise<void> {
      if (cancelled || checkingRef.current || __DEV__ || !Updates.isEnabled) return;
      checkingRef.current = true;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!result.isAvailable || cancelled) return;
        await Updates.fetchUpdateAsync();
        if (!cancelled) await Updates.reloadAsync();
      } catch {
        // Update/network failures must never block the embedded app bundle.
      } finally {
        checkingRef.current = false;
      }
    }

    void checkAndApplyUpdate();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (backgroundedAtRef.current === null) backgroundedAtRef.current = Date.now();
        return;
      }

      if (nextState === 'active') {
        const backgroundedAt = backgroundedAtRef.current;
        backgroundedAtRef.current = null;
        if (backgroundedAt !== null && Date.now() - backgroundedAt >= FOREGROUND_UPDATE_MIN_BACKGROUND_MS) {
          void checkAndApplyUpdate();
        }
      }
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);
}

// Route only to the shell authorized by the server-issued roles and audience. Unsupported roles
// must never fall through to a customer surface, and the dedicated employee shell requires its
// separate EMPLOYEE audience.
function AuthenticatedNavigator({ user }: { user: MeResponse }) {
  // FIELD_EXECUTIVE is an internal platform role, never a customer fallback. The dedicated
  // navigator is selected only for a server-issued EMPLOYEE-audience session with exactly that
  // scoped role. Other unsupported roles see a restricted sign-out screen.
  switch (getAuthenticatedDestination(user)) {
    case 'employee': return <EmployeeNavigator />;
    case 'owner': return <OwnerNavigator />;
    case 'staff': return <StaffNavigator />;
    case 'customer': return <RootNavigator />;
    default: return <RestrictedSessionScreen />;
  }
}

function Root() {
  const { status, user } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={color.accent} size="large" />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef} onReady={replayPendingOwnerBookingPushNavigation}>
      <OfflineBanner />
      {status === 'authenticated' && user && getAuthenticatedDestination(user) !== 'customer' ? (
        <BrandedShell>
          <AuthenticatedNavigator user={user} />
        </BrandedShell>
      ) : (
        // Guests and customers see the website's own pages, so the app looks exactly like the mobile website.
        <SiteOrEarlier earlier={status === 'authenticated' && user ? <BrandedShell><AuthenticatedNavigator user={user} /></BrandedShell> : <AuthStack />}>
          <SiteNavigator />
        </SiteOrEarlier>
      )}
    </NavigationContainer>
  );
}

export default function App() {
  useAppUpdates();

  // Cold-start brand intro (P0 mobile app opening brand intro mission) — a centralized gate at
  // the root, above every navigator, so it never needs duplicating inside signed-out/customer/
  // owner/staff shells and works identically regardless of which one the session resolves to.
  // Initialized from hasIntroPlayed() (not a hardcoded false) so a state update elsewhere in this
  // same process — e.g. a fast-refresh in dev — can never replay it either; only a genuinely new
  // process re-evaluates the module and gets false again. Deliberately checked before fontsLoaded
  // below: the video needs no custom font, so gating it on font-load would only delay "immediately
  // transition into the intro" for no reason.
  const [introDone, setIntroDone] = useState(hasIntroPlayed());

  function finishIntro(): void {
    markIntroPlayed();
    setIntroDone(true);
  }

  // Loaded once for the whole app — Fraunces (display/headings) + Work Sans (body/UI), matching
  // apps/web's --font-display / --font-body. Gated behind the same loading view already used for
  // the auth-status check below, rather than a second splash/loading mechanism.
  const [fontsLoaded] = useFonts({
    Fraunces_500Medium,
    Fraunces_500Medium_Italic,
    Fraunces_600SemiBold,
    Fraunces_600SemiBold_Italic,
    WorkSans_400Regular,
    WorkSans_400Regular_Italic,
    WorkSans_500Medium,
    WorkSans_600SemiBold,
    WorkSans_700Bold,
    // The guest and customer screens (time/look.ts).
    'AnekLatin-Regular': require('./assets/fonts/AnekLatin-Regular.ttf'),
    'AnekLatin-Medium': require('./assets/fonts/AnekLatin-Medium.ttf'),
    'AnekLatin-SemiBold': require('./assets/fonts/AnekLatin-SemiBold.ttf'),
    'AnekLatin-Bold': require('./assets/fonts/AnekLatin-Bold.ttf'),
    'AnekLatinCondensed-Bold': require('./assets/fonts/AnekLatinCondensed-Bold.ttf'),
  });

  return (
    <SafeAreaProvider>
      <ThemeProvider>
      <AuthProvider>
        <LanguageProvider>
          {!introDone ? (
            // AuthProvider above already started session restoration on mount — it continues
            // running behind the intro, not blocked by it (see the mission's own requirement).
            <>
              <StartupIntroErrorBoundary onError={finishIntro}>
                <StartupIntro onFinish={finishIntro} />
              </StartupIntroErrorBoundary>
              <StatusBar style="light" />
            </>
          ) : !fontsLoaded ? (
            <View style={styles.loading}>
              <ActivityIndicator color={color.accent} size="large" />
            </View>
          ) : (
            <>
              <PushNotificationCoordinator />
              <FieldTrackingCoordinator />
              <TermsGate><Root /></TermsGate>
              <MaintenanceOverlay />
              <ThemedStatusBar />
            </>
          )}
        </LanguageProvider>
      </AuthProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center' },
});
