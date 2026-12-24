import { useMemo, useState } from 'react';
import { Linking, Share, View } from 'react-native';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VERIFICATION_BADGE_CAPTION, formatDistance, formatZonedDateTime, salonOfferHeadline, searchSalonServices, zonedDateKey, type SalonProfileDto, type ServiceDto } from '@barbercue/shared';
import { PhotoGalleryViewer } from '../components/ui';
import { useAuth } from '../lib/auth-context';
import { openDirections } from '../lib/booking-actions';
import { useRecordSalonView } from '../lib/record-salon-view';
import type { TimeParams } from '../lib/time-routes';
import { shopChatWhatsAppText, whatsappLink, whatsappNumber } from '../lib/whatsapp';
import { flowHref, money, salonHref, useSaved } from './data';
import { useBack, useGo } from './go';
import { Icon, type IconName } from './icons';
import { BRAND, ON, SIDE, shade, useLook } from './look';
import { clock, clockAt, dayName, whenOpens } from './moment';
import { Bar, Chip, Field, Frame, Ghost, Go, Logo, Num, Photo, Quiet, Round, Row, Strip, T, Tap, Title } from './parts';
import { billOf, chosenOf, liveMoment, todayOf, useLine, useNextFree, useSalon } from './salon-data';
import { useSay } from './say';

const HIGH = 430;

/** One salon: its photo, two doors (the line, or a time) and what you need. */
export default function Salon() {
  const params = useRoute<RouteProp<TimeParams, 'TimeSalon'>>().params;
  const { say } = useSay();
  const back = useBack();
  const { salon, load } = useSalon(params);
  if (salon.state === 'loading') {
    return <Frame over scroll={false}><Ghost style={{ height: HIGH, borderRadius: 0 }} /><View style={{ padding: SIDE, gap: 14 }}><Row style={{ gap: 10, marginTop: -60 }}><Ghost style={{ flex: 1, height: 118 }} /><Ghost style={{ flex: 1, height: 118 }} /></Row>{[0, 1, 2].map((i) => <Ghost key={i} style={{ height: 56 }} />)}</View></Frame>;
  }
  if (salon.state === 'error') return <Frame><Bar title="" onBack={back} /><Quiet style={{ margin: SIDE }} title={say('This salon could not be opened', 'यह सैलून नहीं खुल सका')} text={salon.message ?? undefined} action={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} /></Frame>;
  return <Open salon={salon.data} params={params} load={load} />;
}

function Door({ title, onPress, dark, off, children }: { title: string; onPress: () => void; dark?: boolean; off?: boolean; children: React.ReactNode }) {
  const look = useLook();
  return (
    <Tap onPress={onPress} disabled={off} label={title} style={[{ flex: 1, borderRadius: 22, paddingVertical: 15, paddingHorizontal: 18, minHeight: 118, justifyContent: 'space-between' }, off ? { backgroundColor: look.soft } : dark ? { backgroundColor: look.fill } : BRAND]}>
      <T weight={600} color={off ? look.mut : ON}>{title}</T>
      {children}
    </Tap>
  );
}

function Open({ salon, params, load }: { salon: SalonProfileDto; params: TimeParams['TimeSalon']; load: () => Promise<void> }) {
  const { say, mid, locale } = useSay();
  const look = useLook();
  const go = useGo();
  const back = useBack();
  const safe = useSafeAreaInsets();
  const signedIn = useAuth().status === 'authenticated';
  const line = useLine(salon.id);
  const m = liveMoment(salon, line);
  const { saved, allowed, toggle } = useSaved(salon.id);
  const [ids, setIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [photo, setPhoto] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useRecordSalonView(salon.id);
  const free = useNextFree(salon, ids);
  const chosen = chosenOf(salon, ids);
  const bill = billOf(salon, chosen, new Date());
  const canJoin = m.kind === 'now' || m.kind === 'unknown';
  const today = todayOf(salon);
  const canBook = !salon.bookingsPaused && salon.services.length > 0;
  const more = { serviceId: ids.join(',') || null, offer: params.offer, style: params.style };
  const join = () => go(flowHref('queue', salon, { serviceId: more.serviceId }));
  const book = (extra: Record<string, string> = {}) => go(flowHref('book', salon, { ...more, ...extra }));
  const till = today && !today.isClosed && salon.isOpenNow ? say(`Open till ${clock(today.closeTime)}`, `${clock(today.closeTime)} तक खुला`) : m.kind === 'later' ? say(`Opens ${whenOpens(m, say)} at ${clock(m.time)}`, `${whenOpens(m, say)} ${clock(m.time)} पर खुलेगा`) : m.kind === 'closed' ? say('Closed today', 'आज बंद') : null;
  const address = [salon.addressLine, salon.distanceKm !== null ? formatDistance(salon.distanceKm, salon.countryCode) : null].filter(Boolean).join(', ');
  const categories = useMemo(() => [...new Set(salon.services.map((s) => (s.category ?? '').trim()).filter(Boolean))].sort(), [salon.services]);
  const found = searchSalonServices(salon.services, query).filter((s) => category === null || (s.category ?? '').trim() === category);
  const shown = all || query || category ? found : [...chosen, ...found.filter((s) => !ids.includes(s.id))].slice(0, Math.max(8, chosen.length));
  const headline = salonOfferHeadline(salon, (n) => money(n, salon));
  const pick = (s: ServiceDto) => setIds((now) => (now.includes(s.id) ? now.filter((id) => id !== s.id) : [...now, s.id]));
  const url = `https://fastque.com${salonHref(salon)}`;
  const nextDay = free ? (zonedDateKey(free.slotStart, salon.salonTimezone) === zonedDateKey(new Date().toISOString(), salon.salonTimezone) ? say('Next free', 'अगला खाली समय') : formatZonedDateTime(free.slotStart, salon.salonTimezone, locale, { weekday: 'long' })) : '';
  const actions: Array<[IconName, string, () => void]> = [
    ['nav', say('Directions', 'रास्ता'), () => void openDirections({ salonLat: salon.lat, salonLng: salon.lng, salonAddress: salon.addressLine, salonName: salon.name }).catch(() => undefined)],
    ...(salon.phone ? [['phone', say('Call', 'कॉल'), () => void Linking.openURL(`tel:${salon.phone}`).catch(() => undefined)] as [IconName, string, () => void]] : []),
    ...(whatsappNumber(salon.phone) ? [['chat', 'WhatsApp', () => void Linking.openURL(whatsappLink(shopChatWhatsAppText(salon.name), salon.phone)).catch(() => undefined)] as [IconName, string, () => void]] : []),
  ];
  return (
    <Frame
      over light refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}
      foot={chosen.length && (canJoin || canBook) ? (
        <Row style={{ gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T size={15} color={look.mut} numberOfLines={1}>{say(`${chosen.length} service${chosen.length > 1 ? 's' : ''}, ${bill.minutes} min`, `${chosen.length} सर्विस, ${bill.minutes} मिनट`)}</T>
            <Row style={{ gap: 7 }}><T size={25} weight={700} height={1.15}>{money(bill.total, salon)}</T>{bill.offer ? <T size={16} color={look.mut} style={{ textDecorationLine: 'line-through' }}>{money(bill.full, salon)}</T> : null}</Row>
          </View>
          {canJoin && canBook ? <Tap onPress={() => book()} label={say('Book a time', 'समय बुक करें')} style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: look.soft, alignItems: 'center', justifyContent: 'center' }}><Icon name="cal" size={25} color={look.ink} /></Tap> : null}
          <Go title={canJoin ? say('Join the line', 'लाइन में लगें') : say('Book a time', 'समय बुक करें')} onPress={canJoin ? join : () => book()} style={{ minWidth: 160 }} />
        </Row>
      ) : undefined}
    >
      <View style={{ height: HIGH }}>
        <Tap onPress={() => setPhoto(0)} disabled={!salon.photos.length} label={say('Open the photos', 'फ़ोटो खोलें')} style={{ flex: 1 }}><Photo url={salon.coverPhotoUrl ?? salon.photos[0]?.url} name={salon.name} style={{ flex: 1 }} /></Tap>
        <View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, shade('linear-gradient(180deg, rgba(20,8,28,.5) 0%, rgba(20,8,28,0) 24%, rgba(20,8,28,0) 40%, rgba(20,8,28,.92) 100%)')]} />
        <Row style={{ position: 'absolute', left: SIDE, right: SIDE, top: safe.top + 8, justifyContent: 'space-between' }}>
          <Round glass icon="back" label={say('Back', 'वापस')} onPress={back} />
          <Logo onDark size={36} />
          <Row style={{ gap: 10 }}>
            <Round glass icon="share" label={say('Share', 'शेयर करें')} onPress={() => void Share.share({ message: `${salon.name}\n${url}` }).catch(() => undefined)} />
            <Round glass icon="heart" filled={saved} label={saved ? say('Saved. Remove', 'सेव है। हटाएँ') : say('Save this salon', 'सैलून सेव करें')} onPress={() => { if (allowed) void toggle(); else if (!signedIn) go('/login'); }} />
          </Row>
        </Row>
        <View pointerEvents="none" style={{ position: 'absolute', left: SIDE, right: SIDE, bottom: 66 }}>
          <T size={salon.name.length > 24 ? 34 : 46} weight={700} color={ON} height={1.02} numberOfLines={3} accessibilityRole="header">{salon.name}</T>
          <T color={ON} numberOfLines={2} style={{ marginTop: 6 }}>{address}</T>
          <T color={ON} weight={600} numberOfLines={1}>{[till, salon.ratingCount > 0 && salon.ratingAverage !== null ? `★ ${salon.ratingAverage.toFixed(1)} (${salon.ratingCount})` : null].filter(Boolean).join('  ')}</T>
        </View>
      </View>

      <View style={{ paddingHorizontal: SIDE, marginTop: -46 }}>
        <Row style={{ gap: 10, alignItems: 'stretch' }}>
          <Door title={say('Join the line', 'लाइन में लगें')} off={!canJoin} onPress={join}>
            {m.kind === 'unknown' ? <T size={20} weight={700} color={ON} height={1.15}>{line === undefined ? '…' : say('Open now', 'अभी खुला है')}</T> : m.kind === 'now' ? <Row style={{ alignItems: 'flex-end', gap: 7 }}><Num size={54} color={ON}>{m.minutes}</Num><T size={17} weight={600} color={ON} height={1.05} style={{ flexShrink: 1 }}>{mid('min\nwait', 'मिनट\nइंतज़ार')}</T></Row>
              : <T size={18} weight={700} color={look.mut} height={1.15}>{salon.queuePaused && m.kind === 'book' ? (salon.queueClosedToday ? say('Line closed for today', 'लाइन आज बंद है') : say('Line is paused', 'लाइन रुकी हुई है')) : m.kind === 'later' ? say(`Opens ${whenOpens(m, say)}, ${clock(m.time)}`, `${whenOpens(m, say)} ${clock(m.time)} पर खुलेगा`) : m.kind === 'closed' ? say('Closed today', 'आज बंद') : say('No live line now', 'अभी लाइव लाइन नहीं')}</T>}
          </Door>
          <Door dark title={say('Book a time', 'समय बुक करें')} off={!canBook} onPress={() => book()}>
            {!canBook ? <T size={18} weight={700} color={look.mut} height={1.15}>{say('No bookings now', 'अभी बुकिंग बंद है')}</T>
              : free ? <View><T size={15} color="rgba(255,255,255,.85)">{nextDay}</T><T size={23} weight={700} color={ON} height={1.12}>{clockAt(free.slotStart, salon.salonTimezone)}</T></View>
                : <T size={20} weight={700} color={ON} height={1.15}>{say('Choose a day', 'दिन चुनें')}</T>}
          </Door>
        </Row>
        {line?.nowServingTokens?.length || (m.kind === 'now' && m.ahead > 0) ? <T size={15} color={look.mut} style={{ marginTop: 10 }}>{[m.kind === 'now' && m.ahead > 0 ? (m.ahead === 1 ? say('1 person in line', 'लाइन में 1 व्यक्ति') : say(`${m.ahead} people in line`, `लाइन में ${m.ahead} लोग`)) : null, line?.nowServingTokens?.length ? say(`Now serving token ${line.nowServingTokens.join(', ')}`, `अभी टोकन ${line.nowServingTokens.join(', ')} चल रहा है`) : null].filter(Boolean).join('. ')}</T> : null}

        {headline ? (
          <View style={{ marginTop: 18, borderRadius: 18, padding: 16, backgroundColor: look.goSoft }}>
            <T size={18} weight={700} color={look.go}>{headline}</T>
            {salon.offers?.map((o) => <T key={o.id} size={15} color={look.go}>{[o.title, o.schedule, o.minimumBookingAmount !== null ? say(`minimum bill ${money(o.minimumBookingAmount, salon)}`, `न्यूनतम बिल ${money(o.minimumBookingAmount, salon)}`) : null].filter(Boolean).join(', ')}</T>)}
          </View>
        ) : null}

        <Title style={{ marginTop: 24, marginBottom: 4 }}>{say('What do you need?', 'आपको क्या चाहिए?')}</Title>
        {salon.services.length > 8 ? <View style={{ marginTop: 8 }}><Field label={say('Find a service', 'सर्विस खोजें')} value={query} onChangeText={setQuery} autoCorrect={false} /></View> : null}
      </View>
      {categories.length > 1 ? <Strip style={{ paddingTop: 12 }}><Chip title={say('All', 'सभी')} on={category === null} onPress={() => setCategory(null)} />{categories.map((c) => <Chip key={c} title={c} on={category === c} onPress={() => setCategory(category === c ? null : c)} />)}</Strip> : null}
      <View style={{ paddingHorizontal: SIDE }}>
        {shown.map((s) => <Service key={s.id} salon={salon} service={s} on={ids.includes(s.id)} onPress={() => pick(s)} />)}
        {!salon.services.length ? <Quiet style={{ marginTop: 10 }} title={say('The price list is not here yet', 'रेट लिस्ट अभी यहाँ नहीं है')} text={say('Ask the salon for its services and prices.', 'सर्विस और कीमत सैलून से पूछें।')} /> : null}
        {salon.services.length && !shown.length ? <T color={look.mut} style={{ marginTop: 14 }}>{say('No service with this name', 'इस नाम की कोई सर्विस नहीं')}</T> : null}
        {shown.length < found.length ? <Tap onPress={() => setAll(true)} label={say(`Show all ${found.length} services`, `सारी ${found.length} सर्विस दिखाएँ`)} style={{ minHeight: 56, justifyContent: 'center' }}><T size={17} weight={700} color={look.pink}>{say(`Show all ${found.length} services`, `सारी ${found.length} सर्विस दिखाएँ`)}</T></Tap> : null}

        <Row style={{ gap: 10, marginTop: 24 }}>{actions.map(([icon, title, onPress]) => <Tap key={title} onPress={onPress} label={title} style={{ flex: 1, minHeight: 72, borderRadius: 18, backgroundColor: look.soft, alignItems: 'center', justifyContent: 'center', gap: 4 }}><Icon name={icon} color={look.ink} /><T size={15} weight={600}>{title}</T></Tap>)}</Row>
      </View>

      {salon.photos.length > 1 ? (
        <>
          <Title style={{ marginTop: 28, paddingHorizontal: SIDE }}>{say('Photos', 'फ़ोटो')}</Title>
          <Strip gap={10} style={{ paddingTop: 12 }}>
            {salon.photos.map((p, i) => <Tap key={p.id} onPress={() => setPhoto(i)} label={p.altText ?? say(`Photo ${i + 1}`, `फ़ोटो ${i + 1}`)}><Photo url={p.url} name={salon.name} style={{ width: 150, height: 190, borderRadius: 20 }} /></Tap>)}
          </Strip>
        </>
      ) : null}
      {salon.team.length ? (
        <>
          <Title style={{ marginTop: 28, paddingHorizontal: SIDE }}>{say('The team', 'टीम')}</Title>
          <Strip gap={14} style={{ paddingTop: 12 }}>
            {salon.team.map((p) => (
              <Tap key={p.id} onPress={() => book({ staffId: p.id })} disabled={!canBook} label={say(`Book with ${p.displayName}`, `${p.displayName} के साथ बुक करें`)} style={{ width: 92, alignItems: 'center', gap: 6 }}>
                <Photo url={p.photoUrl} name={p.displayName} style={{ width: 84, height: 84, borderRadius: 42 }} />
                <T size={15} weight={600} numberOfLines={1}>{p.displayName}</T>
                {p.yearsExperience ? <T size={13} color={look.mut} numberOfLines={1}>{say(`${p.yearsExperience} years`, `${p.yearsExperience} साल`)}</T> : null}
              </Tap>
            ))}
          </Strip>
        </>
      ) : null}
      <View style={{ paddingHorizontal: SIDE }}>
        {salon.description || salon.verified ? <><Title style={{ marginTop: 28 }}>{say('About', 'परिचय')}</Title>{salon.verified ? <T color={look.go} weight={600} style={{ marginTop: 8 }}>{`✓ ${say('Verified', 'वेरिफ़ाइड')}. ${VERIFICATION_BADGE_CAPTION}`}</T> : null}{salon.description ? <T size={17} style={{ marginTop: 6 }}>{salon.description}</T> : null}</> : null}
        {salon.operatingHours.length ? (
          <>
            <Title style={{ marginTop: 28, marginBottom: 6 }}>{say('Hours', 'समय')}</Title>
            {[1, 2, 3, 4, 5, 6, 0].map((day) => {
              const h = salon.operatingHours.find((x) => x.dayOfWeek === day);
              return <Row key={day} style={{ justifyContent: 'space-between', minHeight: 34 }}><T size={17}>{dayName(day, say)}</T><T size={17} weight={600}>{!h || h.isClosed ? say('Closed', 'बंद') : `${clock(h.openTime)} – ${clock(h.closeTime)}`}</T></Row>;
            })}
          </>
        ) : null}
        {salon.reviews.length ? <><Title style={{ marginTop: 28 }}>{say('What people say', 'लोग क्या कहते हैं')}</Title>{salon.reviews.slice(0, 5).map((r) => <View key={r.id} style={{ marginTop: 14 }}><T size={17} weight={700} color={look.warn} accessibilityLabel={say(`${r.rating} of 5 stars`, `5 में से ${r.rating} स्टार`)}>{'★'.repeat(r.rating)}</T>{r.comment ? <T size={17}>{r.comment}</T> : null}</View>)}</> : null}
        <Tap role="link" onPress={() => go(`${salonHref(salon)}?view=site`)} label={say('Full salon page with videos', 'पूरा सैलून पेज, वीडियो के साथ')} style={{ minHeight: 60, justifyContent: 'center', marginTop: 14 }}><T size={17} weight={700} color={look.pink}>{salon.videos?.length ? say('Full salon page with videos', 'पूरा सैलून पेज, वीडियो के साथ') : say('Full salon page', 'पूरा सैलून पेज')}</T></Tap>
      </View>
      <PhotoGalleryViewer photos={salon.photos} initialIndex={photo ?? 0} salonName={salon.name} visible={photo !== null} onClose={() => setPhoto(null)} />
    </Frame>
  );
}

export function Service({ salon, service, on, onPress }: { salon: SalonProfileDto; service: ServiceDto; on: boolean; onPress: () => void }) {
  const { say } = useSay();
  const look = useLook();
  const offer = salon.serviceOffers?.find((o) => o.serviceId === service.id);
  const price = money(offer?.offerPrice ?? service.price, salon);
  return (
    <Tap role="checkbox" selected={on} onPress={onPress} label={say(`${service.name}, ${service.durationMinutes} minutes, ${price}`, `${service.name}, ${service.durationMinutes} मिनट, ${price}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: look.line }}>
      <View style={{ flex: 1 }}><T size={18} weight={600} height={1.2}>{service.name}</T><T size={15} color={look.mut}>{say(`${service.durationMinutes} min`, `${service.durationMinutes} मिनट`)}</T></View>
      <View style={{ alignItems: 'flex-end' }}><T size={18} weight={700}>{price}</T>{offer ? <T size={14} color={look.mut} style={{ textDecorationLine: 'line-through' }}>{money(service.price, salon)}</T> : null}</View>
      <View style={{ width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? look.pink : look.soft }}><Icon name={on ? 'check' : 'plus'} size={20} width={2.4} color={on ? ON : look.ink} /></View>
    </Tap>
  );
}
