import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Share, View } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import {
  BOOKING_PATHS, DISCOVERY_PATHS, REVIEW_PATHS, SALON_BOOKING_INFO_PATHS, addZonedCalendarDays, computeCancellationCharge, formatZonedCalendarDate, isCustomerBookingUpcoming, zonedDateKey,
  type AvailabilitySlotDto, type BookingDetailDto, type CancelBookingResponseDto, type CancellationPolicyDto, type InvoiceListDto, type InvoiceSummaryDto, type ReviewDetailDto,
} from '@barbercue/shared';
import { ApiError, apiDownloadFile, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { openDirections, salonPageUrl } from '../lib/booking-actions';
import { connectApi, connectErrorText } from '../lib/connect';
import { newIdempotencyKey } from '../lib/idempotency';
import { getRealtimeSocket } from '../lib/realtime';
import type { TimeParams } from '../lib/time-routes';
import { flowHref, money, salonHref, useSaved } from './data';
import { useBack, useGo } from './go';
import { Icon, type IconName } from './icons';
import { BRAND, HOT, ON, SIDE, useLook } from './look';
import { clockAt } from './moment';
import { Bar, Field, Frame, Ghost, Go, Num, Quiet, Round, Row, Sheet, Strip, T, Tap, Title, Wrong } from './parts';
import { isFree, slotsOn } from './salon-data';
import { useSay } from './say';
import { canChange, canCheckIn, dayText, endOf, servicesText, shortId, untilText } from './visit-data';

const one = (id: string, rest = ''): string => `${BOOKING_PATHS.bookings}/${id}${rest && `/${rest}`}`;

/** One booked visit: when to be there, how to get there, and everything that can still be changed. */
export default function Visit() {
  const { id } = useRoute<RouteProp<TimeParams, 'TimeVisit'>>().params;
  const { status } = useAuth();
  const { say } = useSay();
  const go = useGo();
  const back = useBack();
  const [visit, setVisit] = useState<BookingDetailDto | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => apiFetch<BookingDetailDto>(one(id)).then((v) => { setVisit(v); setFailed(null); }).catch((e: unknown) => setFailed(e instanceof ApiError ? e.message : say('Check your internet and try again.', 'इंटरनेट देखें और फिर कोशिश करें।'))), [id, say]);
  useFocusEffect(useCallback(() => { if (status === 'authenticated') void load(); }, [load, status]));
  useEffect(() => {
    if (status !== 'authenticated') return undefined;
    const socket = getRealtimeSocket();
    const again = () => void load();
    socket.on('booking.corrected', again);
    return () => { socket.off('booking.corrected', again); };
  }, [load, status]);
  if (visit) return <Shown visit={visit} change={setVisit} reload={load} />;
  return (
    <Frame>
      <Bar title={say('Your visit', 'आपकी विज़िट')} onBack={back} />
      <View style={{ padding: SIDE }}>
        {status === 'unauthenticated' ? <Quiet title={say('Sign in to see your visits', 'अपनी विज़िट देखने के लिए साइन इन करें')} action={say('Sign in', 'साइन इन')} onPress={() => go(`/login?next=${encodeURIComponent(`/account/bookings?visit=${id}`)}`, 'replace')} />
          : failed ? <Quiet title={say('This visit could not be opened', 'यह विज़िट नहीं खुल सकी')} text={failed} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} />
            : <><Ghost style={{ height: 230, borderRadius: 28 }} /><Ghost style={{ height: 56, marginTop: 16 }} /><Ghost style={{ height: 160, marginTop: 16 }} /></>}
      </View>
    </Frame>
  );
}

function Shown({ visit, change, reload }: { visit: BookingDetailDto; change: (v: BookingDetailDto) => void; reload: () => Promise<void> }) {
  const { say, locale } = useSay();
  const look = useLook();
  const go = useGo();
  const back = useBack();
  const [sheet, setSheet] = useState<'time' | 'cancel' | null>(null);
  const [busy, setBusy] = useState<'in' | 'bill' | 'chat' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { saved, allowed, toggle } = useSaved(visit.salonId);
  const salon = { countryCode: visit.salonCountryCode, citySlug: visit.citySlug, slug: visit.salonSlug, currency: visit.currency };
  const ahead = isCustomerBookingUpcoming(visit);
  const change2 = canChange(visit);
  const end = endOf(visit.status, say, visit);
  const zone = visit.salonTimezone;
  const [time, half] = clockAt(visit.slotStart, zone, true).split(' ');
  const ink = ahead ? ON : look.ink;
  const invoice = useInvoice(visit);
  const services = visit.services.length ? visit.services : [{ serviceId: 'one', name: visit.serviceName, price: visit.servicePrice, durationMinutes: visit.serviceDurationMinutes }];
  const less = services.reduce((sum, s) => sum + s.price, 0) - visit.payableAmount;
  const run = async (what: 'in' | 'bill' | 'chat', work: () => Promise<void>, text: (e: unknown) => string) => {
    setBusy(what);
    setError(null);
    try { await work(); } catch (e) { setError(text(e)); } finally { setBusy(null); }
  };
  const said = (fallback: string) => (e: unknown) => (e instanceof ApiError ? e.message : fallback);
  const checkIn = () => void run('in', async () => {
    await apiFetch(one(visit.id, BOOKING_PATHS.checkIn), { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() } });
    go('/account/live-queue', 'replace');
  }, said(say('Could not check in. Please try again.', 'चेक इन नहीं हो सका। दोबारा कोशिश करें।')));
  const message = () => void run('chat', async () => {
    const chat = await connectApi<{ id: string }>('me/conversations', 'POST', { bookingId: visit.id });
    go(`/account/messages?c=${encodeURIComponent(chat.id)}`);
  }, connectErrorText);
  const bill = (i: InvoiceSummaryDto) => void run('bill', async () => {
    const uri = await apiDownloadFile(`invoices/mine/${i.id}/pdf`, `${i.number}.pdf`);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sharing = require('expo-sharing') as typeof import('expo-sharing');
    if (await sharing.isAvailableAsync()) await sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: i.number, UTI: 'com.adobe.pdf' });
  }, said(say('Could not open this bill.', 'यह बिल नहीं खुल सका।')));
  const directions = () => void openDirections(visit).catch(() => undefined);
  const buttons: Array<[IconName, string, () => void]> = [
    ['nav', say('Directions', 'रास्ता'), directions],
    ...(visit.shopPhone ? [['phone', say('Call', 'कॉल'), () => void Linking.openURL(`tel:${visit.shopPhone}`).catch(() => undefined)] as [IconName, string, () => void]] : []),
    ['chat', say('Message', 'संदेश'), message],
  ];
  const again = () => go(flowHref('book', salon, { serviceId: visit.services.map((s) => s.serviceId).join(',') || null, staffId: visit.preferredStaffId }));
  const Head = (
    <View style={[{ borderRadius: 28, padding: 22, marginTop: 14 }, ahead ? BRAND : { backgroundColor: look.soft }]}>
      <Row style={{ justifyContent: 'space-between', gap: 12 }}>
        <T size={21} weight={700} color={ink} style={{ flexShrink: 1 }}>{dayText(visit.slotStart, zone, say, locale)}</T>
        <T size={17} weight={600} color={ahead ? ON : look[end.tone]} style={{ flexShrink: 1, textAlign: 'right' }}>{ahead && visit.status === 'CONFIRMED' ? untilText(visit.slotStart, say) : end.text}</T>
      </Row>
      <Row style={{ alignItems: 'flex-end', gap: 8, marginTop: 16 }}><Num size={ahead ? 112 : 72} color={ink} style={{ marginLeft: -3 }}>{time}</Num><T size={25} weight={700} color={ink} height={1}>{half}</T></Row>
      {ahead && visit.checkInDueBy ? <T size={17} weight={600} color={ON} style={{ marginTop: 20 }}>{say(`Be there by ${clockAt(visit.checkInDueBy, zone)} to keep your chair`, `कुर्सी बनी रहे, इसलिए ${clockAt(visit.checkInDueBy, zone)} तक पहुँचें`)}</T> : null}
      {ahead ? (
        <Row style={{ gap: 10, marginTop: 20 }}>
          {buttons.map(([icon, title, onPress], i) => (
            <Tap key={title} onPress={onPress} disabled={busy !== null} label={title} style={[{ flexGrow: 1, flexShrink: 1, minHeight: 54, borderRadius: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 3 }, i ? { borderWidth: 2, borderColor: 'rgba(255,255,255,.8)' } : { backgroundColor: ON }]}>
              <Icon name={icon} size={18} color={i ? ON : HOT} /><T size={15} weight={700} color={i ? ON : HOT} numberOfLines={1} maxFontSizeMultiplier={1.05} style={{ flexShrink: 1 }}>{title}</T>
            </Tap>
          ))}
        </Row>
      ) : null}
    </View>
  );
  return (
    <Frame
      refreshing={refreshing} onRefresh={() => { setRefreshing(true); void reload().finally(() => setRefreshing(false)); }}
      foot={canCheckIn(visit) ? <Go title={say('I am here: check in', 'मैं आ गया: चेक इन')} busy={busy === 'in'} onPress={checkIn} /> : ahead ? undefined : <Go title={say('Book again', 'फिर बुक करें')} onPress={again} />}
    >
      <Bar title="" onBack={back} right={<Round icon="share" label={say('Share the salon', 'सैलून शेयर करें')} onPress={() => void Share.share({ message: `${visit.salonName}\n${salonPageUrl(visit)}` }).catch(() => undefined)} />} />
      <View style={{ paddingHorizontal: SIDE }}>
        <Row style={{ gap: 8, marginTop: 6 }}>
          <Tap role="link" onPress={() => go(salonHref(salon))} label={say(`Open ${visit.salonName}`, `${visit.salonName} खोलें`)} style={{ flex: 1 }}>
            <T size={30} weight={700} height={1.12} numberOfLines={3} accessibilityRole="header">{visit.salonName}</T>
            <T color={look.mut} numberOfLines={2} style={{ marginTop: 3 }}>{visit.salonAddress}</T>
          </Tap>
          {allowed ? <Round icon="heart" filled={saved} label={saved ? say('Saved. Remove', 'सेव है। हटाएँ') : say('Save this salon', 'सैलून सेव करें')} onPress={() => void toggle()} /> : null}
        </Row>
        {Head}
        {error ? <Wrong text={error} style={{ marginTop: 14 }} /> : null}
        {visit.status === 'PENDING_PAYMENT' ? <Quiet style={{ marginTop: 14 }} title={say('This booking waits for its payment', 'इस बुकिंग का पेमेंट बाकी है')} action={say('See how to pay', 'पेमेंट का तरीका देखें')} onPress={() => go('/account/bookings?view=site')} /> : null}
        {visit.status === 'COMPLETED' ? <Review visit={visit} onGiven={() => change({ ...visit, hasReview: true })} /> : null}

        <Title style={{ marginTop: 28 }}>{say('What was booked', 'क्या बुक किया')}</Title>
        <View style={{ marginTop: 6 }}>
          {services.map((s) => (
            <Row key={s.serviceId} style={{ minHeight: 52, gap: 12, borderBottomWidth: 1, borderBottomColor: look.line }}><T size={17} weight={600} style={{ flex: 1 }}>{s.name}</T><T size={15} color={look.mut}>{say(`${s.durationMinutes} min`, `${s.durationMinutes} मिनट`)}</T><T size={17} weight={600}>{money(s.price, salon)}</T></Row>
          ))}
          {less > 0 ? <Row style={{ minHeight: 48, justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: look.line }}><T size={17} color={look.go}>{say('Offer', 'ऑफ़र')}</T><T size={17} weight={600} color={look.go}>{`- ${money(less, salon)}`}</T></Row> : null}
          <Row style={{ minHeight: 56, justifyContent: 'space-between' }}><T size={18} weight={700}>{ahead ? say('You pay', 'आपको देना है') : say('Total', 'कुल')}</T><T size={23} weight={700}>{money(visit.payableAmount, salon)}</T></Row>
        </View>
        {visit.cancellationChargeAmount ? (
          <View style={{ borderRadius: 16, padding: 16, backgroundColor: look.warnSoft, gap: 4 }}>
            <T weight={600} color={look.warn}>{say(`Cancellation charge of the salon: ${money(visit.cancellationChargeAmount, salon)}`, `सैलून का रद्द करने का शुल्क: ${money(visit.cancellationChargeAmount, salon)}`)}</T>
            {visit.shopPhone ? <T size={15} color={look.warn}>{say(`Questions about it: call ${visit.shopPhone}`, `इसके बारे में पूछें: ${visit.shopPhone}`)}</T> : null}
          </View>
        ) : null}
        <Line name={say('Barber', 'बार्बर')} value={visit.preferredStaffName ?? say('Anyone free', 'जो खाली हो')} />
        <Line name={say('Booking number', 'बुकिंग नंबर')} value={shortId(visit.id)} />
        {invoice ? <Go plain title={say(`Bill ${invoice.number}`, `बिल ${invoice.number}`)} busy={busy === 'bill'} onPress={() => bill(invoice)} style={{ marginTop: 16 }} />
          : invoice === null ? <Line name={say('Bill', 'बिल')} value={say('The salon has not made one', 'सैलून ने नहीं बनाया')} /> : null}
        {!ahead ? <Row style={{ flexWrap: 'wrap', columnGap: 22, marginTop: 10 }}>{buttons.map(([, title, onPress]) => <Tap key={title} onPress={onPress} label={title} style={{ minHeight: 48, justifyContent: 'center' }}><T size={17} weight={700} color={look.pink}>{title}</T></Tap>)}</Row> : null}
        {ahead ? (
          <View style={{ marginTop: 18, gap: 10 }}>
            {change2 ? <Go plain icon="clock" title={say('Change the time', 'समय बदलें')} onPress={() => setSheet('time')} /> : null}
            <Row style={{ justifyContent: 'space-between' }}>
              <Tap onPress={again} label={say('Book one more', 'एक और बुक करें')} style={{ minHeight: 52, justifyContent: 'center' }}><T size={17} weight={700} color={look.pink}>{say('Book one more', 'एक और बुक करें')}</T></Tap>
              {change2 ? <Tap onPress={() => setSheet('cancel')} label={say('Cancel this visit', 'विज़िट रद्द करें')} style={{ minHeight: 52, justifyContent: 'center' }}><T size={17} weight={600} color={look.mut}>{say('Cancel this visit', 'विज़िट रद्द करें')}</T></Tap> : null}
            </Row>
          </View>
        ) : null}
      </View>
      {change2 ? <NewTime open={sheet === 'time'} visit={visit} onClose={() => setSheet(null)} onDone={(v) => { change(v); setSheet(null); }} /> : null}
      {change2 ? <Cancel open={sheet === 'cancel'} visit={visit} onClose={() => setSheet(null)} onDone={(v) => { change(v); setSheet(null); }} /> : null}
    </Frame>
  );
}

function Line({ name, value }: { name: string; value: string }) {
  const look = useLook();
  return <Row style={{ minHeight: 48, justifyContent: 'space-between', gap: 16, borderBottomWidth: 1, borderBottomColor: look.line }}><T color={look.mut}>{name}</T><T weight={600} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T></Row>;
}

/** Undefined until known (or for a visit without one), null: the salon has not made a bill. */
function useInvoice(visit: BookingDetailDto): InvoiceSummaryDto | null | undefined {
  const [invoice, setInvoice] = useState<InvoiceSummaryDto | null | undefined>(undefined);
  const wanted = visit.status === 'COMPLETED';
  useEffect(() => {
    if (!wanted) return undefined;
    let gone = false;
    void (async () => {
      let cursor: string | null = null;
      for (let page = 0; page < 4; page++) {
        const r: InvoiceListDto = await apiFetch(`invoices/mine?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        const mine = r.items.find((i) => i.bookingId === visit.id);
        if (gone) return;
        if (mine) { setInvoice(mine); return; }
        cursor = r.nextCursor ?? null;
        if (!cursor) break;
      }
      setInvoice(null);
    })().catch(() => undefined);
    return () => { gone = true; };
  }, [visit.id, wanted]);
  return invoice;
}

function NewTime({ open, visit, onClose, onDone }: { open: boolean; visit: BookingDetailDto; onClose: () => void; onDone: (v: BookingDetailDto) => void }) {
  const { say, locale } = useSay();
  const look = useLook();
  const zone = visit.salonTimezone;
  const days = useMemo(() => { const today = zonedDateKey(new Date().toISOString(), zone); return Array.from({ length: 14 }, (_, i) => addZonedCalendarDays(today, i)); }, [zone]);
  const [date, setDate] = useState(days[0]);
  const [slots, setSlots] = useState<AvailabilitySlotDto[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = visit.services.map((s) => s.serviceId).join(',') || visit.serviceId;
  const read = useCallback(() => slotsOn(visit.salonId, ids.split(','), date, visit.preferredStaffId), [visit.salonId, visit.preferredStaffId, ids, date]);
  useEffect(() => {
    if (!open) return undefined;
    let gone = false;
    setSlots(null);
    setAt(null);
    read().then((r) => { if (!gone) setSlots(r); }).catch(() => { if (!gone) { setSlots([]); setError(say('The times could not be loaded.', 'समय लोड नहीं हो सके।')); } });
    return () => { gone = true; };
  }, [open, read, say]);
  const send = async () => {
    if (!at) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await apiFetch<BookingDetailDto>(one(visit.id, BOOKING_PATHS.reschedule), { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() }, body: JSON.stringify({ slotStart: at }) }));
    } catch (e) {
      // Somebody else was quicker: the times are read again.
      if (e instanceof ApiError && ['SLOT_FULL', 'STAFF_SLOT_UNAVAILABLE'].includes(e.code)) { setAt(null); void read().then(setSlots).catch(() => undefined); }
      setError(e instanceof ApiError ? e.message : say('Could not change the time. Please try again.', 'समय नहीं बदल सका। दोबारा कोशिश करें।'));
    } finally { setBusy(false); }
  };
  const free = (slots ?? []).filter(isFree);
  return (
    <Sheet open={open} title={say('Choose a new time', 'नया समय चुनें')} onClose={onClose} foot={<Go title={at ? say(`Move to ${clockAt(at, zone)}`, `${clockAt(at, zone)} पर करें`) : say('Choose a time', 'समय चुनें')} disabled={!at} busy={busy} onPress={() => void send()} />}>
      <T color={look.mut}>{say(`Now: ${dayText(visit.slotStart, zone, say, locale)}, ${clockAt(visit.slotStart, zone)}`, `अभी: ${dayText(visit.slotStart, zone, say, locale)}, ${clockAt(visit.slotStart, zone)}`)}</T>
      {visit.shopPhone ? <T size={15} color={look.mut}>{say(`For any other change call ${visit.shopPhone}`, `और किसी बदलाव के लिए ${visit.shopPhone} पर कॉल करें`)}</T> : null}
      <View style={{ marginHorizontal: -SIDE }}>
        <Strip style={{ paddingVertical: 16 }}>
          {days.map((d, i) => (
            <Tap key={d} role="radio" selected={d === date} onPress={() => { setError(null); setDate(d); }} label={formatZonedCalendarDate(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })} style={{ width: 62, height: 72, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: d === date ? look.fill : look.soft }}>
              <T size={14} weight={600} color={d === date ? ON : look.mut} numberOfLines={1}>{i === 0 ? say('Today', 'आज') : formatZonedCalendarDate(d, locale, { weekday: 'short' })}</T>
              <T size={23} weight={700} color={d === date ? ON : look.ink} height={1.1}>{formatZonedCalendarDate(d, locale, { day: 'numeric' })}</T>
            </Tap>
          ))}
        </Strip>
      </View>
      {slots === null ? <Ghost style={{ height: 120 }} /> : !free.length ? <Quiet title={say('No free time on this day', 'इस दिन कोई समय खाली नहीं')} text={say('Choose another day.', 'दूसरा दिन चुनें।')} /> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {free.map((s) => <Tap key={s.slotStart} role="radio" selected={at === s.slotStart} onPress={() => setAt(s.slotStart)} label={clockAt(s.slotStart, zone, true)} style={{ width: '31.4%', minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: at === s.slotStart ? look.fill : look.soft }}><T size={17} weight={600} color={at === s.slotStart ? ON : look.ink}>{clockAt(s.slotStart, zone, true)}</T></Tap>)}
        </View>
      )}
      {error ? <Wrong text={error} style={{ marginTop: 14 }} /> : null}
    </Sheet>
  );
}

/** Says what it costs before anything is cancelled. Without knowing the cost, it cannot be confirmed. */
function Cancel({ open, visit, onClose, onDone }: { open: boolean; visit: BookingDetailDto; onClose: () => void; onDone: (v: BookingDetailDto) => void }) {
  const { say } = useSay();
  const look = useLook();
  const [charge, setCharge] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => {
    setError(null);
    setCharge(null);
    apiFetch<CancellationPolicyDto>(`${DISCOVERY_PATHS.salons}/${visit.salonId}/booking/${SALON_BOOKING_INFO_PATHS.cancellationPolicy}`)
      .then((p) => setCharge(computeCancellationCharge(p, visit.discountedServicePrice ?? visit.servicePrice, (Date.parse(visit.slotStart) - Date.now()) / 60_000, false)))
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : say('Could not check the cancellation charge. Please try again.', 'रद्द करने का शुल्क पता नहीं चला। दोबारा कोशिश करें।')));
  }, [visit, say]);
  useEffect(() => { if (open) read(); }, [open, read]);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone((await apiFetch<CancelBookingResponseDto>(one(visit.id, BOOKING_PATHS.cancel), { method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() } })).booking);
    } catch (e) { setError(e instanceof ApiError ? e.message : say('Could not cancel. Please try again.', 'रद्द नहीं हो सका। दोबारा कोशिश करें।')); } finally { setBusy(false); }
  };
  const cost = charge === null ? '' : money(charge, { currency: visit.currency, countryCode: visit.salonCountryCode });
  return (
    <Sheet open={open} title={say('Cancel this visit?', 'विज़िट रद्द करें?')} onClose={onClose} foot={<View style={{ gap: 10 }}><Go title={say('Keep my visit', 'विज़िट रहने दें')} onPress={onClose} disabled={busy} /><Go plain title={charge ? say(`Cancel and pay ${cost}`, `रद्द करें, ${cost} लगेंगे`) : say('Yes, cancel it', 'हाँ, रद्द करें')} busy={busy} disabled={charge === null} onPress={() => void send()} /></View>}>
      <T size={18}>{`${visit.salonName}, ${clockAt(visit.slotStart, visit.salonTimezone)}`}</T>
      <T color={look.mut} style={{ marginTop: 2 }}>{servicesText(visit)}</T>
      {error ? <Wrong text={error} style={{ marginTop: 14 }} /> : charge === null ? <Ghost style={{ height: 50, marginTop: 14 }} />
        : <T size={17} weight={600} color={charge ? look.warn : look.go} style={{ marginTop: 14 }}>{charge ? say(`The free time to cancel is over. The salon charges ${cost}.`, `मुफ़्त में रद्द करने का समय निकल गया। सैलून ${cost} लेगा।`) : say('Cancelling now is free.', 'अभी रद्द करना मुफ़्त है।')}</T>}
      {error && charge === null ? <Tap onPress={read} label={say('Try again', 'फिर कोशिश करें')} style={{ minHeight: 48, justifyContent: 'center' }}><T weight={700} color={look.pink}>{say('Try again', 'फिर कोशिश करें')}</T></Tap> : null}
    </Sheet>
  );
}

function Review({ visit, onGiven }: { visit: BookingDetailDto; onGiven: () => void }) {
  const { say } = useSay();
  const look = useLook();
  const [given, setGiven] = useState<ReviewDetailDto | null | undefined>(visit.hasReview ? undefined : null);
  const [edit, setEdit] = useState(false);
  const [stars, setStars] = useState(0);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!visit.hasReview) return undefined;
    let gone = false;
    apiFetch<ReviewDetailDto | null>(`${REVIEW_PATHS.reviews}/${REVIEW_PATHS.booking}/${visit.id}`).then((r) => { if (!gone) { setGiven(r); if (r) { setStars(r.rating); setWords(r.comment ?? ''); } } }).catch(() => undefined);
    return () => { gone = true; };
  }, [visit.id, visit.hasReview]);
  const send = async () => {
    setBusy(true);
    setError(null);
    const comment = words.trim() || undefined;
    try {
      setGiven(await apiFetch<ReviewDetailDto>(given ? `${REVIEW_PATHS.reviews}/${given.id}` : REVIEW_PATHS.reviews, { method: given ? 'PATCH' : 'POST', body: JSON.stringify(given ? { rating: stars, comment } : { bookingId: visit.id, rating: stars, comment }) }));
      setEdit(false);
      onGiven();
    } catch (e) { setError(e instanceof ApiError ? e.message : say('Could not save this. Please try again.', 'सेव नहीं हो सका। दोबारा कोशिश करें।')); } finally { setBusy(false); }
  };
  if (given === undefined) return null;
  const box = { borderRadius: 24, padding: 20, marginTop: 16, backgroundColor: look.soft } as const;
  if (given && !edit) {
    return (
      <View style={box}>
        <T size={18} weight={700}>{say('Your rating', 'आपकी रेटिंग')}</T>
        <T size={26} color="#f59a00" accessibilityLabel={say(`${given.rating} of 5 stars`, `5 में से ${given.rating} स्टार`)}>{'★'.repeat(given.rating)}</T>
        {given.comment ? <T style={{ marginTop: 4 }}>{given.comment}</T> : null}
        {given.ownerResponse ? <T color={look.mut} style={{ marginTop: 8 }}>{say(`The salon answered: ${given.ownerResponse}`, `सैलून का जवाब: ${given.ownerResponse}`)}</T> : null}
        <Tap onPress={() => setEdit(true)} label={say('Change my rating', 'रेटिंग बदलें')} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><T weight={700} color={look.pink}>{say('Change my rating', 'रेटिंग बदलें')}</T></Tap>
      </View>
    );
  }
  return (
    <View style={box}>
      <T size={21} weight={700} accessibilityRole="header">{say('How was your visit?', 'आपकी विज़िट कैसी रही?')}</T>
      <Row style={{ gap: 4, marginTop: 8, marginLeft: -4 }}>
        {[1, 2, 3, 4, 5].map((n) => <Tap key={n} role="radio" selected={stars === n} onPress={() => setStars(n)} label={say(`${n} star${n > 1 ? 's' : ''}`, `${n} स्टार`)} style={{ width: 50, height: 50, alignItems: 'center', justifyContent: 'center' }}><T size={38} height={1.1} color={n <= stars ? '#f59a00' : look.mut} maxFontSizeMultiplier={1}>{n <= stars ? '★' : '☆'}</T></Tap>)}
      </Row>
      {stars ? (
        <View style={{ gap: 12, marginTop: 10 }}>
          <Field label={say('Tell us more, if you like', 'चाहें तो और बताएँ')} value={words} onChangeText={setWords} multiline maxLength={1000} style={{ backgroundColor: look.bg, minHeight: 84, paddingTop: 14, textAlignVertical: 'top' }} />
          {error ? <Wrong text={error} /> : null}
          <Go title={given ? say('Save', 'सेव करें') : say('Send', 'भेजें')} busy={busy} onPress={() => void send()} />
        </View>
      ) : null}
    </View>
  );
}
