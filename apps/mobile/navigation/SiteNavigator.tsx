import { Component, useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { StackActions, useIsFocused, useNavigation, useNavigationState, useRoute, type ParamListBase, type RouteProp } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import AssistantScreen from '../screens/AssistantScreen';
import { AssistantFab } from '../components/assistant/AssistantFab';
import { useAuth } from '../lib/auth-context';
import { takePendingCustomerDestination } from '../lib/customer-navigation-intent';
import { subscribeToCustomerBookingPushNavigation, subscribeToCustomerChatPushNavigation } from '../lib/push-navigation';
import { subscribeQueueArrivalNavigation } from '../lib/queue-push-navigation';
import { siteHrefFor } from '../lib/site-routes';
import { tabFor, type TimeParams } from '../lib/time-routes';
import { SitePage, type Foot, type SiteNavigation } from '../site/SitePage';
import Book from '../time/Book';
import Explore from '../time/Explore';
import { openHref } from '../time/go';
import Home from '../time/Home';
import Join from '../time/Join';
import LiveTurn from '../time/LiveTurn';
import Menu, { News } from '../time/Menu';
import { Nav, NAV_HIGH } from '../time/Nav';
import Looks from '../time/Looks';
import { Logo } from '../time/parts';
import Salon from '../time/Salon';
import Styles from '../time/Styles';
import Try from '../time/Try';
import Visit from '../time/Visit';
import Visits from '../time/Visits';
import { navigationRef } from './navigation-ref';
import { useStackOptions } from './screenOptions';

/**
 * Everything a guest or a customer sees: the app's own screens for finding, joining and booking (time/),
 * and the website's own pages for all the rest. One navigator for both, because signing in is just
 * another page, as on the website.
 */
type SiteParams = { Site: { href: string } } & TimeParams & ParamListBase;
const TIME: Array<[keyof TimeParams, () => ReactNode]> = [
  ['TimeHome', Home], ['TimeExplore', Explore], ['TimeSalon', Salon], ['TimeJoin', Join], ['TimeBook', Book], ['TimeTurn', LiveTurn], ['TimeMenu', Menu], ['TimeNews', News],
  ['TimeVisits', Visits], ['TimeVisit', Visit], ['TimeStyles', Styles], ['TimeTry', Try], ['TimeLooks', Looks],
];
const Stack = createNativeStackNavigator<SiteParams>();

/** Names other parts of the app still use to open a page; each is turned into its website address. */
const OLDER = ['HomeTab', 'SearchTab', 'BookingsTab', 'QueueTab', 'AccountTab', 'GuestBrowse', 'RoleSelect', 'CustomerLogin', 'OwnerStaffLogin', 'EmployeeLogin', 'OwnerRegister', 'PasswordRecovery',
  'CustomerDashboard', 'SalonSearch', 'SalonProfile', 'MyBookings', 'BookingDetail', 'QueueHome', 'Account', 'Notifications', 'StyleAdvisor', 'StyleGallery'] as const;
const OWN: readonly string[] = ['Assistant'];

/** Pages far below the one on screen are taken down; they are built again on the way back. */
const KEPT = 3;

function SiteScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SiteParams>>();
  const route = useRoute<RouteProp<SiteParams, 'Site'>>();
  const focused = useIsFocused();
  const above = useNavigationState((state) => state.routes.length - 1 - state.routes.findIndex((r) => r.key === route.key));
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  const site = useMemo<SiteNavigation>(() => ({
    // A tab of the website's own menu replaces the page, as it does there.
    open: (href, how) => openHref(navigation, href, signedIn, how === 'push' ? 'push' : 'replace', navigation.getState().routes.slice(0, -1).map((r) => r.name)),
    back: () => { if (!navigation.canGoBack()) return false; navigation.goBack(); return true; },
  }), [navigation, signedIn]);
  const foot = useMemo<Foot>(() => ({ high: NAV_HIGH, draw: (href) => { const tab = tabFor(href, signedIn); return tab ? <Nav on={tab} /> : null; } }), [signedIn]);
  if (above >= KEPT) return <View style={{ flex: 1 }} />;
  return <SitePage href={route.params.href} navigation={site} focused={focused} foot={foot} />;
}

function OlderScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<SiteParams>>();
  const route = useRoute<RouteProp<ParamListBase>>();
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  useEffect(() => {
    let name = route.name;
    let params = route.params as Record<string, unknown> | undefined;
    // "Tab, then a screen inside it".
    while (params && typeof params.screen === 'string') { name = params.screen; params = params.params as Record<string, unknown> | undefined; }
    if (OWN.includes(name)) navigation.replace(name, params); else openHref(navigation, siteHrefFor(name, params, signedIn), signedIn, 'replace');
  }, [navigation, route, signedIn]);
  return <View style={{ flex: 1 }} />;
}

/** Opens what a tapped notification, or a choice made before signing in, asked for. */
function Requests() {
  const { status } = useAuth();
  const show = useCallback((href: string) => {
    if (!navigationRef.isReady()) return false;
    openHref(navigationRef, href, status === 'authenticated');
    return true;
  }, [status]);
  useEffect(() => {
    if (status === 'authenticated') {
      const ends = [
        subscribeToCustomerBookingPushNavigation((p) => show(siteHrefFor('BookingDetail', { bookingId: p.bookingId }, true))),
        subscribeToCustomerChatPushNavigation((p) => show(siteHrefFor('Conversation', { conversationId: p.conversationId }, true))),
        subscribeQueueArrivalNavigation('customer', () => show('/account/live-queue')),
      ];
      const wish = takePendingCustomerDestination();
      if (wish) show(wish.kind === 'credits' ? '/account/rewards' : '/dashboard/register-shop');
      return () => { ends.forEach((end) => { end(); }); };
    }
    return subscribeQueueArrivalNavigation('guest', (p) => {
      // The screen needs the ticket kept on this phone and checks it with the server.
      return show(`/account/live-queue?salon=${encodeURIComponent(p.salonId)}`);
    });
  }, [status, show]);
  return null;
}

/** Changing the tab at the bottom does not slide. */
const quiet = ({ route }: { route: { params?: object } }) => ({ animation: (route.params as { still?: boolean } | undefined)?.still ? ('none' as const) : ('default' as const) });

export default function SiteNavigator() {
  const { status } = useAuth();
  const stackOptions = useStackOptions();
  const signedIn = status === 'authenticated';
  const own = { ...stackOptions, headerShown: true, headerRight: () => <View style={{ marginRight: 12 }}><Logo size={34} /></View> };
  return (
    <>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {TIME.map(([name, screen]) => <Stack.Screen key={name} name={name} component={screen as never} options={quiet} />)}
        <Stack.Screen name="Site" component={SiteScreen} options={quiet} />
        <Stack.Screen name="Assistant" component={AssistantScreen as never} options={{ ...own, title: 'FastQue Assistant' }} />
        {OLDER.map((name) => <Stack.Screen key={name} name={name} component={OlderScreen} options={{ animation: 'none' }} />)}
      </Stack.Navigator>
      <Requests />
      {signedIn ? <AssistantFab tabBarHeight={NAV_HIGH} onOpen={() => navigationRef.dispatch(StackActions.push('Assistant'))} /> : null}
    </>
  );
}

/** If the website's pages cannot be shown at all, the app's earlier screens take over. */
export class SiteOrEarlier extends Component<{ earlier: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.warn('[site] falling back to the earlier screens', error); }
  render() { return this.state.failed ? this.props.earlier : this.props.children; }
}
