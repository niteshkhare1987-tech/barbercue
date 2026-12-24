import { View } from 'react-native';
import type { SalonListItemDto } from '@barbercue/shared';
import { formatDistance } from '@barbercue/shared';
import { money, priceOf, salonHref } from './data';
import { useGo } from './go';
import { Icon } from './icons';
import { ON, shade, useLook } from './look';
import { clock, momentOf, waitStep, whenOpens, type Moment } from './moment';
import { Ghost, Num, Photo, Row, T, Tap } from './parts';
import { useSay, type Say } from './say';

export const away = (s: Pick<SalonListItemDto, 'distanceKm' | 'countryCode'>): string | null => (s.distanceKm === null ? null : formatDistance(s.distanceKm, s.countryCode));
/** A salon that is not on the map yet: its area and city, never a guessed distance. */
export const areaOf = (s: Pick<SalonListItemDto, 'localitySlug' | 'citySlug'>): string => [s.localitySlug, s.citySlug].flatMap((x) => (x ? [x.replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase())] : [])).join(', ');
export function priceText(s: SalonListItemDto, say: Say): string | null {
  const price = priceOf(s);
  if (!price) return null;
  const text = money(price.amount, s);
  return price.exact ? text : say(`from ${text}`, `${text} से`);
}
/** "1.2 km, from ₹120": only what is known. */
export const facts = (s: SalonListItemDto, say: Say): string => [away(s), priceText(s, say)].filter(Boolean).join(', ');

/** The same moment in one line, for a card and for people who listen to the screen. */
export function momentText(m: Moment, say: Say): string {
  switch (m.kind) {
    case 'now': return m.minutes <= 0 ? say('A chair is free now', 'अभी कुर्सी खाली है') : say(`${m.minutes} min wait`, `${m.minutes} मिनट इंतज़ार`);
    case 'book': return say('Open, book a time', 'खुला है, समय बुक करें');
    case 'later': return say(`Opens ${whenOpens(m, say)} at ${clock(m.time)}`, `${whenOpens(m, say)} ${clock(m.time)} पर खुलेगा`);
    case 'closed': return say('Closed', 'बंद');
    default: return say('See times', 'समय देखें');
  }
}

/** A salon as a photo with its wait on it. */
export function WaitCard({ salon, width = 236, height = 292 }: { salon: SalonListItemDto; width?: number; height?: number }) {
  const { say, mid } = useSay();
  const go = useGo();
  const m = momentOf(salon);
  return (
    <Tap onPress={() => go(salonHref(salon))} label={`${salon.name}, ${momentText(m, say)}, ${facts(salon, say)}`} style={{ width, height, borderRadius: 26, overflow: 'hidden' }}>
      <Photo url={salon.coverPhotoUrl} name={salon.name} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      <View style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, shade('linear-gradient(180deg, rgba(20,6,28,0) 30%, rgba(20,6,28,.92) 100%)')]} />
      <View style={{ position: 'absolute', left: 18, right: 14, bottom: 16 }}>
        {m.kind === 'now' ? (
          <Row style={{ alignItems: 'flex-end', gap: 7 }}>
            <Num size={78} color={ON}>{m.minutes}</Num>
            <T size={18} weight={600} color={ON} height={1.05}>{mid('min\nwait', 'मिनट\nइंतज़ार')}</T>
          </Row>
        ) : <T size={24} weight={700} color={ON} height={1.12}>{momentText(m, say)}</T>}
        <T size={19} weight={700} color={ON} numberOfLines={1} style={{ marginTop: 13 }}>{salon.name}</T>
        <T size={15} color="rgba(255,255,255,.9)" numberOfLines={1}>{facts(salon, say)}</T>
      </View>
    </Tap>
  );
}
export const WaitCardGhost = () => <Ghost style={{ width: 236, height: 292, borderRadius: 26 }} />;

const LINE = ['#0b8a4d', '#5aa82f', '#d99200', '#ff5a45', '#ff1f6b'] as const;
/** One stop on the time line: the farther down, the later the chair. */
export function Stop({ salon, later, last }: { salon: SalonListItemDto; later: boolean; last: boolean }) {
  const look = useLook();
  const { say, mid } = useSay();
  const go = useGo();
  const m = momentOf(salon);
  const step = m.kind === 'now' ? waitStep(m.minutes) : null;
  const color = step !== null ? look.wait[step] : m.kind === 'book' ? look.wait[1] : look.mut;
  const from = step !== null ? LINE[step] : m.kind === 'book' ? LINE[1] : look.line;
  const to = step !== null ? LINE[Math.min(4, step + 1)] : look.line;
  const canJoin = m.kind === 'now' && !later;
  const act = canJoin ? (m.minutes <= 0 ? say('Walk in', 'सीधे आएँ') : say('Join the line', 'लाइन में लगें')) : salon.bookingsPaused ? say('See salon', 'सैलून देखें') : say('Book a time', 'समय बुक करें');
  const under = m.kind === 'now' ? (m.minutes <= 0 && m.ahead === 0 ? say('A chair is free', 'कुर्सी खाली है') : m.ahead === 1 ? say('1 person in line', 'लाइन में 1 व्यक्ति') : say(`${m.ahead} people in line`, `लाइन में ${m.ahead} लोग`)) : momentText(m, say);
  const [top, below] = m.kind === 'now' ? [null, null] : m.kind === 'book' ? [say('Open', 'खुला'), say('now', 'अभी')] : m.kind === 'later' ? [clock(m.time).replace(' ', '\u00a0'), whenOpens(m, say)] : ['–', ''];
  return (
    <Tap onPress={() => go(salonHref(salon))} label={`${salon.name}, ${under}, ${facts(salon, say)}, ${act}`} style={{ flexDirection: 'row', gap: 14, minHeight: 142 }}>
      <View style={{ width: 62, alignItems: 'flex-end', paddingTop: 7 }}>
        {m.kind === 'now' ? <><Num size={44} color={color}>{m.minutes}</Num><T size={14} weight={600} color={color} style={{ marginTop: 5 }}>{mid('min', 'मिनट')}</T></>
          : <><T size={m.kind === 'later' ? 15 : 18} weight={700} color={color} numberOfLines={1} maxFontSizeMultiplier={1}>{top}</T><T size={13} weight={600} color={color} style={{ textAlign: 'right' }} maxFontSizeMultiplier={1}>{below}</T></>}
      </View>
      <View style={[{ width: 4, borderBottomLeftRadius: last ? 2 : 0, borderBottomRightRadius: last ? 2 : 0 }, shade(`linear-gradient(180deg, ${from} 0%, ${to} 100%)`)]}>
        <View style={{ position: 'absolute', left: -8, top: 10, width: 20, height: 20, borderRadius: 10, backgroundColor: color, padding: 2 }}><View style={{ flex: 1, borderRadius: 8, backgroundColor: look.bg, padding: 3 }}><View style={{ flex: 1, borderRadius: 5, backgroundColor: color }} /></View></View>
      </View>
      <View style={{ flex: 1, flexDirection: 'row', gap: 12, paddingBottom: 18 }}>
        <Photo url={salon.coverPhotoUrl} name={salon.name} style={{ width: 92, height: 122, borderRadius: 18 }} />
        <View style={{ flex: 1, paddingTop: 2 }}>
          <T size={18} weight={700} height={1.16} numberOfLines={2}>{salon.name}</T>
          <T size={15} color={look.mut} style={{ marginTop: 3 }} numberOfLines={2}>{under}</T>
          {away(salon) ? (
            <Row style={{ gap: 5, marginTop: 3 }}>
              <Icon name="pin" size={16} color={look.ink} />
              <T size={16} weight={700} numberOfLines={1}>{say(`${away(salon)} away`, `${away(salon)} दूर`)}</T>
            </Row>
          ) : salon.lat === null && areaOf(salon) ? <T size={15} color={look.mut} numberOfLines={1}>{areaOf(salon)}</T> : null}
          {priceText(salon, say) ? <T size={15} color={look.mut} numberOfLines={1}>{priceText(salon, say)}</T> : null}
          <T size={16} weight={700} color={look.pink} style={{ marginTop: 6 }}>{act}</T>
        </View>
      </View>
    </Tap>
  );
}
