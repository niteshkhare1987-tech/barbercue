import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { DATE_RANGE_PRESETS, QUEUE_ENTRIES_HISTORY_PATH, QUEUE_ENTRIES_PATH, type BookingDetailDto, type CustomerQueueHistoryItemDto, type DateRangePreset } from '@barbercue/shared';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { getRealtimeSocket, onReconnect } from '../lib/realtime';
import { inLine, money, useSalonById, useTicket } from './data';
import { useGo } from './go';
import { Icon } from './icons';
import { BRAND, ON, SIDE, useLook } from './look';
import { clockAt, peopleAhead } from './moment';
import { Nav } from './Nav';
import { Chip, Choice, Frame, Ghost, Go, Logo, Num, Quiet, Round, Row, Sheet, Strip, T, Tap, Title } from './parts';
import { Rate } from './Rate';
import { useSay } from './say';
import { ALL, dayAndMonth, dayText, endOf, narrowed, pastOf, serviceNames, servicesText, untilText, visitsAhead, visitsBefore, type Narrow, type Order, type Past, type Show } from './visit-data';

export const visitHref = (id: string): string => `/account/bookings?visit=${id}`;

/** What is ahead stands on top as a time to be there; what is behind follows as one line through time. */
export default function Visits() {
  const { status } = useAuth();
  const { say } = useSay();
  const go = useGo();
  if (status === 'authenticated') return <Mine />;
  return (
    <Frame nav={<Nav on="visits" />}>
      <View style={{ paddingHorizontal: SIDE }}>
        <Logo />
        <T size={38} weight={700} height={1.12} style={{ marginTop: 20 }}>{say('Your visits', 'आपकी विज़िट')}</T>
        {status === 'loading' ? <Ghost style={{ height: 200, marginTop: 18 }} /> : <Quiet style={{ marginTop: 18 }} title={say('Sign in to see your visits', 'अपनी विज़िट देखने के लिए साइन इन करें')} action={say('Sign in', 'साइन इन')} onPress={() => go('/login?next=%2Faccount%2Fbookings')} />}
      </View>
    </Frame>
  );
}

function Mine() {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const { ticket } = useTicket();
  const [ahead, setAhead] = useState<BookingDetailDto[] | null>(null);
  const [past, setPast] = useState<BookingDetailDto[] | null>(null);
  const [line, setLine] = useState<CustomerQueueHistoryItemDto[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('all');
  const [only, setOnly] = useState<Narrow>(ALL);
  const [sheet, setSheet] = useState(false);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const turn = useRef(0);
  const wrong = useCallback((e: unknown) => (e instanceof ApiError ? e.message : say('No connection. Your visits are safe.', 'इंटरनेट नहीं है। आपकी विज़िट सुरक्षित हैं।')), [say]);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const [a, p, l] = await Promise.allSettled([visitsAhead(), visitsBefore(show, only), apiFetch<CustomerQueueHistoryItemDto[]>(`${QUEUE_ENTRIES_PATH}/${QUEUE_ENTRIES_HISTORY_PATH}?limit=50`)]);
    if (mine !== turn.current) return;
    if (a.status === 'fulfilled') setAhead(a.value);
    if (p.status === 'fulfilled') { setPast(p.value.items); setNext(p.value.nextCursor); }
    if (l.status === 'fulfilled') setLine(Array.isArray(l.value) ? l.value : []);
    const bad = [a, p].find((r) => r.status === 'rejected');
    setFailed(bad ? wrong((bad as PromiseRejectedResult).reason) : null);
  }, [show, only, wrong]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  // The salon corrected a visit (for example one wrongly marked as missed): read it again.
  useEffect(() => {
    const socket = getRealtimeSocket();
    const again = () => void load();
    socket.on('booking.corrected', again);
    const off = onReconnect(again);
    return () => { socket.off('booking.corrected', again); off(); };
  }, [load]);

  const loadMore = async () => {
    if (!next) return;
    setMore(true);
    const mine = turn.current;
    try {
      const page = await visitsBefore(show, only, next);
      if (mine === turn.current) { setPast((now) => [...(now ?? []), ...page.items]); setNext(page.nextCursor); }
    } catch (e) { setFailed(wrong(e)); } finally { setMore(false); }
  };
  const choose = (change: Partial<Narrow>) => { setPast(null); setOnly((now) => ({ ...now, ...change })); };
  const list = useMemo(() => pastOf(past ?? [], line, show, only, Boolean(next)), [past, line, show, only, next]);
  const salons = useMemo(() => [...new Map([...(past ?? []), ...line].map((v) => [v.salonId, v.salonName]))].sort((a, b) => a[1].localeCompare(b[1])), [past, line]);
  const services = useMemo(() => serviceNames(past ?? []), [past]);
  const count = narrowed(only);
  const [first, ...rest] = ahead ?? [];
  const everything = '/account/bookings?view=site&tab=all';

  return (
    <Frame nav={<Nav on="visits" />} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}>
      <Row style={{ paddingLeft: SIDE, paddingRight: SIDE - 11, justifyContent: 'space-between' }}><Logo /><Round icon="search" label={say('Find a salon', 'सैलून खोजें')} onPress={() => go('/account/discover')} /></Row>
      <T size={38} weight={700} height={1.12} accessibilityRole="header" style={{ paddingHorizontal: SIDE, marginTop: 14 }}>{say('Your visits', 'आपकी विज़िट')}</T>

      <View style={{ paddingHorizontal: SIDE, gap: 14, marginTop: 18 }}>
        {inLine(ticket) ? <InLine salonId={ticket.entry.salonId} minutes={ticket.entry.status === 'WAITING' ? ticket.entry.estimatedWaitMinutes : null} ahead={Math.max(0, (ticket.entry.position ?? 1) - 1)} called={ticket.entry.status === 'CALLED'} token={ticket.entry.tokenNumber} /> : null}
        {ahead === null && !failed ? <Ghost style={{ height: 210, borderRadius: 28 }} />
          : first ? <Next visit={first} />
            : ahead && !inLine(ticket) ? <Quiet title={say('Nothing booked yet', 'अभी कोई बुकिंग नहीं')} text={say('Find a free chair, or book a time that suits you.', 'खाली कुर्सी खोजें, या अपने समय की बुकिंग करें।')} action={say('Find a salon', 'सैलून खोजें')} onPress={() => go('/account/discover')} /> : null}
        {failed ? <Quiet title={say('Not everything could be loaded', 'सब कुछ लोड नहीं हो सका')} text={failed} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} /> : null}
      </View>
      {rest.length ? (
        <View style={{ paddingHorizontal: SIDE, marginTop: 28 }}>
          <Title>{say('After that', 'उसके बाद')}</Title>
          {rest.map((b) => <Ahead key={b.id} visit={b} />)}
        </View>
      ) : null}

      <Title style={{ paddingLeft: SIDE, paddingRight: SIDE - 11, marginTop: 30 }} side={<Round icon="tune" count={count || undefined} label={say('Filters', 'फ़िल्टर')} onPress={() => setSheet(true)} />}>{say('Earlier', 'पहले की विज़िट')}</Title>
      <Strip style={{ paddingTop: 6, paddingBottom: 18 }}>
        {([['all', say('All', 'सब')], ['done', say('Done', 'पूरी हुई')], ['cancelled', say('Cancelled or missed', 'रद्द या छूटी')]] as Array<[Show, string]>).map(([id, name]) => <Chip key={id} title={name} on={show === id} onPress={() => { if (show !== id) { setPast(null); setShow(id); } }} />)}
      </Strip>
      <View style={{ paddingLeft: 14, paddingRight: SIDE }}>
        {past === null && !failed ? [0, 1, 2].map((i) => <Row key={i} style={{ gap: 14, height: 118, alignItems: 'flex-start', paddingLeft: 8 }}><Ghost style={{ width: 40, height: 40, borderRadius: 12 }} /><View style={{ flex: 1, gap: 8 }}><Ghost style={{ height: 20, borderRadius: 8 }} /><Ghost style={{ height: 16, width: '60%', borderRadius: 8 }} /></View></Row>)
          : list.length ? list.map((p, i) => <Been key={p.key} past={p} last={i === list.length - 1 && !next} />)
            : past ? <Quiet style={{ marginLeft: 8 }} title={count ? say('No visit matches these filters', 'इन फ़िल्टर से कोई विज़िट नहीं मिली') : say('No earlier visits', 'पहले की कोई विज़िट नहीं')} action={count ? say('Clear filters', 'फ़िल्टर हटाएँ') : undefined} onPress={() => choose(ALL)} /> : null}
      </View>
      {next && past ? <Go plain title={say('Show earlier ones', 'और पुरानी दिखाएँ')} busy={more} onPress={() => void loadMore()} style={{ marginHorizontal: SIDE, marginTop: 6 }} /> : null}
      <Tap role="link" onPress={() => go('/account/invoices')} label={say('All invoices', 'सारे बिल')} style={{ minHeight: 56, justifyContent: 'center', paddingHorizontal: SIDE, marginTop: 6 }}><T size={17} weight={700} color={look.pink}>{say('All invoices', 'सारे बिल')}</T></Tap>
      <Filters open={sheet} only={only} salons={salons} services={services} onChange={choose} onClose={() => setSheet(false)} onDates={() => { setSheet(false); go(everything); }} />
    </Frame>
  );
}

/** The next chair: its time is the biggest thing on the screen. */
function Next({ visit }: { visit: BookingDetailDto }) {
  const { say, locale } = useSay();
  const go = useGo();
  const [, beat] = useState(0);
  useEffect(() => { const timer = setInterval(() => beat((n) => n + 1), 30_000); return () => clearInterval(timer); }, []);
  const [time, half] = clockAt(visit.slotStart, visit.salonTimezone, true).split(' ');
  const day = dayText(visit.slotStart, visit.salonTimezone, say, locale);
  const services = servicesText(visit);
  const pay = visit.status === 'PENDING_PAYMENT';
  return (
    <Tap onPress={() => go(visitHref(visit.id))} label={`${day}, ${time} ${half}, ${visit.salonName}, ${services}`} style={[{ borderRadius: 28, padding: 22 }, BRAND]}>
      <Row style={{ justifyContent: 'space-between', gap: 12 }}><T size={21} weight={700} color={ON}>{day}</T><T size={17} weight={600} color={ON}>{pay ? endOf(visit.status, say).text : untilText(visit.slotStart, say)}</T></Row>
      <Row style={{ alignItems: 'flex-end', gap: 8, marginTop: 16 }}><Num size={104} color={ON} style={{ marginLeft: -3 }}>{time}</Num><T size={25} weight={700} color={ON} height={1}>{half}</T></Row>
      <T size={22} weight={700} color={ON} numberOfLines={2} style={{ marginTop: 20 }}>{visit.salonName}</T>
      <T size={17} color={ON} numberOfLines={2} style={{ marginTop: 2 }}>{[services, visit.preferredStaffName ? say(`with ${visit.preferredStaffName}`, `${visit.preferredStaffName} के साथ`) : null].filter(Boolean).join(' ')}</T>
      <Row style={{ gap: 6, marginTop: 16 }}><T size={17} weight={700} color={ON}>{say('Directions, change or cancel', 'रास्ता, बदलें या रद्द करें')}</T><Icon name="arrow" size={19} color={ON} width={2.2} /></Row>
    </Tap>
  );
}

function InLine({ salonId, minutes, ahead, called, token }: { salonId: string; minutes: number | null; ahead: number; called: boolean; token: number }) {
  const { say, mid } = useSay();
  const look = useLook();
  const go = useGo();
  const salon = useSalonById(salonId);
  const title = called ? say('Your turn: go in now', 'आपकी बारी: अंदर जाइए') : say('You are in line now', 'आप अभी लाइन में हैं');
  return (
    <Tap onPress={() => go('/account/live-queue')} label={`${title}. ${salon?.name ?? ''}. ${minutes === null ? '' : say(`${minutes} minutes`, `${minutes} मिनट`)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, borderRadius: 24, padding: 18, backgroundColor: look.goSoft }}>
      {minutes === null ? <Icon name="clock" size={34} color={look.go} width={2.2} /> : <View style={{ alignItems: 'center' }}><Num size={56} color={look.go}>{minutes}</Num><T size={14} weight={600} color={look.go} style={{ marginTop: 5 }}>{mid('min', 'मिनट')}</T></View>}
      <View style={{ flex: 1 }}>
        <T size={18} weight={700}>{title}</T>
        <T color={look.mut} numberOfLines={2}>{[salon?.name, say(`token ${token}`, `टोकन ${token}`), called ? null : peopleAhead(ahead, mid)].filter(Boolean).join(', ')}</T>
      </View>
      <Icon name="next" size={20} color={look.go} />
    </Tap>
  );
}

function Ahead({ visit }: { visit: BookingDetailDto }) {
  const { say, locale } = useSay();
  const look = useLook();
  const go = useGo();
  const day = dayText(visit.slotStart, visit.salonTimezone, say, locale);
  const time = clockAt(visit.slotStart, visit.salonTimezone);
  return (
    <Tap onPress={() => go(visitHref(visit.id))} label={`${day}, ${time}, ${visit.salonName}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 78, borderBottomWidth: 1, borderBottomColor: look.line }}>
      <View style={{ width: 104 }}><T size={19} weight={700} color={look.pink} numberOfLines={1}>{time}</T><T size={15} weight={600} color={look.mut} numberOfLines={1}>{day}</T></View>
      <View style={{ flex: 1 }}><T size={17} weight={700} numberOfLines={1}>{visit.salonName}</T><T size={15} color={look.mut} numberOfLines={1}>{servicesText(visit)}</T></View>
      <Icon name="next" size={18} color={look.mut} />
    </Tap>
  );
}

/** One stop on the way back through time. */
function Been({ past, last }: { past: Past; last: boolean }) {
  const { say, locale } = useSay();
  const look = useLook();
  const go = useGo();
  const [rate, setRate] = useState(false);
  const booked = past.kind === 'booked' ? past.booking : null;
  const zone = booked ? booked.salonTimezone : past.kind === 'line' ? past.visit.salonTimezone : null;
  const status = booked ? booked.status : past.kind === 'line' ? past.visit.status : '';
  const end = endOf(status, say, booked ?? undefined);
  const color = look[end.tone];
  const name = booked ? booked.salonName : past.kind === 'line' ? past.visit.salonName : '';
  const what = booked ? servicesText(booked) : past.kind === 'line' ? past.visit.serviceName ?? '' : '';
  const [day, month] = dayAndMonth(past.at, zone, locale);
  const under = booked ? [clockAt(past.at, zone), money(booked.payableAmount, { currency: booked.currency, countryCode: booked.salonCountryCode })].join(', ') : past.kind === 'line' ? say(`Live line, token ${past.visit.tokenNumber}`, `लाइव लाइन, टोकन ${past.visit.tokenNumber}`) : '';
  const done = status === 'COMPLETED';
  // Fresh visits ask louder than old ones.
  const fresh = Date.now() - Date.parse(past.at) < 14 * 86_400_000;
  const press = () => {
    if (booked) go(visitHref(booked.id));
    else if (past.kind === 'line') go(`/${past.visit.countryCode.toLowerCase()}/${past.visit.citySlug}/${encodeURIComponent(past.visit.salonSlug)}`);
  };
  return (
    <View style={{ flexDirection: 'row', gap: 14 }}>
      <View style={{ width: 44, alignItems: 'center', paddingTop: 1 }} accessible={false}><T size={24} weight={700} height={1.05}>{day}</T><T size={14} weight={600} color={look.mut}>{month}</T></View>
      <View style={{ width: 3, borderRadius: last ? 2 : 0, backgroundColor: look.line }}><View style={{ position: 'absolute', left: -6, top: 8, width: 15, height: 15, borderRadius: 8, borderWidth: 3, borderColor: look.bg, backgroundColor: color }} /></View>
      <View style={{ flex: 1, paddingBottom: 24 }}>
        <Tap onPress={press} label={`${name}, ${day} ${month}, ${what}, ${under}, ${end.text}`}>
          <T size={18} weight={700} height={1.2} numberOfLines={2}>{name}</T>
          {what ? <T size={15} numberOfLines={2} style={{ marginTop: 2 }}>{what}</T> : null}
          <T size={15} color={look.mut} numberOfLines={1} style={{ marginTop: 2 }}>{under}</T>
          <T size={15} weight={600} color={color} style={{ marginTop: 2 }}>{end.text}</T>
        </Tap>
        {done && !(booked?.hasReview) && !rate ? <Tap onPress={() => (booked ? go(visitHref(booked.id)) : setRate(true))} label={say(`Rate ${name}`, `${name} को रेटिंग दें`)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><T size={16} weight={fresh ? 700 : 600} color={fresh ? look.pink : look.mut}>{say('How was it?', 'कैसा रहा?')}</T></Tap> : null}
        {rate && past.kind === 'line' ? <Rate entryId={past.visit.id} style={{ marginTop: 10 }} /> : null}
      </View>
    </View>
  );
}

function Filters({ open, only, salons, services, onChange, onClose, onDates }: { open: boolean; only: Narrow; salons: Array<[string, string]>; services: string[]; onChange: (change: Partial<Narrow>) => void; onClose: () => void; onDates: () => void }) {
  const { say } = useSay();
  const wrap = { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 20 } as const;
  const ranges: Record<DateRangePreset, string> = { today: say('Today', 'आज'), '7d': say('Last 7 days', 'पिछले 7 दिन'), '30d': say('Last 30 days', 'पिछले 30 दिन'), '3m': say('Last 3 months', 'पिछले 3 महीने'), '12m': say('Last 12 months', 'पिछले 12 महीने') };
  const orders: Array<[Order, string]> = [['newest', say('Newest first', 'नई पहले')], ['oldest', say('Oldest first', 'पुरानी पहले')], ['dear', say('Highest price first', 'ज़्यादा दाम पहले')], ['cheap', say('Lowest price first', 'कम दाम पहले')]];
  return (
    <Sheet open={open} title={say('Filters', 'फ़िल्टर')} onClose={onClose} foot={<Row style={{ gap: 10 }}><Go plain title={say('Clear', 'हटाएँ')} onPress={() => onChange(ALL)} style={{ flex: 1 }} /><Go title={say('Show visits', 'विज़िट दिखाएँ')} onPress={onClose} style={{ flex: 1.6 }} /></Row>}>
      <Title>{say('When', 'कब')}</Title>
      <View style={wrap}><Chip title={say('Any time', 'कभी भी')} on={!only.range} onPress={() => onChange({ range: null })} />{DATE_RANGE_PRESETS.map((r) => <Chip key={r.id} title={ranges[r.id]} on={only.range === r.id} onPress={() => onChange({ range: r.id })} />)}</View>
      <Title>{say('Order', 'क्रम')}</Title>
      <View style={wrap}>{orders.map(([id, name]) => <Chip key={id} title={name} on={only.order === id} onPress={() => onChange({ order: id })} />)}</View>
      {salons.length > 1 || only.salonId ? <><Title>{say('Salon', 'सैलून')}</Title><View style={wrap}><Chip title={say('All', 'सब')} on={!only.salonId} onPress={() => onChange({ salonId: null })} />{salons.map(([id, name]) => <Chip key={id} title={name} on={only.salonId === id} onPress={() => onChange({ salonId: id })} />)}</View></> : null}
      {services.length > 1 || only.service ? <><Title>{say('Service', 'सर्विस')}</Title><View style={wrap}><Chip title={say('All', 'सब')} on={!only.service} onPress={() => onChange({ service: null })} />{services.map((s) => <Chip key={s} title={s} on={only.service === s} onPress={() => onChange({ service: s })} />)}</View></> : null}
      <Choice title={say('Choose exact dates', 'पक्की तारीख चुनें')} onPress={onDates} />
    </Sheet>
  );
}
