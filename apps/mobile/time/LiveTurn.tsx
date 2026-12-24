import { useCallback, useEffect, useState } from 'react';
import { Alert, Animated, Linking, Share, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { QueueEntryDetailDto } from '@barbercue/shared';
import { openDirections } from '../lib/booking-actions';
import { connectApi, connectErrorText } from '../lib/connect';
import { useLanguage } from '../lib/language-context';
import type { TimeParams } from '../lib/time-routes';
import { useQueueTicket } from '../lib/use-queue-ticket';
import { queueShareWhatsAppText, whatsappLink, whatsappNumber } from '../lib/whatsapp';
import { advice } from './advice';
import { useKmTo, useSalonById, useTicket } from './data';
import { useBack, useGo } from './go';
import { Icon, Wave, type IconName } from './icons';
import { BRAND, HOT, ON, SIDE, useLook } from './look';
import { Bar, Frame, Ghost, Go, Num, Quiet, Round, Row, Seats, Sheet, T, Tap, Wrong } from './parts';
import { Rate } from './Rate';
import { useSay } from './say';

/** The screen fills up with colour as the chair comes closer. */
export default function LiveTurn() {
  const params = useRoute<RouteProp<TimeParams, 'TimeTurn'>>().params;
  const { say, mid } = useSay();
  const { t } = useLanguage();
  const look = useLook();
  const go = useGo();
  const back = useBack();
  const safe = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { ticket, loaded, failed, change, reload } = useTicket(params?.salonId);
  const [left, setLeft] = useState(false);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const onChange = useCallback((entry: QueueEntryDetailDto | null) => change(entry), [change]);
  const entry = ticket?.entry ?? null;
  const live = useQueueTicket({ entry, onEntryChange: onChange, guestAccessToken: ticket?.token, live: focused });
  const salon = useSalonById(entry?.salonId);
  const km = useKmTo(entry?.status === 'WAITING' ? salon : null);
  const minutes = entry?.status === 'WAITING' ? entry.estimatedWaitMinutes : null;
  const scale = Math.min(1.1, width / 412, height / 860);
  // 45 minutes and more: the colour starts low. At the turn it reaches the top.
  const paper = Math.round((118 + 112 * (entry?.status === 'WAITING' ? Math.min(1, (minutes ?? 20) / 45) : 0)) * Math.max(0.85, scale));
  const [rise] = useState(() => new Animated.Value(paper));
  useEffect(() => { Animated.timing(rise, { toValue: paper, duration: 900, useNativeDriver: false }).start(); }, [rise, paper]);

  if (!entry) {
    return (
      <Frame>
        <Bar title={say('Live turn', 'लाइव बारी')} onBack={back} />
        <View style={{ padding: SIDE }}>
          {!loaded ? <><Ghost style={{ height: 120 }} /><Ghost style={{ height: 320, marginTop: 16 }} /></>
            : failed ? <Quiet title={say('No connection', 'इंटरनेट नहीं है')} text={say('Your place in the line is safe. It will show here again when you are online.', 'लाइन में आपकी जगह सुरक्षित है। इंटरनेट आते ही यहाँ दिखेगी।')} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void reload()} />
              : (
                <>
                  <T size={38} weight={700} height={1.12}>{left ? say('You left the line', 'आप लाइन से हट गए') : say('You are not in a line', 'आप किसी लाइन में नहीं हैं')}</T>
                  <T size={18} color={look.mut} style={{ marginTop: 8 }}>{say('Find a salon with a free chair and join from here.', 'खाली कुर्सी वाला सैलून खोजें और यहीं से लाइन में लगें।')}</T>
                  <Go title={say('See who is free', 'देखें कौन खाली है')} icon="arrow" onPress={() => go('/search', 'replace')} style={{ marginTop: 24 }} />
                </>
              )}
        </View>
      </Frame>
    );
  }

  const ahead = Math.max(0, (entry.position ?? 1) - 1);
  const now = advice(entry, km, salon?.name ?? null, say);
  const range = entry.estimatedWaitRangeMinutes;
  const done = !['WAITING', 'CALLED', 'IN_SERVICE'].includes(entry.status);
  const leave = () => Alert.alert(t.cancelLiveQueueConfirmTitle, t.cancelLiveQueueConfirmMessage, [
    { text: t.keepMyPlaceAction, style: 'cancel' },
    { text: t.confirmCancelLiveQueueAction, style: 'destructive', onPress: () => void live.cancel().then((ok) => { if (ok) setLeft(true); }) },
  ]);
  const message = async () => {
    if (ticket?.token) { void Linking.openURL(whatsappLink(`Hello, my FastQue Live Queue token is #${entry.tokenNumber}. `, live.shopPhone)).catch(() => undefined); return; }
    try { const chat = await connectApi<{ id: string }>('me/conversations', 'POST', { queueEntryId: entry.id }); go(`/account/messages?c=${encodeURIComponent(chat.id)}`); } catch (e) { Alert.alert(say('Message', 'संदेश'), connectErrorText(e)); }
  };
  const buttons: Array<[IconName, string, () => void]> = [
    ...(salon ? [['nav', say('Directions', 'रास्ता'), () => void openDirections({ salonLat: salon.lat, salonLng: salon.lng, salonAddress: salon.addressLine, salonName: salon.name }).catch(() => undefined)] as [IconName, string, () => void]] : []),
    ...(live.shopPhone ? [['phone', say('Call', 'कॉल'), () => void Linking.openURL(`tel:${live.shopPhone}`).catch(() => undefined)] as [IconName, string, () => void]] : []),
    ...(!ticket?.token || whatsappNumber(live.shopPhone) ? [['chat', say('Message', 'संदेश'), () => void message()] as [IconName, string, () => void]] : []),
  ];
  const share = () => void Share.share({ message: queueShareWhatsAppText({ salonName: salon?.name, tokenNumber: entry.tokenNumber, position: entry.position, waitMin: range?.min ?? null, waitMax: range?.max ?? null }) }).catch(() => undefined);
  const chair = [entry.assignedStaffName, entry.assignedChairLabel].filter(Boolean).join(', ');
  const added = (entry.addOns ?? []).map((a) => `${a.name} (+${a.durationMinutes} ${t.minutesAbbrev})`).join(', ');
  return (
    <Frame over scroll={false}>
      <Animated.ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }} showsVerticalScrollIndicator={false} bounces={false}>
        <View style={{ paddingTop: safe.top + 8 }}>
          <Bar title={say(`Token ${entry.tokenNumber}`, `टोकन ${entry.tokenNumber}`)} onBack={back} right={entry.status === 'WAITING' ? <Round icon="share" label={say('Share my place', 'मेरी जगह शेयर करें')} onPress={share} /> : undefined} />
        </View>
        <Animated.View style={{ minHeight: rise, paddingHorizontal: SIDE, paddingTop: 20 }} accessibilityLiveRegion="polite">
          <T size={34} weight={700} height={1.12} accessibilityRole="header">{now.title}</T>
          <T size={18} color={look.mut} style={{ marginTop: 5 }}>{now.text}</T>
          {live.turnAlert ? <Tap onPress={live.dismissTurnAlert} label={entry.turnApproaching ? t.turnAlmostHereToast : t.waitChangedToast} style={{ marginTop: 10, borderRadius: 14, padding: 12, backgroundColor: look.warnSoft }}><T weight={600} color={look.warn}>{entry.turnApproaching ? t.turnAlmostHereToast : t.waitChangedToast}</T></Tap> : null}
        </Animated.View>
        <View style={[{ flexGrow: 1, marginTop: 8 }, BRAND]}>
          <Wave width={width} color={look.bg} />
          <View style={{ flexGrow: 1, paddingHorizontal: SIDE, paddingBottom: Math.max(safe.bottom, 16) + 8, justifyContent: 'space-between' }}>
            <View style={{ paddingTop: 10 }}>
              {minutes !== null ? (
                <>
                  <View accessible accessibilityLabel={say(`${minutes} minutes to your chair`, `आपकी कुर्सी तक ${minutes} मिनट`)}><Num size={Math.round((minutes > 99 ? 180 : 236) * scale)} color={ON} style={{ marginLeft: -10 }}>{minutes}</Num></View>
                  <T size={25} weight={600} color={ON} style={{ marginTop: 18 }}>{mid('minutes to your chair', 'मिनट में आपकी बारी')}</T>
                  {range && range.max > range.min ? <T size={17} color={ON}>{say(`Estimate: ${range.min} to ${range.max} minutes`, `अनुमान: ${range.min} से ${range.max} मिनट`)}</T> : null}
                </>
              ) : <T size={Math.round(64 * scale)} weight={700} color={ON} height={1.04} style={{ marginTop: 16 }}>{entry.status === 'CALLED' ? say('Go in now', 'अंदर जाइए') : entry.status === 'IN_SERVICE' ? say('In the chair', 'कुर्सी पर') : done ? say('Done', 'पूरा हुआ') : say('In line', 'लाइन में')}</T>}
              {chair && !done ? <T size={20} weight={600} color={ON} style={{ marginTop: 10 }}>{chair}</T> : null}
              {entry.status === 'WAITING' ? <Row style={{ justifyContent: 'space-between', marginTop: 26 }}><Seats ahead={ahead} size={34} color={ON} you={say('You', 'आप')} /><T size={17} weight={600} color={ON}>{ahead ? say(`${ahead} ahead`, `${ahead} आगे`) : ''}</T></Row> : null}
              {entry.serviceName ? <T size={17} color={ON} style={{ marginTop: 18 }}>{[entry.serviceName, entry.preferredStaffName ? say(`with ${entry.preferredStaffName}`, `${entry.preferredStaffName} के साथ`) : null].filter(Boolean).join(' ')}</T> : null}
              {added ? <T size={16} color={ON}>{say(`Added at the salon: ${added}`, `सैलून पर जोड़ी गई: ${added}`)}</T> : null}
            </View>
            {done ? (
              <View style={{ marginTop: 28, gap: 14 }}>
                {entry.status === 'COMPLETED' ? <Rate entryId={entry.id} token={ticket?.token} /> : null}
                <Go white title={say('Back to home', 'होम पर जाएँ')} onPress={() => go('/')} />
              </View>
            ) : (
              <View style={{ marginTop: 28 }}>
                <Row style={{ gap: 10 }}>
                  {buttons.map(([icon, title, onPress], i) => (
                    <Tap key={title} onPress={onPress} label={title} style={[{ flexGrow: 1, flexShrink: 1, minHeight: 56, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 3 }, i ? { borderWidth: 2, borderColor: 'rgba(255,255,255,.8)' } : { backgroundColor: ON }]}>
                      <Icon name={icon} size={18} color={i ? ON : HOT} /><T size={15} weight={700} color={i ? ON : HOT} numberOfLines={1} maxFontSizeMultiplier={1.05} style={{ flexShrink: 1 }}>{title}</T>
                    </Tap>
                  ))}
                </Row>
                {live.cancelError ? <Wrong text={live.cancelError} style={{ marginTop: 12 }} /> : null}
                {live.canCancel ? <Tap onPress={leave} disabled={live.cancelling} label={say('Leave the line', 'लाइन छोड़ें')} style={{ minHeight: 52, alignItems: 'center', justifyContent: 'center', marginTop: 6 }}><T weight={600} color={ON}>{live.cancelling ? say('Leaving…', 'हट रहे हैं…') : say('Leave the line', 'लाइन छोड़ें')}</T></Tap> : null}
              </View>
            )}
          </View>
        </View>
      </Animated.ScrollView>
      <Arrived open={live.arrivalOpen} busy={live.responding} error={live.arrivalError} reply={live.replyArrival} />
    </Frame>
  );
}

/** The salon asks: this stays until it is answered. */
function Arrived({ open, busy, error, reply }: { open: boolean; busy: boolean; error: string | null; reply: (arrived: boolean) => Promise<void> }) {
  const { say } = useSay();
  return (
    <Sheet open={open} title={say('Are you at the salon?', 'क्या आप सैलून पहुँच गए?')} foot={<View style={{ gap: 10 }}><Go title={say('Yes, I am here', 'हाँ, पहुँच गए')} busy={busy} onPress={() => void reply(true)} /><Go plain title={say('Not yet', 'अभी नहीं')} disabled={busy} onPress={() => void reply(false)} /></View>}>
      <T size={18}>{say('Your chair is almost ready.', 'आपकी बारी पास है।')}</T>
      {error ? <Wrong text={error} style={{ marginTop: 12 }} /> : null}
    </Sheet>
  );
}
