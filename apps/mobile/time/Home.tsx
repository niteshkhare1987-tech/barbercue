import { useCallback, useState } from 'react';
import { Image, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  BOOKING_PATHS, DISCOVERY_PATHS, NOTIFICATION_PATHS, QUEUE_ENTRIES_PATH, SALON_BOOKING_INFO_PATHS, addZonedCalendarDays, formatZonedCalendarDate, formatZonedDateTime,
  isCustomerActivityType, summarizeServiceNames, zonedDateKey, zonedDateToDayOfWeek, salonOfferHeadline,
  type AvailabilitySlotDto, type BookingDetailDto, type PaginatedResult, type QueueEntryDetailDto, type SalonListItemDto,
} from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { nextBookingPath, pickNextBooking } from '../lib/customer-dashboard';
import { useQueueTicket } from '../lib/use-queue-ticket';
import { WaitCard, WaitCardGhost } from './cards';
import { WhatSheet, WhenSheet, WhereSheet, wishText, type When } from './choose';
import { flowHref, inLine, money, salonHref, usePlace, useSalonById, useSalons, useTicket, type Ticket, type Wish } from './data';
import { useGo } from './go';
import { Icon } from './icons';
import { BRAND, ON, SIDE, useLook } from './look';
import { clockAt, minutesOf, momentOf, peopleAhead, timeAt } from './moment';
import { Nav } from './Nav';
import { Frame, Go, Logo, Num, Photo, Quiet, Round, Row, Seats, Strip, T, Tap, Title } from './parts';
import { Rate } from './Rate';
import { useSay } from './say';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Links } from './Menu';

export default function Home() {
  return useAuth().status === 'authenticated' ? <CustomerHome /> : <GuestHome />;
}

/** Our tagline, the words people know FastQue by. */
function Tagline() {
  const { say } = useSay();
  const look = useLook();
  const line = { size: 42, weight: 700, height: 1.12 } as const;
  return (
    <View>
      <T size={17} weight={600} color={look.mut}>{say('Good looks. Less waiting.', 'बढ़िया लुक। कम इंतज़ार।')}</T>
      <View accessible accessibilityRole="header" accessibilityLabel={say('Your style. Your time. Your FastQue.', 'आपका स्टाइल। आपका समय। आपका FastQue।')} style={{ marginTop: 6 }}>
        <T {...line}>{say('Your style.', 'आपका स्टाइल।')}</T>
        <T {...line}>{say('Your time.', 'आपका समय।')}</T>
        <T {...line} color={look.pink}>{say('Your FastQue.', 'आपका FastQue।')}</T>
      </View>
    </View>
  );
}

/** What, where and when: tap one to change it. */
function useAsk() {
  const { say } = useSay();
  const go = useGo();
  const { place, label, known } = usePlace();
  const [what, setWhat] = useState<Pick<Wish, 'popular' | 'text' | 'shopName'>>({ popular: 'haircut' });
  const [when, setWhen] = useState<When>('now');
  const [sheet, setSheet] = useState<'what' | 'where' | 'when' | null>(null);
  const service = wishText(what, say);
  const picks = [
    { key: 'what', text: service.charAt(0).toUpperCase() + service.slice(1), label: say(`Service: ${service}. Change`, `सर्विस: ${service}। बदलें`), onPress: () => setSheet('what') },
    { key: 'where', text: label ?? say('Any city', 'कोई भी शहर'), label: say(`Place: ${label ?? 'any city'}. Change`, `जगह: ${label ?? 'कोई भी शहर'}। बदलें`), onPress: () => setSheet('where') },
    { key: 'when', text: when === 'now' ? say('Right now', 'अभी') : say('Another time', 'बाद में'), label: say('When. Change', 'कब। बदलें'), onPress: () => setSheet('when') },
  ];
  const query = [what.popular ? `popularService=${what.popular}` : '', what.text ? `service=${encodeURIComponent(what.text)}` : '', what.shopName ? `shopName=${encodeURIComponent(what.shopName)}` : '', `when=${when}`].filter(Boolean).join('&');
  const button = when === 'now' ? say('See who is free', 'देखें कौन खाली है') : say('See salons', 'सैलून देखें');
  const sheets = (
    <>
      <WhatSheet open={sheet === 'what'} now={what} onClose={() => setSheet(null)} onPick={setWhat} />
      <WhereSheet open={sheet === 'where'} now={place} onClose={() => setSheet(null)} />
      <WhenSheet open={sheet === 'when'} now={when} onClose={() => setSheet(null)} onPick={setWhen} />
    </>
  );
  const hero = (
    <View style={{ paddingHorizontal: SIDE, paddingTop: 18 }}>
      <Tagline />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20 }}>{picks.map((p) => <Pick key={p.key} text={p.text} label={p.label} onPress={p.onPress} />)}</View>
      <Go title={button} icon="arrow" onPress={() => go(`/search?${query}`)} style={{ marginTop: 14 }} />
    </View>
  );
  return { hero, sheets, what, place, known };
}

function Pick({ text, label, onPress }: { text: string; label: string; onPress: () => void }) {
  const look = useLook();
  return (
    <Tap onPress={onPress} label={label} style={{ minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 14, backgroundColor: look.soft }}>
      <T weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>{text}</T>
      <View style={{ width: 8, height: 8, marginTop: -4, borderRightWidth: 2, borderBottomWidth: 2, borderColor: look.pink, transform: [{ rotate: '45deg' }] }} />
    </Tap>
  );
}

function WalkIn({ wish, place, ready }: { wish: Wish; place: ReturnType<typeof usePlace>['place']; ready: boolean }) {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const { list, refresh } = useSalons(wish, place, ready);
  const salons = list.state === 'ready' ? list.data.slice(0, 8) : [];
  const open = salons.some((s) => ['now', 'book'].includes(momentOf(s).kind));
  return (
    <>
      <Title style={{ marginTop: 32, paddingHorizontal: SIDE }} side={<T size={15} weight={600} color={look.mut}>{open ? say('Shortest wait first', 'सबसे कम इंतज़ार पहले') : ''}</T>}>
        {list.state === 'loading' || open ? say('Walk in now', 'अभी जाएँ') : say('Opening next', 'जल्दी खुलने वाले')}
      </Title>
      {list.state === 'error' ? <Quiet style={{ marginHorizontal: SIDE, marginTop: 14 }} title={say('The salons could not be loaded', 'सैलून लोड नहीं हो सके')} text={list.message ?? undefined} action={say('Try again', 'फिर कोशिश करें')} onPress={refresh} />
        : list.state === 'ready' && !salons.length ? <Quiet style={{ marginHorizontal: SIDE, marginTop: 14 }} title={say('No salon for this yet', 'इसके लिए अभी कोई सैलून नहीं')} text={say('Try another service or another place.', 'दूसरी सर्विस या जगह चुनें।')} action={say('See all salons', 'सारे सैलून देखें')} onPress={() => go('/search')} />
          : (
            <Strip gap={12} style={{ paddingTop: 14 }}>
              {list.state === 'loading' ? [0, 1].map((i) => <WaitCardGhost key={i} />) : salons.map((s) => <WaitCard key={s.id} salon={s} />)}
            </Strip>
          )}
    </>
  );
}

const LOOKS = [require('../assets/time/look-1.jpg'), require('../assets/time/look-2.jpg'), require('../assets/time/look-3.jpg')];
function TryStyle() {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const title = say('Not sure what suits you?', 'क्या जँचेगा, पता नहीं?');
  return (
    <Tap role="link" onPress={() => go('/style-gallery')} label={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 24, paddingHorizontal: SIDE }}>
      <Row>{LOOKS.map((source, i) => <Image key={i} source={source} style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 3, borderColor: look.bg, marginLeft: i ? -16 : 0 }} accessible={false} />)}</Row>
      <View style={{ flex: 1 }}>
        <T size={17} weight={700}>{title}</T>
        <T size={15} color={look.mut}>{say('Try a style on your own photo', 'अपनी फ़ोटो पर स्टाइल देखें')}</T>
      </View>
    </Tap>
  );
}

// ---------- a guest ----------
function GuestHome() {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const ask = useAsk();
  const { ticket, change } = useTicket();
  return (
    <Frame nav={<Nav on="home" />} over={inLine(ticket)} light={inLine(ticket)}>
      {inLine(ticket) ? <InLine ticket={ticket} change={change} greeting="" /> : (
        <>
          <Row style={{ justifyContent: 'space-between', paddingHorizontal: SIDE, minHeight: 48 }}>
            <Logo />
            <Tap role="link" onPress={() => go('/login')} label={say('Sign in', 'साइन इन')} style={{ minHeight: 44, justifyContent: 'center' }}><T weight={700} color={look.pink}>{say('Sign in', 'साइन इन')}</T></Tap>
          </Row>
          {ask.hero}
        </>
      )}
      <WalkIn wish={ask.what} place={ask.place} ready={ask.known} />
      <TryStyle />
      <Links style={{ marginTop: 28, paddingHorizontal: SIDE }} />
      {ask.sheets}
    </Frame>
  );
}

// ---------- waiting: the minutes are the whole top of the screen ----------
function InLine({ ticket, change, greeting, bell }: { ticket: Ticket; change: (entry: QueueEntryDetailDto | null) => void; greeting: string; bell?: React.ReactNode }) {
  const { say, mid } = useSay();
  const go = useGo();
  const safe = useSafeAreaInsets();
  const salon = useSalonById(ticket.entry.salonId);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useQueueTicket({ entry: ticket.entry, onEntryChange: change, guestAccessToken: ticket.token, live: focused });
  const { entry } = ticket;
  const ahead = Math.max(0, (entry.position ?? 1) - 1);
  const track = () => go(ticket.token ? `/account/live-queue?salon=${entry.salonId}` : '/account/live-queue');
  const minutes = entry.estimatedWaitMinutes;
  const waiting = entry.status === 'WAITING' && minutes !== null;
  return (
    <View style={[{ borderBottomLeftRadius: 36, borderBottomRightRadius: 36, paddingTop: safe.top + 8, paddingBottom: 24, paddingHorizontal: SIDE }, BRAND]}>
      <Row style={{ justifyContent: 'space-between', minHeight: 44 }}><Logo onDark />{bell}</Row>
      {greeting ? <T size={18} weight={600} color={ON} numberOfLines={1} style={{ marginTop: 8 }}>{greeting}</T> : null}
      <Tap onPress={track} label={waiting ? say(`${minutes} minutes to your chair`, `आपकी कुर्सी तक ${minutes} मिनट`) : say('Your live turn', 'आपकी बारी')} style={{ marginTop: 18 }}>
        {waiting ? (
          <Row style={{ alignItems: 'flex-end', gap: 12 }}>
            <Num size={158} color={ON} style={{ marginLeft: -6 }}>{minutes}</Num>
            <T size={25} weight={600} color={ON} height={1.08} style={{ flex: 1 }}>{mid('minutes to\nyour chair', 'मिनट में\nआपकी बारी')}</T>
          </Row>
        ) : <T size={46} weight={700} color={ON} height={1.08}>{entry.status === 'CALLED' ? say('It is your turn', 'आपकी बारी आ गई') : entry.status === 'IN_SERVICE' ? say('You are in the chair', 'आप कुर्सी पर हैं') : say('You are in line', 'आप लाइन में हैं')}</T>}
      </Tap>
      {entry.status === 'WAITING' ? <View style={{ marginTop: 28 }}><Seats ahead={ahead} color={ON} you={say('You', 'आप')} /></View> : null}
      <Row style={{ justifyContent: 'space-between', gap: 12, marginTop: 20 }}>
        <View style={{ flex: 1 }}>
          <T size={18} weight={700} color={ON} numberOfLines={1}>{salon?.name ?? say(`Token ${entry.tokenNumber}`, `टोकन ${entry.tokenNumber}`)}</T>
          <T color={ON}>{entry.status === 'WAITING' ? peopleAhead(ahead, say) : say(`Token ${entry.tokenNumber}`, `टोकन ${entry.tokenNumber}`)}</T>
        </View>
        <Go white title={say('Track', 'देखें')} onPress={track} style={{ minHeight: 48, borderRadius: 16 }} />
      </Row>
    </View>
  );
}

// ---------- a customer ----------
function CustomerHome() {
  const { say, locale } = useSay();
  const look = useLook();
  const go = useGo();
  const { user } = useAuth();
  const ask = useAsk();
  const { ticket, change, reload } = useTicket();
  const [next, setNext] = useState<BookingDetailDto | null>(null);
  const [past, setPast] = useState<BookingDetailDto | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [unread, setUnread] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(() => Promise.all([
    apiFetch<PaginatedResult<BookingDetailDto>>(nextBookingPath()).then((r) => setNext(pickNextBooking(r.items))).catch(() => undefined),
    apiFetch<PaginatedResult<BookingDetailDto>>(`${BOOKING_PATHS.bookings}/${BOOKING_PATHS.mine}?status=COMPLETED&sort=newest`).then((r) => setPast(r.items[0] ?? null)).catch(() => undefined),
    apiFetch<{ id: string } | null>(`${QUEUE_ENTRIES_PATH}/mine/feedback-pending`).then((r) => setPending(r?.id ?? null)).catch(() => undefined),
    // The same rule as everywhere: a customer who also runs a shop sees only customer news here.
    apiFetch<{ items: Array<{ type: string; readAt: string | null }> }>(`${NOTIFICATION_PATHS.notifications}/${NOTIFICATION_PATHS.mine}`).then((r) => setUnread(r.items.filter((n) => !n.readAt && isCustomerActivityType(n.type)).length)).catch(() => undefined),
  ]), []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const name = user?.displayName?.trim().split(/\s+/)[0];
  const greeting = name ? say(`Hi ${name}`, `नमस्ते ${name}`) : '';
  const busy = inLine(ticket);
  const bell = <Round icon="bell" glass={false} count={unread} label={say('Notifications', 'सूचनाएँ')} onPress={() => go('/account/notifications')} />;
  return (
    <Frame nav={<Nav on="home" />} over={busy} light={busy} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void Promise.all([load(), reload()]).finally(() => setRefreshing(false)); }}>
      {busy ? <InLine ticket={ticket} change={change} greeting={greeting} bell={<Tap onPress={() => go('/account/notifications')} label={say('Notifications', 'सूचनाएँ')} style={{ width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' }}><Icon name="bell" size={26} color={ON} />{unread ? <View style={{ position: 'absolute', right: 0, top: 8, width: 10, height: 10, borderRadius: 5, backgroundColor: ON }} /> : null}</Tap>} /> : (
        <>
          <Row style={{ justifyContent: 'space-between', paddingLeft: SIDE, paddingRight: SIDE - 11, minHeight: 48 }}><Logo />{bell}</Row>
          {greeting ? <T size={18} weight={600} numberOfLines={1} style={{ paddingHorizontal: SIDE, marginTop: 8 }}>{greeting}</T> : null}
          {ask.hero}
        </>
      )}
      {pending ? <Rate entryId={pending} style={{ marginHorizontal: SIDE, marginTop: 24 }} /> : null}
      {past ? <Again booking={past} locale={locale} /> : null}
      <ForYou next={next} place={ask.place} ready={ask.known} locale={locale} />
      <WalkIn wish={ask.what} place={ask.place} ready={ask.known} />
      <TryStyle />
      <View style={{ height: 1, marginTop: 28, marginHorizontal: SIDE, backgroundColor: look.line }} />
      {ask.sheets}
    </Frame>
  );
}

/** Last visit again: the same services and barber, at the two next free times closest to the usual hour. */
function Again({ booking, locale }: { booking: BookingDetailDto; locale: string }) {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const [times, setTimes] = useState<Array<{ date: string; slot: AvailabilitySlotDto }>>([]);
  const salon = { slug: booking.salonSlug, citySlug: booking.citySlug, countryCode: booking.salonCountryCode };
  const services = booking.services.map((s) => s.serviceId).join(',') || booking.serviceId;
  const key = `${booking.id}|${services}`;
  useFocusEffect(useCallback(() => {
    let gone = false;
    void (async () => {
      const zone = booking.salonTimezone;
      const today = zonedDateKey(new Date().toISOString(), zone);
      const hourOf = (iso: string) => minutesOf(timeAt(iso, zone));
      const usual = hourOf(booking.slotStart);
      const free = async (date: string) => {
        const staff = booking.preferredStaffId ? `&staffId=${booking.preferredStaffId}` : '';
        const all = await apiFetch<AvailabilitySlotDto[]>(`${DISCOVERY_PATHS.salons}/${booking.salonId}/booking/${SALON_BOOKING_INFO_PATHS.availability}?serviceIds=${services}&date=${date}${staff}`).catch(() => []);
        return all.filter((s) => s.available && s.state !== 'OCCUPIED').sort((a, b) => Math.abs(hourOf(a.slotStart) - usual) - Math.abs(hourOf(b.slotStart) - usual))[0];
      };
      const firstOf = async (dates: string[]) => { for (const date of dates) { const slot = gone ? undefined : await free(date); if (slot) return { date, slot }; } return null; };
      // Tomorrow, or the first free day after it; then Saturday, or the next free day.
      const days = Array.from({ length: 6 }, (_, i) => addZonedCalendarDays(today, i + 1)); // a weekday alone names only the next six days
      const first = await firstOf(days.slice(0, 3));
      const later = first ? days.filter((d) => d > first.date) : [];
      const second = await firstOf([...new Set([...later.filter((d) => zonedDateToDayOfWeek(d) === 6), ...later])].slice(0, 3));
      if (!gone) setTimes([first, second].flatMap((t) => (t ? [t] : [])).sort((a, b) => a.date.localeCompare(b.date)));
    })();
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]));
  const what = summarizeServiceNames(booking.services.length ? booking.services.map((s) => s.name) : [booking.serviceName]);
  const title = booking.preferredStaffName ? say(`${what} with ${booking.preferredStaffName}`, `${what}, ${booking.preferredStaffName} के साथ`) : what;
  const tomorrow = addZonedCalendarDays(zonedDateKey(new Date().toISOString(), booking.salonTimezone), 1);
  const open = (more: Record<string, string> = {}) => go(flowHref('book', salon, { serviceId: services, staffId: booking.preferredStaffId, ...more }));
  return (
    <View style={{ paddingHorizontal: SIDE, marginTop: 28 }}>
      <Title>{say('Same as last time?', 'पिछली बार जैसा?')}</Title>
      <Row style={{ gap: 14, marginTop: 13, alignItems: 'flex-start' }}>
        <Tap onPress={() => open()} label={title}><Photo url={booking.salonCoverPhotoUrl} name={booking.salonName} style={{ width: 112, height: 132, borderRadius: 20 }} /></Tap>
        <View style={{ flex: 1 }}>
          <T size={18} weight={700} numberOfLines={2} height={1.16}>{title}</T>
          <T size={15} color={look.mut} numberOfLines={2} style={{ marginTop: 2 }}>{booking.salonName}</T>
          <Row style={{ gap: 8, marginTop: 12 }}>
            {times.length ? times.map(({ date, slot }) => {
              const day = date === tomorrow ? say('Tomorrow', 'कल') : formatZonedCalendarDate(date, locale, { weekday: 'long' });
              const at = clockAt(slot.slotStart, booking.salonTimezone);
              return <Tap key={date} onPress={() => open({ date, slot: slot.slotStart })} label={`${day}, ${at}`} style={{ flex: 1, borderRadius: 14, backgroundColor: look.soft, paddingVertical: 9, paddingHorizontal: 12 }}><T size={14} numberOfLines={1}>{day}</T><T size={17} weight={700} numberOfLines={1}>{at}</T></Tap>;
            }) : <Tap onPress={() => open()} label={say('Choose a time', 'समय चुनें')} style={{ minHeight: 44, justifyContent: 'center' }}><T size={17} weight={700} color={look.pink}>{say('Choose a time', 'समय चुनें')}</T></Tap>}
          </Row>
        </View>
      </Row>
    </View>
  );
}

function ForYou({ next, place, ready, locale }: { next: BookingDetailDto | null; place: ReturnType<typeof usePlace>['place']; ready: boolean; locale: string }) {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const { list } = useSalons({ offersOnly: true }, place, ready);
  const deal: SalonListItemDto | undefined = list.state === 'ready' ? list.data.find((s) => s.offers?.length) : undefined;
  if (!next && !deal) return null;
  const when = next ? `${formatZonedDateTime(next.slotStart, next.salonTimezone, locale, { weekday: 'long' })}, ${clockAt(next.slotStart, next.salonTimezone)}` : '';
  const nextTitle = next ? say(`${next.serviceName} at ${next.salonName}`, `${next.salonName} में ${next.serviceName}`) : '';
  const offer = deal ? salonOfferHeadline(deal, (n) => money(n, deal)) : null;
  return (
    <View style={{ paddingHorizontal: SIDE, marginTop: 28 }}>
      <Title>{say('For you', 'आपके लिए')}</Title>
      {next ? (
        <Tap role="link" onPress={() => go(`/account/bookings#booking-${next.id}`)} label={`${nextTitle}, ${when}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 12 }}>
          <View style={{ width: 62, height: 66, borderRadius: 18, backgroundColor: look.fill, alignItems: 'center', justifyContent: 'center' }}>
            <T size={14} weight={600} color={ON} height={1.1} maxFontSizeMultiplier={1}>{formatZonedDateTime(next.slotStart, next.salonTimezone, locale, { month: 'short' })}</T>
            <T size={29} weight={700} color={ON} height={1.08} maxFontSizeMultiplier={1}>{formatZonedDateTime(next.slotStart, next.salonTimezone, 'en-GB', { day: 'numeric' })}</T>
          </View>
          <View style={{ flex: 1 }}><T size={18} weight={700} numberOfLines={2} height={1.16}>{nextTitle}</T><T color={look.mut}>{when}</T></View>
          <Icon name="arrow" color={look.pink} />
        </Tap>
      ) : null}
      {deal && offer ? (
        <Tap role="link" onPress={() => go(salonHref(deal))} label={`${offer}, ${deal.name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 18 }}>
          <Photo url={deal.coverPhotoUrl} name={deal.name} style={{ width: 62, height: 66, borderRadius: 18 }} />
          <View style={{ flex: 1 }}><T size={18} weight={700} numberOfLines={2} height={1.16}>{offer}</T><T color={look.mut} numberOfLines={1}>{deal.name}</T></View>
          <Icon name="arrow" color={look.pink} />
        </Tap>
      ) : null}
    </View>
  );
}
