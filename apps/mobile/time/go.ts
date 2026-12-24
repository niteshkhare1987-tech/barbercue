import { useCallback } from 'react';
import { StackActions, useNavigation, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { Linking } from 'react-native';
import { useAuth } from '../lib/auth-context';
import { isLeftOut } from '../lib/site-routes';
import { appScreenFor } from '../lib/time-routes';

type Way = 'push' | 'replace' | 'tab';
type Dispatch = Pick<NavigationProp<ParamListBase>, 'dispatch' | 'canGoBack'>;
/** Screens that keep what was filled in: coming back to them from signing in opens the same one again. */
const KEEPS = ['TimeBook', 'TimeJoin'];

/** Opens a website address in the app: as one of its own screens where there is one, else as the website's page. */
export function openHref(navigation: Dispatch, href: string, signedIn: boolean, how: Way = 'push', below: readonly string[] = []): void {
  if (/^(https?|tel|mailto|whatsapp|upi):/i.test(href)) { void Linking.openURL(href).catch(() => undefined); return; }
  if (isLeftOut(href)) return;
  const own = appScreenFor(href, signedIn);
  // Home is the ground floor: everything else lies on top of it.
  const down = (): void => { if (navigation.canGoBack()) navigation.dispatch(StackActions.popToTop()); };
  if (own?.name === 'TimeHome') { down(); return; }
  const kept = how === 'replace' && own && KEEPS.includes(own.name) ? below.lastIndexOf(own.name) : -1;
  if (kept >= 0) { navigation.dispatch(StackActions.pop(below.length - kept)); return; }
  const [name, params] = own ? [own.name, own.params] : ['Site', { href }];
  if (how === 'tab') down();
  navigation.dispatch(how === 'replace' ? StackActions.replace(name, params) : StackActions.push(name, how === 'tab' ? { ...params, still: true } : params));
}

export function useGo(): (href: string, how?: Way) => void {
  const navigation = useNavigation();
  const signedIn = useAuth().status === 'authenticated';
  return useCallback((href: string, how?: Way) => openHref(navigation as Dispatch, href, signedIn, how), [navigation, signedIn]);
}

export function useBack(): () => void {
  const navigation = useNavigation();
  return useCallback(() => { if (navigation.canGoBack()) navigation.goBack(); }, [navigation]);
}
