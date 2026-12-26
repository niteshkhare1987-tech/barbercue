import { useCallback, useEffect, useState } from 'react';
import { Alert, View, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Language, NOTIFICATION_PATHS, isCustomerActivityType, notificationTypeLabel, type NotificationDto } from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { isCreditsEnabled } from '../lib/feature-flags';
import { useAssistantEnabled } from '../lib/use-assistant-enabled';
import { useLanguage } from '../lib/language-context';
import { useThemeChoice, type ThemeChoice } from '../lib/theme-mode';
import { useBack, useGo } from './go';
import { Icon, type IconName } from './icons';
import { SIDE, useLook } from './look';
import { Nav } from './Nav';
import { Bar, Chip, Frame, Ghost, Logo, Quiet, Row, T, Tap, Title } from './parts';
import { useSay } from './say';
import { lastViewedLabel } from '../lib/customer-dashboard';

const SHOP_MESSAGES: string[] = ['shop.offer', 'shop.win_back', 'shop.package', 'booking.time_open'];

function Line({ title, note, icon, onPress }: { title: string; note?: string; icon?: IconName; onPress: () => void }) {
  const look = useLook();
  return (
    <Tap role="link" onPress={onPress} label={note ? `${title}, ${note}` : title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, borderBottomWidth: 1, borderBottomColor: look.line, paddingVertical: 8 }}>
      {icon ? <Icon name={icon} color={look.ink} /> : null}
      <View style={{ flex: 1 }}><T size={18} weight={600}>{title}</T>{note ? <T size={15} color={look.mut}>{note}</T> : null}</View>
      <Icon name="next" size={18} color={look.mut} />
    </Tap>
  );
}

function Languages() {
  const { language, setLanguage } = useLanguage();
  return (
    <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
      {([[Language.EN, 'English'], [Language.HI, 'हिंदी'], [Language.HINGLISH, 'Hinglish']] as const).map(([id, name]) => <Chip key={id} title={name} on={language === id} onPress={() => setLanguage(id)} />)}
    </Row>
  );
}

/** Everything else, at the end of a guest's home. */
export function Links({ style }: { style?: StyleProp<ViewStyle> }) {
  const { say } = useSay();
  const go = useGo();
  return (
    <View style={style}>
      <Title>{say('More on FastQue', 'FastQue पर और भी')}</Title>
      <Line title={say('Offers near you', 'आपके आसपास के ऑफ़र')} onPress={() => go('/offers')} />
      <Line title={say('Home services', 'घर पर सर्विस')} onPress={() => go('/home-services')} />
      <Line title={say('Jobs in salons', 'सैलून में नौकरी')} onPress={() => go('/talent')} />
      <Line title={say('Do you run a salon?', 'आपका सैलून है?')} note={say('Bring it to FastQue', 'उसे FastQue पर लाएँ')} onPress={() => go('/dashboard/register-shop')} />
      <Line title={say('Sign in as salon owner or staff', 'सैलून मालिक या स्टाफ़ साइन इन')} onPress={() => go('/owner/login')} />
      <Line title={say('Help and contact', 'मदद और संपर्क')} onPress={() => go('/contact-us')} />
      <Line title={say('Terms and policies', 'नियम और नीतियाँ')} onPress={() => go('/legal')} />
      <Languages />
    </View>
  );
}

/** "You": every page of the customer, in one calm list. */
export default function Menu() {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const assistant = useAssistantEnabled();
  const { user, logout, status } = useAuth();
  // Signed out: this screen has nothing left to say.
  useEffect(() => { if (status === 'unauthenticated') go('/'); }, [status, go]);
  const { choice, setChoice } = useThemeChoice();
  const themes: Array<[ThemeChoice, string]> = [['light', say('Light', 'लाइट')], ['dark', say('Dark', 'डार्क')], ['system', say('Same as phone', 'फ़ोन जैसा')]];
  const out = () => Alert.alert(say('Sign out?', 'साइन आउट करें?'), undefined, [{ text: say('Stay', 'रहने दें'), style: 'cancel' }, { text: say('Sign out', 'साइन आउट'), style: 'destructive', onPress: () => void logout() }]);
  const group = { marginTop: 28 } as const;
  return (
    <Frame nav={<Nav on="you" />}>
      <View style={{ paddingHorizontal: SIDE, minHeight: 48, justifyContent: 'center' }}><Logo /></View>
      <View style={{ paddingHorizontal: SIDE, paddingTop: 10 }}>
        <T size={34} weight={700} height={1.1} numberOfLines={2} accessibilityRole="header">{user?.displayName?.trim() || say('You', 'आप')}</T>
        {user?.phone || user?.email ? <T color={look.mut} numberOfLines={1}>{user.phone ?? user.email}</T> : null}
        <View style={{ marginTop: 14 }}>
          <Line icon="user" title={say('Profile and settings', 'प्रोफ़ाइल और सेटिंग')} note={say('Name, phone, address, password', 'नाम, फ़ोन, पता, पासवर्ड')} onPress={() => go('/account/profile')} />
          <Line icon="lock" title={say('Security', 'सुरक्षा')} onPress={() => go('/account/security')} />
          <Line icon="bell" title={say('Notifications', 'सूचनाएँ')} onPress={() => go('/account/notifications')} />
          <Line icon="chat" title={say('Messages', 'संदेश')} onPress={() => go('/account/messages')} />
          <Line icon="heart" title={say('Saved salons', 'सेव किए सैलून')} onPress={() => go('/account/favorites')} />
        </View>
        <Title style={group}>{say('Your visits', 'आपकी विज़िट')}</Title>
        <Line title={say('Live turn', 'लाइव बारी')} onPress={() => go('/account/live-queue')} />
        <Line title={say('Bookings', 'बुकिंग')} onPress={() => go('/account/bookings')} />
        <Line title={say('Packages', 'पैकेज')} onPress={() => go('/account/packages')} />
        <Line title={say('Invoices', 'बिल')} onPress={() => go('/account/invoices')} />
        <Line title={say('Reviews', 'रिव्यू')} onPress={() => go('/account/reviews')} />
        {isCreditsEnabled() ? <Line title={say('Rewards and gifts', 'रिवॉर्ड और गिफ़्ट')} onPress={() => go('/account/rewards')} /> : null}
        <Title style={group}>{say('Discover', 'और देखें')}</Title>
        <Line title={say('AI Style Advisor', 'AI स्टाइल एडवाइज़र')} onPress={() => go('/style-advisor')} />
        <Line title={say('My looks', 'मेरे लुक')} onPress={() => go('/account/style-gallery')} />
        <Line title={say('Services in your city', 'आपके शहर की सर्विस')} onPress={() => go('/account/services')} />
        <Line title={say('Offers', 'ऑफ़र')} onPress={() => go('/offers')} />
        <Line title={say('Home services', 'घर पर सर्विस')} onPress={() => go('/account/home-services')} />
        <Line title={say('Work and jobs', 'काम और नौकरी')} onPress={() => go('/account/recruitment')} />
        {assistant ? <Line title={say('FastQue Assistant', 'FastQue असिस्टेंट')} onPress={() => go('/assistant')} /> : null}
        <Title style={group}>{say('Look', 'दिखावट')}</Title>
        <Row style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>{themes.map(([id, name]) => <Chip key={id} title={name} on={choice === id || (id === 'light' && choice === 'designed')} onPress={() => setChoice(id)} />)}</Row>
        <Title style={group}>{say('Language', 'भाषा')}</Title>
        <Languages />
        <Title style={group}>{say('Help', 'मदद')}</Title>
        <Line title={say('Report a problem', 'समस्या बताएँ')} onPress={() => go('/issue-dropbox')} />
        <Line title={say('Contact FastQue', 'FastQue से संपर्क')} onPress={() => go('/contact-us')} />
        <Line title={say('Do you run a salon?', 'आपका सैलून है?')} onPress={() => go('/dashboard/register-shop')} />
        <Line title={say('Privacy policy', 'प्राइवेसी पॉलिसी')} onPress={() => go('/privacy-policy')} />
        <Line title={say('Terms and policies', 'नियम और नीतियाँ')} onPress={() => go('/legal')} />
        <Line title={say('Make a complaint', 'शिकायत करें')} onPress={() => go('/grievance')} />
        <Tap onPress={out} label={say('Sign out', 'साइन आउट')} style={{ minHeight: 60, justifyContent: 'center', marginTop: 10 }}><T size={18} weight={700} color={look.pink}>{say('Sign out', 'साइन आउट')}</T></Tap>
      </View>
    </Frame>
  );
}

/** What happened: a customer who also runs a shop sees only their own visits' news here. */
export function News() {
  const { say, language } = useSay();
  const look = useLook();
  const go = useGo();
  const back = useBack();
  const [items, setItems] = useState<NotificationDto[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  const base = `${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}`;
  const load = useCallback(async (cursor?: string) => {
    try {
      const r = await apiFetch<{ items: NotificationDto[]; nextCursor: string | null }>(`${base}${cursor ? `?cursor=${cursor}` : ''}`);
      const mine = r.items.filter((n) => isCustomerActivityType(n.type));
      setItems((now) => (cursor ? [...(now ?? []), ...mine] : mine));
      setNext(r.nextCursor);
      setFailed(false);
    } catch { if (!cursor) setFailed(true); }
  }, [base]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const open = (n: NotificationDto) => {
    if (!n.readAt) {
      setItems((now) => now?.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)) ?? null);
      void apiFetch(`${NOTIFICATION_PATHS.notifications}/${n.id}/${NOTIFICATION_PATHS.read}`, { method: 'POST' }).catch(() => undefined);
    }
    if (n.deepLink) go(/^https?:/.test(n.deepLink) ? n.deepLink : `/${n.deepLink.replace(/^\/+/, '')}`);
  };
  const readAll = () => {
    setItems((now) => now?.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })) ?? null);
    void apiFetch(`${base}/${NOTIFICATION_PATHS.readAll}`, { method: 'POST' }).catch(() => undefined);
  };
  const unread = items?.some((n) => !n.readAt);
  return (
    <Frame>
      <Bar title={say('Notifications', 'सूचनाएँ')} onBack={back} />
      <View style={{ paddingHorizontal: SIDE, paddingTop: 8 }}>
        {unread ? <Tap onPress={readAll} label={say('Mark all as read', 'सब पढ़ा हुआ करें')} style={{ minHeight: 44, justifyContent: 'center' }}><T weight={700} color={look.pink}>{say('Mark all as read', 'सब पढ़ा हुआ करें')}</T></Tap> : null}
        {failed && !items ? <Quiet title={say('Could not load this', 'यह लोड नहीं हो सका')} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} />
          : items === null ? [0, 1, 2].map((i) => <Ghost key={i} style={{ height: 76, marginBottom: 10 }} />)
            : !items.length ? <Quiet title={say('Nothing new', 'कुछ नया नहीं')} text={say('News about your visits will appear here.', 'आपकी विज़िट की ख़बर यहाँ दिखेगी।')} />
              : items.map((n) => (
                <Tap key={n.id} onPress={() => open(n)} label={notificationTypeLabel(language, n.type)} style={{ flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: look.line }}>
                  <View style={{ width: 9, height: 9, borderRadius: 5, marginTop: 7, backgroundColor: n.readAt ? 'transparent' : look.pink }} />
                  <View style={{ flex: 1 }}>
                    <T size={17} weight={700}>{notificationTypeLabel(language, n.type)}</T>
                    {/* Same as the website's bell: which shop, and which time. */}
                    {SHOP_MESSAGES.includes(n.type) && typeof n.payload?.serviceName === 'string' ? <T size={15}>{n.payload.serviceName}</T> : null}
                    <T size={15} color={look.mut}>{lastViewedLabel(n.createdAt, language)}</T>
                  </View>
                </Tap>
              ))}
        {next && items?.length ? <Tap onPress={() => void load(next)} label={say('Show older', 'पुरानी दिखाएँ')} style={{ minHeight: 56, justifyContent: 'center' }}><T weight={700} color={look.pink}>{say('Show older', 'पुरानी दिखाएँ')}</T></Tap> : null}
      </View>
    </Frame>
  );
}
