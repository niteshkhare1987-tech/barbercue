import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../lib/auth-context';
import { tabHref, type Tab } from '../lib/time-routes';
import { useGo } from './go';
import { Icon, type IconName } from './icons';
import { useLook } from './look';
import { T, Tap } from './parts';
import { useSay } from './say';

export const NAV_HIGH = 66;
/** The bar at the bottom: four places for a guest, five for a customer. */
export function Nav({ on }: { on: Tab }) {
  const look = useLook();
  const { say } = useSay();
  const go = useGo();
  const safe = useSafeAreaInsets();
  const signedIn = useAuth().status === 'authenticated';
  const all: Array<{ tab: Tab; icon: IconName; title: string }> = [
    { tab: 'home', icon: 'home', title: say('Home', 'होम') },
    { tab: 'explore', icon: 'clock', title: say('Explore', 'खोजें') },
    ...(signedIn ? [{ tab: 'visits' as const, icon: 'cal' as const, title: say('Visits', 'विज़िट') }] : []),
    { tab: 'styles', icon: 'face', title: say('Styles', 'स्टाइल') },
    { tab: 'you', icon: 'user', title: signedIn ? say('You', 'आप') : say('Sign in', 'साइन इन') },
  ];
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', minHeight: NAV_HIGH + safe.bottom, paddingBottom: safe.bottom, paddingHorizontal: 8, backgroundColor: look.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: look.line }}>
      {all.map(({ tab, icon, title }) => (
        <Tap key={tab} role="tab" label={title} selected={tab === on} onPress={() => go(tabHref(tab, signedIn), 'tab')} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingTop: 6 }}>
          <Icon name={icon} size={26} color={tab === on ? look.pink : look.mut} />
          <T size={13} weight={600} color={tab === on ? look.pink : look.mut} numberOfLines={1} maxFontSizeMultiplier={1.15}>{title}</T>
        </Tap>
      ))}
    </View>
  );
}
