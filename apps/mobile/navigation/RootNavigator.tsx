import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import HomeStack from './HomeStack';
import SearchStack from './SearchStack';
import BookingsStack from './BookingsStack';
import QueueStack from './QueueStack';
import AccountStack from './AccountStack';
import { useUnreadNotificationCount } from '../lib/notifications';
import { useLanguage } from '../lib/language-context';
import { takePendingGuestIntent } from '../lib/guest-booking-handoff';
import { resolvePostAuthCustomerNavigation, takePendingCustomerDestination } from '../lib/customer-navigation-intent';
import { navigationRef } from './navigation-ref';
import { subscribeToCustomerBookingPushNavigation, subscribeToCustomerChatPushNavigation } from '../lib/push-navigation';
import { openCustomerScreen } from '../lib/open-customer-screen';
import { subscribeQueueArrivalNavigation } from '../lib/queue-push-navigation';
import { isCreditsEnabled } from '../lib/feature-flags';
import { fastQue, font } from '../lib/theme';
import { TabIcon, type TabIconName } from '../components/ui/TabIcon';
import { AssistantFab } from '../components/assistant/AssistantFab';
import { useAssistantEnabled } from '../lib/use-assistant-enabled';
import { ThemeFab } from '../components/ThemeFab';
import { AppMenuSheet, type AppMenuSection } from '../components/AppMenuSheet';
import { ICON_ART } from '../components/dashboard/Icon3D';
import type { TabParamList } from './types';
import { useThemeTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

const Tab = createBottomTabNavigator<TabParamList>();

/** Placeholder for the Menu tab: pressing it opens the menu sheet and never navigates here. */
function MenuTabPlaceholder() {
  return <View />;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tab navigator's own navigation object, captured on press
type TabNav = { navigate: (...args: any[]) => void };

type MenuGo = (tab: string, screen: string, params?: Record<string, unknown>) => void;

// Owner request (6 Dec): the same menu as the website's customer sidebar (DashboardShell.tsx),
// in its order and wording, as collapsible sections with 3D icons. Only screens the app has.
function customerMenuSections(hi: boolean, go: MenuGo, creditsEnabled: boolean, assistant: boolean): AppMenuSection[] {
  const L = (en: string, hin: string) => (hi ? hiText(hin) : en);
  return [
    {
      title: L('Main', 'मुख्य'),
      defaultOpen: true,
      items: [
        { key: 'home', label: L('Dashboard', 'डैशबोर्ड'), icon: { art: ICON_ART.live, tone: 'purple' }, onPress: () => go('HomeTab', 'CustomerDashboard') },
        { key: 'search', label: L('Discover Salons', 'सैलून खोजें'), icon: { glyph: '🔍', tone: 'blue' }, onPress: () => go('SearchTab', 'SalonSearch') },
        { key: 'queue', label: L('Live Queue', 'लाइव कतार'), icon: { glyph: '⏱️', tone: 'pink' }, onPress: () => go('QueueTab', 'QueueHome') },
        { key: 'bookings', label: L('My Appointments', 'मेरी अपॉइंटमेंट'), icon: { art: ICON_ART.calendar, tone: 'pink' }, onPress: () => go('BookingsTab', 'MyBookings') },
        { key: 'messages', label: L('Messages', 'संदेश'), icon: { glyph: '💬', tone: 'blue' }, onPress: () => go('AccountTab', 'Messages') },
        { key: 'home-services', label: L('Home services', 'घर पर सेवा'), icon: { glyph: '🏠', tone: 'green' }, onPress: () => go('AccountTab', 'HomeServices') },
        { key: 'jobs', label: L('Jobs', 'नौकरियाँ'), icon: { glyph: '💼', tone: 'gold' }, onPress: () => go('AccountTab', 'Jobs') },
        { key: 'favorites', label: L('My Favourites', 'मेरे पसंदीदा'), icon: { glyph: '❤️', tone: 'pink' }, onPress: () => go('SearchTab', 'SalonSearch', { initialFavoritesOnly: true }) },
      ],
    },
    {
      title: L('My activity', 'मेरी गतिविधि'),
      items: [
        ...(creditsEnabled ? [{ key: 'credits', label: L('Rewards & Gifts', 'रिवॉर्ड और गिफ़्ट'), icon: { art: ICON_ART.gift, tone: 'gold' as const }, onPress: () => go('AccountTab', 'CreditsHistory') }] : []),
        { key: 'profile', label: L('My Profile', 'मेरी प्रोफ़ाइल'), icon: { glyph: '👤', tone: 'blue' }, onPress: () => go('AccountTab', 'MyProfile') },
        { key: 'reviews', label: L('My Reviews', 'मेरे रिव्यू'), icon: { glyph: '⭐', tone: 'gold' }, onPress: () => go('AccountTab', 'MyReviews') },
        { key: 'invoices', label: L('My Invoices', 'मेरे बिल'), icon: { glyph: '🧾', tone: 'green' }, onPress: () => go('BookingsTab', 'MyInvoices') },
        { key: 'offers', label: L('Offers', 'ऑफ़र'), icon: { glyph: '🏷️', tone: 'gold' }, onPress: () => go('SearchTab', 'Offers') },
        { key: 'recent', label: L('Recently viewed', 'हाल में देखे गए'), icon: { glyph: '👀', tone: 'blue' }, onPress: () => go('AccountTab', 'RecentlyViewed') },
        { key: 'notifications', label: L('Notifications', 'सूचनाएँ'), icon: { glyph: '🔔', tone: 'blue' }, onPress: () => go('AccountTab', 'Notifications') },
      ],
    },
    {
      title: L('Settings', 'सेटिंग्स'),
      items: [
        { key: 'account', label: L('Settings & account', 'सेटिंग्स और खाता'), icon: { glyph: '⚙️', tone: 'purple' }, onPress: () => go('AccountTab', 'Account') },
        { key: 'register', label: L('Register your shop', 'अपनी दुकान रजिस्टर करें'), icon: { glyph: '🏪', tone: 'green' }, onPress: () => go('AccountTab', 'RegisterShop') },
      ],
    },
    {
      title: L('More from FastQue', 'FastQue से और'),
      items: [
        { key: 'style', label: L('AI Style Advisor', 'AI स्टाइल सलाहकार'), icon: { glyph: '✨', tone: 'purple' }, onPress: () => go('HomeTab', 'StyleAdvisor') },
        { key: 'style-gallery', label: L('AI Style Gallery', 'AI स्टाइल गैलरी'), icon: { glyph: '💇', tone: 'pink' }, onPress: () => go('HomeTab', 'StyleGallery') },
        ...(assistant ? [{ key: 'assistant', label: L('FastQue Assistant', 'FastQue असिस्टेंट'), icon: { art: ICON_ART.robot, tone: 'purple' as const }, onPress: () => go('AccountTab', 'Assistant') }] : []),
        { key: 'dropbox', label: L('Issue DropBox', 'Issue DropBox'), icon: { glyph: '📮', tone: 'gold' }, onPress: () => go('AccountTab', 'IssueDropBox') },
      ],
    },
  ];
}

/**
 * Issue 2 (mobile launch mission) — replays a guest's in-progress booking/queue-join selection
 * once the authenticated customer tabs actually exist. RootNavigator only ever mounts fresh right
 * after App.tsx's status-driven swap (there is no other way to reach it), so "this component just
 * mounted" is itself the exact right signal — same reasoning as OwnerNavigator's own
 * OwnerPushNavigationBridge. navigationRef is already ready at this point: NavigationContainer
 * itself never unmounts across the swap, only its child does (see App.tsx).
 */
function GuestBookingHandoffBridge() {
  useEffect(() => {
    const intent = takePendingGuestIntent();
    if (!intent || !navigationRef.isReady()) return;
    if (intent.kind === 'booking') {
      navigationRef.navigate('SearchTab', { screen: 'ConfirmBooking', params: intent.params });
    } else {
      navigationRef.navigate('SearchTab', { screen: 'WalkInJoin', params: intent.params });
    }
  }, []);
  return null;
}

/** Replays the one signed-out customer CTA that was most recently selected after auth. */
function CustomerDestinationHandoffBridge() {
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const replay = () => {
      if (cancelled) return;
      // Do not consume the intent before NavigationContainer is ready. A native Google return can
      // complete while App.tsx is swapping AuthStack for RootNavigator; consuming here too early
      // would lose Register Shop and strand the customer on Home.
      if (!navigationRef.isReady()) {
        retry = setTimeout(replay, 0);
        return;
      }
      const intent = takePendingCustomerDestination();
      if (!intent) return;
      // CreditsHistory isn't registered when its release gate is off, so the resolver returns null
      // for that intent. Register Shop always resolves to AccountTab → RegisterShop.
      const destination = resolvePostAuthCustomerNavigation(intent, isCreditsEnabled());
      if (destination) navigationRef.navigate(destination.tab, { screen: destination.screen, initial: false });
    };

    replay();
    return () => {
      cancelled = true;
      if (retry) clearTimeout(retry);
    };
  }, []);
  return null;
}

function CustomerBookingPushNavigationBridge() {
  useEffect(
    () => subscribeToCustomerBookingPushNavigation(() => {
      if (!navigationRef.isReady()) return false;
      navigationRef.navigate('BookingsTab', { screen: 'MyBookings' });
      return true;
    }),
    [],
  );
  return null;
}

/** A tapped "new message" notification opens that chat. */
function CustomerChatPushNavigationBridge() {
  useEffect(
    () => subscribeToCustomerChatPushNavigation(({ conversationId }) => openCustomerScreen('Conversation', { conversationId })),
    [],
  );
  return null;
}

function CustomerQueueArrivalPushNavigationBridge() {
  useEffect(
    () => subscribeQueueArrivalNavigation('customer', () => {
      if (!navigationRef.isReady()) return false;
      // Queue tab re-fetches authenticated server truth; push payload is never trusted as a ticket.
      navigationRef.navigate('QueueTab', { screen: 'QueueHome' });
      return true;
    }),
    [],
  );
  return null;
}

// Mounted only when authenticated (see App.tsx) — every screen here assumes a logged-in
// customer, matching the web app's book/layout.tsx + account/layout.tsx RequireRole gates.
// Text-only tab labels (no icon library added) — active tab reads via color + weight, matching
// the app's restrained, editorial visual language rather than a generic icon-driven tab bar.
export default function RootNavigator() {
  const { fastQue } = useThemeTokens();
  const assistant = useAssistantEnabled();
  const unreadCount = useUnreadNotificationCount();
  const { t, language } = useLanguage();
  const insets = useSafeAreaInsets();
  const [menuOpen, setMenuOpen] = useState(false);
  const tabNav = useRef<TabNav | null>(null);
  const go: MenuGo = (tab, screen, params) => tabNav.current?.navigate(tab, { screen, params, initial: false });

  return (
    <>
      <AppMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={readsHindi(language) ? hiText('मेन्यू') : 'Menu'}
        sections={customerMenuSections(readsHindi(language), go, isCreditsEnabled(), assistant)}
        collapsible
      />
      <GuestBookingHandoffBridge />
      <CustomerDestinationHandoffBridge />
      <CustomerBookingPushNavigationBridge />
      <CustomerQueueArrivalPushNavigationBridge />
      <CustomerChatPushNavigationBridge />
      <Tab.Navigator
        // Owner (18 Nov): Back (the new in-app button and the phone's own) returns to the PREVIOUS tab.
        backBehavior="history"
        screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        // FastQue brand accent on the active tab (visual-fidelity checkpoint) — was plain ink,
        // indistinguishable from a default/unbranded tab bar; every tab (Home included) now reads
        // clearly as "selected" via the same brand accent the rest of Home's redesign uses.
        tabBarActiveTintColor: fastQue.pink,
        tabBarInactiveTintColor: fastQue.textMuted,
        tabBarStyle: {
          backgroundColor: fastQue.glassStrong,
          borderTopColor: fastQue.border,
          borderTopWidth: 1,
          // A fixed height/padding here previously overrode React Navigation's own automatic
          // safe-area handling for the bottom tab bar (bumping into a phone's gesture-nav bar/home
          // indicator on some devices) — insets.bottom restores that safe-area accommodation
          // explicitly instead of relying on the (bypassed) default.
          height: 60 + insets.bottom,
          paddingBottom: 8 + insets.bottom,
          paddingTop: 8,
          shadowColor: '#000000',
          shadowOpacity: 0.3,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: -4 },
          elevation: 8,
        },
        tabBarLabelStyle: { fontFamily: font.bodySemiBold, fontSize: 11, marginTop: 2 },
        tabBarIconStyle: { marginTop: 2 },
      }}
    >
      <Tab.Screen name="HomeTab" component={HomeStack} options={tabOptions(t.tabDashboard, 'home')} />
      <Tab.Screen name="SearchTab" component={SearchStack} options={tabOptions(t.tabSearch, 'search')} />
      <Tab.Screen name="BookingsTab" component={BookingsStack} options={tabOptions(t.tabBookings, 'bookings')} />
      <Tab.Screen name="QueueTab" component={QueueStack} options={tabOptions(t.tabQueue, 'queue')} />
      <Tab.Screen
        name="AccountTab"
        component={AccountStack}
        options={{
            ...tabOptions(t.tabAccount, 'account'),
          tabBarBadge: unreadCount > 0 ? (unreadCount > 9 ? '9+' : unreadCount) : undefined,
          // Regression fix: the notification bell navigates into this tab's nested stack via
          // navigate('AccountTab', { screen: 'Notifications' }), which leaves that nested stack's
          // state pointed at Notifications. Bottom-tabs' default tab-press behavior only resets a
          // tab's stack to its first screen when that tab is ALREADY focused (re-tapping the
          // active tab) — it does NOT reset when switching TO this tab from a different one, so
          // without this the Account tab would silently reopen on Notifications instead of Account
          // every time. popToTopOnBlur resets the nested stack the moment this tab loses focus
          // (i.e. the instant the owner/customer taps away to another tab), so the next visit to
          // Account always lands on its root screen.
          popToTopOnBlur: true,
        }}
        />
      <Tab.Screen
        name="MenuTab"
        component={MenuTabPlaceholder}
        options={tabOptions(readsHindi(language) ? hiText('मेन्यू') : 'Menu', 'menu')}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();
            tabNav.current = navigation as TabNav;
            setMenuOpen(true);
          },
        })}
      />
      </Tab.Navigator>
      <ThemeFab tabBarHeight={60 + insets.bottom} includeBottomInset />
      <AssistantFab
        tabBarHeight={60 + insets.bottom}
        includeBottomInset
        onOpen={() => navigationRef.navigate('AccountTab', { screen: 'Assistant', initial: false })}
      />
    </>
  );
}

function tabOptions(label: string, icon: TabIconName) {
  return {
    tabBarLabel: label,
    tabBarAccessibilityLabel: label,
    tabBarIcon: ({ color, size }: { color: string; size: number }) => <TabIcon name={icon} color={color} size={size} />,
  };
}
