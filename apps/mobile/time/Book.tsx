import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import {
  BOOKING_PATHS, CREDITS_PATHS, DISCOVERY_PATHS, MAX_SERVICES_PER_BOOKING, SALON_BOOKING_INFO_PATHS, computeMaxRedeemableCredits, formatBookingArrivalTime, formatZonedCalendarDate, formatZonedDateTime,
  summarizeServiceNames, zonedDateKey,
  type AvailabilitySlotDto, type BookingDetailDto, type BookingPaymentInfoDto, type CancellationPolicyDto, type CustomerCreditBalanceDto, type SalonProfileDto,
} from '@barbercue/shared';
import { BookingUpiAction } from '../components/booking/BookingUpiAction';
import { GoogleSignInGate } from '../components/auth/GoogleSignInGate';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { openDirections } from '../lib/booking-actions';
import { includeOfferInBooking } from '../lib/customer-commerce';
import { isCreditsEnabled } from '../lib/feature-flags';
import { newIdempotencyKey } from '../lib/idempotency';
import { useLanguage } from '../lib/language-context';
import type { TimeParams } from '../lib/time-routes';
import { flowHref, money, salonHref } from './data';
import { useBack, useGo } from './go';
import { Icon } from './icons';
import { ServicesSheet, StaffSheet } from './Join';
import { Agree } from './Terms';
import { clockAt, timeAt } from './moment';
import { BRAND, ON, SIDE, useLook } from './look';
import { Bar, Frame, Ghost, Go, Logo, Num, Quiet, Row, Sentence, Strip, T, Tap, Title, Wrong, type Piece } from './parts';
import { billOf, chosenOf, daysOf, isFree, slotsOn, useSalon, useStaff } from './salon-data';
import { useSay } from './say';

/** Services of one booking; the server's own limit. */
const MAX_SERVICES = MAX_SERVICES_PER_BOOKING;
const CREDIT_STEP = 5;

/** Booking a time: one sentence that is filled in by tapping, then one button. */
export default function Book() {
  const params = useRoute<RouteProp<TimeParams, 'TimeBook'>>().params;
  const { say } = useSay();
  const back = useBack();
  const { salon, load } = useSalon(params);
  if (salon.state === 'ready') return <Form salon={salon.data} params={params} reload={load} />;
  return (
    <Frame>
      <Bar title={say('Book a time', 'समय बुक करें')} onBack={back} />
      <View style={{ padding: SIDE, gap: 14 }}>
        {salon.state === 'error' ? <Quiet title={say('This salon could not be opened', 'यह सैलून नहीं खुल सका')} text={salon.message ?? undefined} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} /> : <><Ghost style={{ height: 170 }} /><Ghost style={{ height: 78 }} /><Ghost style={{ height: 220 }} /></>}
      </View>
    </Frame>
  );
}

function Form({ salon, params, reload }: { salon: SalonProfileDto; params: TimeParams['TimeBook']; reload: () => Promise<void> }) {
  const { say, mid, hi, locale } = useSay();
  const { t } = useLanguage();
  const look = useLook();
  const go = useGo();
  const back = useBack();
  const signedIn = useAuth().status === 'authenticated';
  const zone = salon.salonTimezone;
  const days = daysOf(salon);
  const [ids, setIds] = useState<string[]>(() => { const first = chosenOf(salon, params.serviceIds ?? []).map((s) => s.id); return first.length ? first : salon.services.length === 1 ? [salon.services[0].id] : []; });
  const [staffId, setStaffId] = useState<string | null>(params.staffId ?? null);
  const [date, setDate] = useState<string>(() => (params.date && days.some((d) => d.date === params.date && !d.closed) ? params.date : days.find((d) => !d.closed)?.date ?? days[0].date));
  const [slots, setSlots] = useState<AvailabilitySlotDto[] | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(params.slot ?? null);
  const [sheet, setSheet] = useState<'what' | 'who' | null>(null);
  const [policy, setPolicy] = useState<CancellationPolicyDto | null>(null);
  const [payment, setPayment] = useState<BookingPaymentInfoDto | null>(null);
  const [balance, setBalance] = useState(0);
  const [credits, setCredits] = useState(0);
  const [noOffer, setNoOffer] = useState(false);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<BookingDetailDto | null>(null);
  // The first open day was picked for the customer: when it is already full, the next one is tried.
  const free = useRef(!params.date);

  const key = ids.join(',');
  const staff = useStaff(ids.length ? `${DISCOVERY_PATHS.salons}/${salon.id}/booking/${SALON_BOOKING_INFO_PATHS.staff}?serviceIds=${key}` : null);
  useEffect(() => { if (staffId && staff.length && !staff.some((p) => p.id === staffId)) setStaffId(null); }, [staff, staffId]);
  const open = days.filter((d) => !d.closed).map((d) => d.date).join(',');
  const load = useCallback(() => {
    if (!key) { setSlots(null); return () => undefined; }
    let gone = false;
    setSlots(null);
    setSlotsError(null);
    slotsOn(salon.id, key.split(','), date, staffId)
      .then((r) => {
        if (gone) return;
        if (free.current && !r.some(isFree)) {
          const next = open.split(',').filter((d) => d > date)[0];
          if (next && open.split(',').indexOf(next) < 7) { setDate(next); return; }
        }
        setSlots(r);
        // A time that was chosen before (from the last visit, or before a change) stays only while it is free.
        setAt((now) => (now && r.some((s) => s.slotStart === now && isFree(s)) ? now : null));
      })
      .catch((e: unknown) => { if (!gone) { setSlots([]); setSlotsError(e instanceof ApiError ? e.message : t.couldNotLoadTimes); } });
    return () => { gone = true; };
  }, [key, date, staffId, salon.id, open, t]);
  // Also after coming back: a time somebody else took must not look free.
  useFocusEffect(load);
  useEffect(() => {
    let gone = false;
    const info = `${DISCOVERY_PATHS.salons}/${salon.id}/booking`;
    apiFetch<CancellationPolicyDto>(`${info}/${SALON_BOOKING_INFO_PATHS.cancellationPolicy}`).then((r) => { if (!gone) setPolicy(r); }).catch(() => undefined);
    apiFetch<BookingPaymentInfoDto>(`${info}/${SALON_BOOKING_INFO_PATHS.paymentInfo}`).then((r) => { if (!gone) setPayment(r); }).catch(() => undefined);
    return () => { gone = true; };
  }, [salon.id]);
  useEffect(() => {
    if (!signedIn || !isCreditsEnabled()) return undefined;
    let gone = false;
    apiFetch<CustomerCreditBalanceDto>(`${CREDITS_PATHS.credits}/${CREDITS_PATHS.balance}`).then((r) => { if (!gone) setBalance(r.balance); }).catch(() => undefined);
    return () => { gone = true; };
  }, [signedIn]);

  const chosen = chosenOf(salon, ids);
  const slot = slots?.find((s) => s.slotStart === at) ?? null;
  const bill = billOf(salon, chosen, slot?.slotStart ?? new Date());
  // One offer per visit: the one the customer opened, else the shop's best when it beats the website discount it replaces.
  const website = Math.round(bill.full * (salon.onlineBookingDiscountPercent ?? 0)) / 100;
  const asked = params.offer ? salon.visitOffers?.find((o) => o.id === params.offer) ?? null : null;
  const auto = !params.offer && bill.offer && bill.full - bill.total > website ? bill.offer : null;
  const offerId = noOffer ? undefined : params.offer ?? auto?.id;
  const offerTitle = noOffer ? undefined : params.offer ? asked?.title ?? salon.offers?.find((o) => o.id === params.offer)?.title : auto?.title;
  const total = offerId ? (auto || bill.offer?.id === offerId ? bill.total : bill.full) : bill.full - website;
  const most = isCreditsEnabled() && signedIn ? Math.min(balance, computeMaxRedeemableCredits(bill.full)) : 0;
  const clockOf = (iso: string, full = false) => clockAt(iso, zone, full);
  const today = zonedDateKey(new Date().toISOString(), zone);
  const dayText = date === today ? say('today', 'आज') : date === days[1]?.date ? say('tomorrow', 'कल') : formatZonedCalendarDate(date, locale, { weekday: 'long', day: 'numeric', month: 'short' });
  const change = (more: () => void) => { more(); setError(null); setRefused(false); };

  const confirm = async () => {
    if (!slot) return;
    setBusy(true);
    setError(null);
    try {
      const done = await apiFetch<BookingDetailDto>(BOOKING_PATHS.bookings, {
        method: 'POST', headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: JSON.stringify(includeOfferInBooking({
          salonId: salon.id, serviceIds: ids, slotStart: slot.slotStart,
          ...(staffId ? { preferredStaffId: staffId } : {}), ...(params.style ? { selectedStyleName: params.style } : {}), ...(credits > 0 ? { creditsToRedeem: credits } : {}),
        }, offerId)),
      });
      setMade(done);
    } catch (e) {
      if (offerId && e instanceof ApiError && e.code.startsWith('OFFER_')) setRefused(true);
      setError(e instanceof ApiError ? e.message : t.couldNotCreateBooking);
      load();
    } finally { setBusy(false); }
  };

  if (made) return <Done booking={made} payment={payment} />;
  if (salon.bookingsPaused || !salon.services.length) {
    return (
      <Frame>
        <Bar title={salon.name} onBack={back} />
        <View style={{ padding: SIDE }}><Quiet title={say('No bookings now', 'अभी बुकिंग बंद है')} text={salon.services.length ? say('This salon has paused new bookings.', 'इस सैलून ने नई बुकिंग रोकी हुई है।') : say('The price list is not here yet.', 'रेट लिस्ट अभी यहाँ नहीं है।')} action={say('Back to the salon', 'सैलून पर वापस')} onPress={() => go(salonHref(salon), 'replace')} /></View>
      </Frame>
    );
  }

  const service = { key: 'what', text: chosen.length ? summarizeServiceNames(chosen.map((s) => s.name)) : say('Choose a service', 'सर्विस चुनें'), label: say('Services. Change', 'सर्विस। बदलें'), onPress: () => setSheet('what') };
  const who = { key: 'who', text: staff.find((p) => p.id === staffId)?.displayName ?? mid('anyone', 'कोई भी'), label: say('Barber. Change', 'बार्बर। बदलें'), onPress: () => setSheet('who') };
  const person: Piece[] = staff.length ? (hi ? ['\n', who, mid('', 'के साथ')] : ['\n with', who]) : [];
  const pieces: Piece[] = hi ? [service, ...person, `\n ${dayText}`, ...(slot ? [clockOf(slot.slotStart)] : [])] : [service, ...person, `\n ${date === today || date === days[1]?.date ? '' : 'on '}${dayText}`, ...(slot ? [`at ${clockOf(slot.slotStart)}`] : [])];
  const hourOf = (iso: string) => Number(timeAt(iso, zone).slice(0, 2));
  const parts: Array<[string, AvailabilitySlotDto[]]> = ([[say('Morning', 'सुबह'), 0, 12], [say('Afternoon', 'दोपहर'), 12, 17], [say('Evening', 'शाम'), 17, 24]] as const).map(([name, from, to]) => [name, (slots ?? []).filter((s) => hourOf(s.slotStart) >= from && hourOf(s.slotStart) < to)]);
  const window = policy?.effectiveFreeCancellationWindowMinutes;
  const near = date === today && !salon.queuePaused && salon.isOpenNow;
  return (
    <Frame
      foot={(
        <>
          {error ? <Wrong text={error} style={{ marginBottom: 12 }} /> : null}
          {refused && offerId ? <Go plain title={say('Book without this offer', 'इस ऑफ़र के बिना बुक करें')} onPress={() => { setNoOffer(true); setRefused(false); setError(null); }} style={{ marginBottom: 10 }} /> : null}
          {chosen.length ? (
            <Row style={{ justifyContent: 'space-between', gap: 12, marginBottom: 12 }}>
              <T color={look.mut} style={{ flex: 1 }} numberOfLines={2}>{slot ? `${dayText}, ${clockOf(slot.slotStart)}, ` : ''}{say(`${bill.minutes} min`, `${bill.minutes} मिनट`)}</T>
              <Row style={{ gap: 7 }}>{total < bill.full ? <T size={16} color={look.mut} style={{ textDecorationLine: 'line-through' }}>{money(bill.full, salon)}</T> : null}<T size={21} weight={700}>{money(Math.max(0, total - credits), salon)}</T></Row>
            </Row>
          ) : null}
          {!chosen.length ? <Go title={say('Choose a service', 'सर्विस चुनें')} onPress={() => setSheet('what')} />
            : !slot ? <Go title={say('Choose a time', 'समय चुनें')} disabled onPress={() => undefined} />
              : signedIn ? <Go title={say('Book it', 'बुक करें')} busy={busy} onPress={() => void confirm()} />
                : (
                  <View>
                    <GoogleSignInGate label={say('Sign in to book. Your choice stays here.', 'बुक करने के लिए साइन इन करें। आपकी पसंद यहीं रहेगी।')} onBeforeSignIn={() => undefined} />
                    <Tap role="link" onPress={() => go(`/login?next=${encodeURIComponent(flowHref('book', salon, { serviceId: key, staffId, date, slot: slot.slotStart, offer: params.offer, style: params.style }))}`)} label={say('Other ways to sign in', 'साइन इन के और तरीके')} style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><T weight={700} color={look.pink}>{say('Other ways to sign in', 'साइन इन के और तरीके')}</T></Tap>
                    <Agree />
                  </View>
                )}
        </>
      )}
    >
      <Bar title={salon.name} onBack={back} />
      <View style={{ paddingHorizontal: SIDE, marginTop: 16 }}>
        <Sentence pieces={pieces} size={34} />
        {params.style ? <T color={look.mut} style={{ marginTop: 8 }}>{say(`Style: ${params.style}`, `स्टाइल: ${params.style}`)}</T> : null}
      </View>
      <Strip style={{ paddingTop: 24 }}>
        {days.map((d, i) => {
          const on = d.date === date;
          const week = i === 0 ? say('Today', 'आज') : formatZonedCalendarDate(d.date, locale, { weekday: 'short' });
          return (
            <Tap key={d.date} role="radio" selected={on} disabled={d.closed} onPress={() => change(() => { free.current = false; setDate(d.date); setAt(null); })} label={`${formatZonedCalendarDate(d.date, locale, { weekday: 'long', day: 'numeric', month: 'long' })}${d.closed ? `, ${say('closed', 'बंद')}` : ''}`} style={{ width: 62, height: 76, borderRadius: 18, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: on ? look.fill : look.soft, opacity: d.closed ? 0.45 : 1 }}>
              <T size={14} weight={600} color={on ? ON : look.mut} maxFontSizeMultiplier={1.1}>{week}</T>
              <T size={24} weight={700} color={on ? ON : look.ink} height={1.05} maxFontSizeMultiplier={1.1} style={d.closed ? { textDecorationLine: 'line-through' } : undefined}>{Number(d.date.slice(8))}</T>
            </Tap>
          );
        })}
      </Strip>
      <View style={{ paddingHorizontal: SIDE }}>
        {!chosen.length ? <Quiet style={{ marginTop: 22 }} title={say('First choose what you need', 'पहले बताइए क्या चाहिए')} text={say('Then the free times appear here.', 'फिर खाली समय यहाँ दिखेंगे।')} action={say('Choose a service', 'सर्विस चुनें')} onPress={() => setSheet('what')} />
          : slots === null ? <View style={{ marginTop: 24, gap: 10 }}>{[0, 1, 2].map((i) => <Ghost key={i} style={{ height: 50 }} />)}</View>
            : slotsError ? <Quiet style={{ marginTop: 22 }} title={slotsError} action={say('Try again', 'फिर कोशिश करें')} onPress={() => { load(); }} />
              : !slots.some(isFree) ? <Quiet style={{ marginTop: 22 }} title={say('No free time on this day', 'इस दिन कोई समय खाली नहीं')} text={staffId ? say('Try another day, or anyone who is free.', 'दूसरा दिन चुनें, या जो भी खाली हो।') : say('Try another day.', 'दूसरा दिन चुनें।')} action={near ? say('Join the line today', 'आज लाइन में लगें') : undefined} onPress={() => go(flowHref('queue', salon, { serviceId: key }))} />
                : parts.filter(([, all]) => all.length).map(([name, all]) => (
                  <View key={name}>
                    <T size={17} weight={600} color={look.mut} style={{ marginTop: 22, marginBottom: 10 }}>{name}</T>
                    <Row style={{ flexWrap: 'wrap', gap: 8 }}>
                      {all.map((s) => {
                        const on = s.slotStart === at;
                        const can = isFree(s);
                        const text = clockOf(s.slotStart, true);
                        return (
                          <Tap key={s.slotStart} role="radio" selected={on} disabled={!can} onPress={() => change(() => setAt(s.slotStart))} label={`${text}, ${can ? say('free', 'खाली') : say('taken', 'भरा हुआ')}`} style={[{ width: '31.4%', minHeight: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, on ? { backgroundColor: look.pink } : can ? { backgroundColor: look.soft } : { borderWidth: 1, borderColor: look.line }]}>
                            <T size={16} weight={on ? 700 : 600} color={on ? ON : can ? look.ink : look.mut} maxFontSizeMultiplier={1.15} style={can ? undefined : { textDecorationLine: 'line-through' }}>{text}</T>
                          </Tap>
                        );
                      })}
                    </Row>
                  </View>
                ))}
        {chosen.length ? (
          <View style={{ marginTop: 28, gap: 6 }}>
            {offerTitle ? <T weight={600} color={look.go}>{say(`${offerTitle}. The final price is confirmed when you book.`, `${offerTitle}। आख़िरी कीमत बुक करते समय पक्की होगी।`)}</T> : null}
            {website > 0 && !offerId ? <T weight={600} color={look.go}>{say(`${salon.onlineBookingDiscountPercent}% off for booking here`, `यहाँ बुक करने पर ${salon.onlineBookingDiscountPercent}% की छूट`)}</T> : null}
            {window !== undefined ? <T color={look.mut}>{window % 60 === 0 && window > 0 ? say(`Free to cancel up to ${window / 60} hour${window === 60 ? '' : 's'} before`, `${window / 60} घंटे पहले तक मुफ़्त में रद्द करें`) : say(`Free to cancel up to ${window} minutes before`, `${window} मिनट पहले तक मुफ़्त में रद्द करें`)}</T> : null}
            <T color={look.mut}>{payment?.onlinePaymentAvailable ? say('Pay by UPI after booking, or at the salon', 'बुक करने के बाद UPI से, या सैलून पर पैसे दें') : say('Pay at the salon', 'पैसे सैलून पर दें')}</T>
          </View>
        ) : null}
        {most > 0 ? (
          <Row style={{ marginTop: 20, justifyContent: 'space-between', gap: 12 }}>
            <View style={{ flex: 1 }}><T weight={700}>{say('Use credits', 'क्रेडिट इस्तेमाल करें')}</T><T size={15} color={look.mut}>{say(`You have ${money(balance, salon)}`, `आपके पास ${money(balance, salon)} हैं`)}</T></View>
            <Tap onPress={() => setCredits((n) => Math.max(0, n - CREDIT_STEP))} disabled={credits <= 0} label={say('Less', 'कम')} style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: look.soft, alignItems: 'center', justifyContent: 'center' }}><T size={24} weight={700}>−</T></Tap>
            <T size={18} weight={700}>{money(credits, salon)}</T>
            <Tap onPress={() => setCredits((n) => Math.min(most, n + CREDIT_STEP))} disabled={credits >= most} label={say('More', 'ज़्यादा')} style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: look.soft, alignItems: 'center', justifyContent: 'center' }}><Icon name="plus" color={look.ink} /></Tap>
          </Row>
        ) : null}
      </View>
      <ServicesSheet open={sheet === 'what'} salon={salon} ids={ids} max={MAX_SERVICES} onChange={(next) => change(() => { setIds(next); setCredits(0); })} onClose={() => setSheet(null)} />
      <StaffSheet open={sheet === 'who'} staff={staff} now={staffId} onPick={(id) => change(() => setStaffId(id))} onClose={() => { setSheet(null); void reload(); }} />
    </Frame>
  );
}

/** Booked: the time in big digits, when to come, what to pay. */
function Done({ booking, payment }: { booking: BookingDetailDto; payment: BookingPaymentInfoDto | null }) {
  const { say, locale } = useSay();
  const { t } = useLanguage();
  const look = useLook();
  const go = useGo();
  const zone = booking.salonTimezone;
  const come = formatBookingArrivalTime(booking.slotStart, zone, locale);
  const at = (iso: string) => clockAt(iso, zone);
  const pay = (n: number) => money(n, { currency: booking.currency, countryCode: booking.salonCountryCode });
  const digits = clockAt(booking.slotStart, zone, true).split(' ');
  const waits = booking.status === 'PENDING_PAYMENT';
  return (
    <Frame foot={<View style={{ gap: 10 }}><Go title={say('See my visits', 'मेरी विज़िट देखें')} onPress={() => go('/account/bookings', 'replace')} /><Go plain title={say('Back to home', 'होम पर जाएँ')} onPress={() => go('/')} /></View>}>
      <View style={{ paddingHorizontal: SIDE, minHeight: 48, justifyContent: 'center' }}><Logo /></View>
      <View style={[{ marginHorizontal: SIDE, marginTop: 14, borderRadius: 30, padding: 24 }, BRAND]} accessibilityLiveRegion="polite">
        <T size={24} weight={700} color={ON} accessibilityRole="header">{waits ? say('Almost booked', 'बस एक कदम बाकी') : say('You are booked', 'आपकी बुकिंग हो गई')}</T>
        <T size={18} color={ON} style={{ marginTop: 18 }}>{formatZonedDateTime(booking.slotStart, zone, locale, { weekday: 'long', day: 'numeric', month: 'long' })}</T>
        <Row style={{ alignItems: 'flex-end', gap: 8, marginTop: 8 }}><Num size={104} color={ON}>{digits[0]}</Num><T size={26} weight={700} color={ON} style={{ marginBottom: 4 }}>{digits[1] ?? ''}</T></Row>
        {!come.isDeviceLocalTimezone ? <T color={ON} style={{ marginTop: 6 }}>{say('Local time of the salon', 'सैलून के शहर का समय')}</T> : null}
        <T size={20} weight={700} color={ON} style={{ marginTop: 18 }}>{booking.salonName}</T>
        <T size={17} color={ON}>{[booking.serviceName, booking.preferredStaffName ? say(`with ${booking.preferredStaffName}`, `${booking.preferredStaffName} के साथ`) : null].filter(Boolean).join(' ')}</T>
      </View>
      <View style={{ paddingHorizontal: SIDE, marginTop: 22, gap: 8 }}>
        {waits ? <T size={17}>{say('This salon asks for the payment first. Your time is confirmed after it.', 'यह सैलून पहले पेमेंट माँगता है। उसके बाद आपका समय पक्का होगा।')}</T> : null}
        {booking.checkInOpensAt && booking.checkInDueBy ? <T size={17}>{say(`Please come between ${at(booking.checkInOpensAt)} and ${at(booking.checkInDueBy)}`, `कृपया ${at(booking.checkInOpensAt)} से ${at(booking.checkInDueBy)} के बीच पहुँचें`)}</T> : null}
        <Row style={{ justifyContent: 'space-between' }}><T size={17} color={look.mut}>{t.payableAmountLabel}</T><T size={21} weight={700}>{pay(booking.payableAmount)}</T></Row>
        {booking.services.length > 1 ? booking.services.map((s) => <Row key={s.serviceId} style={{ justifyContent: 'space-between' }}><T color={look.mut} style={{ flex: 1 }}>{s.name}</T><T color={look.mut}>{pay(s.price)}</T></Row>) : null}
        {booking.offerTitle ? <T weight={600} color={look.go}>{booking.offerTitle}</T> : null}
        <Go plain icon="nav" title={say('Directions', 'रास्ता')} onPress={() => void openDirections({ salonLat: booking.salonLat, salonLng: booking.salonLng, salonAddress: booking.salonAddress, salonName: booking.salonName }).catch(() => undefined)} style={{ marginTop: 10 }} />
        {payment?.onlinePaymentAvailable ? (
          <View style={{ marginTop: 18 }}>
            <Title>{say('Pay by UPI', 'UPI से पैसे दें')}</Title>
            <BookingUpiAction booking={booking} paymentInfo={payment} />
            {payment.paymentQrImageUrl ? <Image source={{ uri: payment.paymentQrImageUrl }} style={{ width: 220, height: 220, alignSelf: 'center', marginVertical: 12 }} resizeMode="contain" accessibilityLabel={say('Payment code of the salon', 'सैलून का पेमेंट कोड')} /> : null}
            <T size={15} color={look.mut}>{say('The salon marks the bill as paid when the money has arrived.', 'पैसे पहुँचने पर सैलून बिल को चुकाया हुआ दिखाएगा।')}</T>
          </View>
        ) : null}
      </View>
    </Frame>
  );
}
