import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, BackHandler, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Language, legalText, type LegalText, type TermsDocument } from '@barbercue/shared';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useLanguage } from '../lib/language-context';
import { useTerms } from '../lib/terms';
import { Icon } from './icons';
import { ON, SIDE, useLook } from './look';
import { Chip, Go, Logo, Row, T, Tap, Wrong } from './parts';
import { useGo } from './go';
import { useSay } from './say';

/** The wording is long: it is loaded only when somebody has to read it. */
const documentOf = (id: TermsDocument) => (require('@barbercue/shared/dist/legal/documents') as typeof import('@barbercue/shared/dist/legal/documents')).TERMS[id];
const open = (page: string) => void Linking.openURL(`https://fastque.com${page}`).catch(() => undefined);

const WORDS: Record<TermsDocument, { why: LegalText; tick: LegalText }> = {
  OWNER_TERMS: {
    why: ['Please read this once and accept it. Your dashboard opens right after.', 'कृपया इसे एक बार पढ़कर स्वीकार करें। उसके तुरंत बाद आपका डैशबोर्ड खुल जाएगा।'],
    tick: ['I have read the Terms for Shop Owners and agree to them. I own this business or am allowed to accept for it.', 'मैंने दुकान मालिकों के नियम और शर्तें पढ़ ली हैं और उनसे सहमत हूँ। यह व्यवसाय मेरा है या मुझे इसकी तरफ़ से स्वीकार करने का अधिकार है।'],
  },
  CUSTOMER_TERMS: {
    why: ['Please read this once and accept it to go on.', 'आगे बढ़ने के लिए कृपया इसे एक बार पढ़कर स्वीकार करें।'],
    tick: ['I am 18 or older. I have read the Terms for Customers and agree to them.', 'मेरी उम्र 18 साल या ज़्यादा है। मैंने ग्राहकों के नियम और शर्तें पढ़ ली हैं और उनसे सहमत हूँ।'],
  },
};

/** Lies over the whole app until a shop owner or customer has accepted their terms once. What is behind keeps its place. */
export function TermsGate({ children }: { children: ReactNode }) {
  const { document, state, accept } = useTerms();
  const covered = state === 'ask' || (state === 'checking' && document === 'OWNER_TERMS');
  const look = useLook();
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={covered}>{children}</View>
      {!covered ? null : state === 'ask' && document
        ? <Ask key={document} id={document} accept={accept} />
        : <View style={[StyleSheet.absoluteFill, styles.over, { backgroundColor: look.bg, alignItems: 'center', justifyContent: 'center' }]}><ActivityIndicator color={look.pink} size="large" /></View>}
    </View>
  );
}

function Ask({ id, accept }: { id: TermsDocument; accept: (language: Language) => Promise<void> }) {
  const look = useLook();
  const safe = useSafeAreaInsets();
  const { logout } = useAuth();
  const app = useLanguage();
  const [language, setLanguage] = useState<Language>(app.language);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const doc = useMemo(() => documentOf(id), [id]);
  const t = (text: LegalText): string => legalText(text, language);
  const words = WORDS[id];

  // The back button must not bring the covered screen to life behind this one.
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => { BackHandler.exitApp(); return true; });
    return () => back.remove();
  }, []);

  const go = async () => {
    setBusy(true);
    setError(null);
    try { await accept(language); } catch (e) {
      setError(e instanceof ApiError && e.code === 'TERMS_CHANGED'
        ? t(['The terms have changed. Please close the app and open it again.', 'शर्तें बदल गई हैं। कृपया ऐप बंद करके फिर से खोलें।'])
        : t(['This could not be saved. Please check your internet and try again.', 'यह सेव नहीं हो पाया। कृपया इंटरनेट देखें और फिर कोशिश करें।']));
      setBusy(false);
    }
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.over, { backgroundColor: look.bg }]} accessibilityViewIsModal>
      <StatusBar style={look.dark ? 'light' : 'dark'} />
      <Row style={{ paddingTop: safe.top + 8, paddingHorizontal: SIDE, paddingBottom: 8, justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: look.line }}>
        <Logo />
        <Tap onPress={() => void logout()} label={t(['Sign out', 'साइन आउट'])} style={{ minHeight: 44, justifyContent: 'center' }}><T weight={600} color={look.mut}>{t(['Sign out', 'साइन आउट'])}</T></Tap>
      </Row>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: 16, paddingBottom: 32 }}>
        <Row style={{ gap: 8, flexWrap: 'wrap' }}>
          {([[Language.EN, 'English'], [Language.HI, 'हिंदी'], [Language.HINGLISH, 'Hinglish']] as const).map(([code, name]) => <Chip key={code} title={name} on={language === code} onPress={() => setLanguage(code)} />)}
        </Row>
        <T size={32} weight={700} height={1.12} accessibilityRole="header" style={{ marginTop: 20 }}>{t(doc.title)}</T>
        <T size={18} color={look.mut} style={{ marginTop: 6 }}>{t(words.why)}</T>
        <View style={{ marginTop: 20, padding: 18, borderRadius: 20, backgroundColor: look.soft, gap: 12 }}>
          <T size={20} weight={700} accessibilityRole="header">{t(['In short', 'थोड़े शब्दों में'])}</T>
          {doc.short.map((point, i) => <Row key={i} style={{ gap: 10, alignItems: 'flex-start' }}><Icon name="check" size={18} color={look.pink} width={2.4} /><T style={{ flex: 1 }} height={1.4}>{t(point)}</T></Row>)}
        </View>
        <T height={1.45} style={{ marginTop: 20 }}>{t(doc.lead)}</T>
        {doc.sections.map((section, n) => (
          <View key={section.id} style={{ marginTop: 26, gap: 10 }}>
            <T size={20} weight={700} accessibilityRole="header">{`${n + 1}. ${t(section.title)}`}</T>
            {section.body.map((block, i) => ('list' in block
              ? <View key={i} style={{ gap: 8 }}>{block.list.map((item, k) => <Row key={k} style={{ gap: 10, alignItems: 'flex-start' }}><View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 9, backgroundColor: look.pink }} /><T style={{ flex: 1 }} height={1.45}>{t(item)}</T></Row>)}</View>
              : 'heading' in block ? <T key={i} size={17} weight={700}>{t(block.heading)}</T>
                : 'cookieChoice' in block ? null : <T key={i} height={1.45}>{t(block)}</T>))}
          </View>
        ))}
      </ScrollView>
      <View style={{ paddingHorizontal: SIDE, paddingTop: 12, paddingBottom: Math.max(safe.bottom, 14), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: look.line, backgroundColor: look.bg }}>
        {error ? <Wrong text={error} style={{ marginBottom: 10 }} /> : null}
        <Tap role="checkbox" selected={ticked} onPress={() => setTicked((now) => !now)} label={t(words.tick)} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', minHeight: 48, paddingVertical: 4 }}>
          <View style={{ width: 28, height: 28, borderRadius: 9, borderWidth: 2, borderColor: ticked ? look.pink : look.mut, backgroundColor: ticked ? look.pink : look.bg, alignItems: 'center', justifyContent: 'center' }}>{ticked ? <Icon name="check" size={18} color={ON} width={3} /> : null}</View>
          <T size={16} weight={600} style={{ flex: 1 }}>{t(words.tick)}</T>
        </Tap>
        <Go title={t(['Accept and continue', 'स्वीकार करें और आगे बढ़ें'])} disabled={!ticked} busy={busy} onPress={() => void go()} style={{ marginTop: 10 }} />
        <Row style={{ flexWrap: 'wrap', columnGap: 18 }}>
          <Tap role="link" onPress={() => open('/privacy-policy')} label={t(['Privacy policy', 'प्राइवेसी पॉलिसी'])} style={{ minHeight: 44, justifyContent: 'center' }}><T size={15} weight={600} color={look.pink}>{t(['Privacy policy', 'प्राइवेसी पॉलिसी'])}</T></Tap>
          <Tap role="link" onPress={() => open('/legal')} label={t(['All policies', 'सभी नीतियाँ'])} style={{ minHeight: 44, justifyContent: 'center' }}><T size={15} weight={600} color={look.pink}>{t(['All policies', 'सभी नीतियाँ'])}</T></Tap>
        </Row>
      </View>
    </View>
  );
}

/** Under a guest's button: what they agree to by going on. */
export function Agree() {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const link = (title: string, page: string) => <T size={14} weight={600} color={look.pink} accessibilityRole="link" onPress={() => go(page)}>{title}</T>;
  return (
    <T size={14} color={look.mut} height={1.4} style={{ marginTop: 10, textAlign: 'center' }}>
      {say('By continuing you agree to our ', 'आगे बढ़ने का मतलब है कि आप हमारी शर्तें मानते हैं: ')}{link(say('Terms', 'शर्तें'), '/terms')}{'. '}{link(say('Privacy policy', 'प्राइवेसी पॉलिसी'), '/privacy-policy')}
    </T>
  );
}

const styles = StyleSheet.create({ over: { zIndex: 50, elevation: 50 } });
