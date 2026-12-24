import { useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import * as Location from 'expo-location';
import { useRoute, type RouteProp } from '@react-navigation/native';
import type { SalonTypeFilter } from '@barbercue/shared';
import { useAuth } from '../lib/auth-context';
import { getViewerCoordinatesIfAllowed } from '../lib/nearby-city-fallback';
import type { TimeParams } from '../lib/time-routes';
import { Stop } from './cards';
import { WhatSheet, WhereSheet, wishText, type When } from './choose';
import { money, usePlace, useSalons, type Wish } from './data';
import { useGo } from './go';
import { Icon } from './icons';
import { SIDE, useLook } from './look';
import { momentOf } from './moment';
import { Nav } from './Nav';
import { Chip, Choice, Frame, Ghost, Go, Logo, Quiet, Round, Row, Sentence, Sheet, Strip, T, Tap, Title, type Piece } from './parts';
import { useSay } from './say';

type Extra = Pick<Wish, 'salonType' | 'priceMax' | 'minRating' | 'offersOnly'>;
const PRICES = [200, 300, 500, 1000, 2000] as const;

/** Who is free, on a line of time: at the top now, farther down later. */
export default function Explore() {
  const { say, mid, hi } = useSay();
  const look = useLook();
  const go = useGo();
  const signedIn = useAuth().status === 'authenticated';
  const params = useRoute<RouteProp<TimeParams, 'TimeExplore'>>().params;
  const { place, label, known } = usePlace();
  const [what, setWhat] = useState<Pick<Wish, 'popular' | 'text' | 'shopName'>>({ popular: params?.popularService ?? null, text: params?.service ?? null, shopName: params?.shopName ?? null });
  const [extra, setExtra] = useState<Extra>({});
  const [when, setWhen] = useState<When>(params?.when ?? 'now');
  const [sheet, setSheet] = useState<'what' | 'where' | 'more' | null>(null);
  // A link from elsewhere can name a city; the choice made on this phone comes first.
  const linked = useMemo(() => (params?.city ? ({ kind: 'city', city: { id: params.city, name: params.city.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), slug: params.city, countryCode: params.countryCode ?? 'IN', state: '' } } as const) : null), [params?.city, params?.countryCode]);
  const [own, setOwn] = useState(!linked);
  const at = own ? place : linked;
  const atName = own ? label : linked!.city.name;
  const { list, refresh, refreshing } = useSalons({ ...what, ...extra }, at, known);
  const later = when === 'later';
  const salons = (list.state === 'ready' ? list.data : []).filter((s) => !later || !s.bookingsPaused);
  const free = salons.filter((s) => momentOf(s).kind === 'now' && (momentOf(s) as { minutes: number }).minutes <= 0).length;
  const rupees = list.state !== 'ready' || list.data.every((s) => s.currency === 'INR' || s.currency === null);
  const change = (next: Extra) => setExtra((now) => ({ ...now, ...next }));
  const spot = { key: 'where', text: atName ?? say('any city', 'किसी भी शहर'), label: say('Place. Change', 'जगह। बदलें'), onPress: () => setSheet('where') };
  const service = { key: 'what', text: hi ? wishText(what, mid) : wishText(what, say, true), label: say('Service. Change', 'सर्विस। बदलें'), onPress: () => setSheet('what') };
  const pieces: Piece[] = hi ? [spot, atName ? mid('', 'के आसपास') : mid('', 'में'), service] : [service, atName ? 'near' : 'in', spot];
  const count = [extra.salonType, extra.priceMax, extra.minRating, extra.offersOnly].filter(Boolean).length;
  const everything = `${signedIn ? '/account/discover' : '/search'}?view=site${what.text ? `&service=${encodeURIComponent(what.text)}` : ''}${what.popular ? `&popularService=${what.popular}` : ''}`;
  const types: Array<[SalonTypeFilter | null, string]> = [[null, say('Everyone', 'सबके लिए')], ['LADIES', say('For women', 'महिलाओं के लिए')], ['GENTS', say('For men', 'पुरुषों के लिए')], ['UNISEX', say('Unisex', 'यूनिसेक्स')]];
  return (
    <Frame nav={<Nav on="explore" />} refreshing={refreshing} onRefresh={refresh}>
      <View style={{ paddingHorizontal: SIDE, minHeight: 48, justifyContent: 'center' }}><Logo /></View>
      <View style={{ paddingLeft: SIDE, paddingRight: SIDE - 11, paddingTop: 6, flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1, paddingTop: 5 }}><Sentence pieces={pieces} size={27} /></View>
        <Round icon="tune" count={count || undefined} label={say('Filters', 'फ़िल्टर')} onPress={() => setSheet('more')} />
      </View>
      {params?.style ? <T color={look.mut} style={{ paddingHorizontal: SIDE, marginTop: 6 }}>{say(`For your style: ${params.style}`, `आपके स्टाइल के लिए: ${params.style}`)}</T> : null}
      <Strip style={{ paddingTop: 14, paddingBottom: 20 }}>
        <Chip title={say('Right now', 'अभी')} on={!later} onPress={() => setWhen('now')} />
        <Chip title={say('Another time', 'बाद में')} on={later} onPress={() => setWhen('later')} />
        <Chip title={say('Offers', 'ऑफ़र')} on={Boolean(extra.offersOnly)} onPress={() => change({ offersOnly: !extra.offersOnly })} />
        <Chip title={say('For women', 'महिलाओं के लिए')} on={extra.salonType === 'LADIES'} onPress={() => change({ salonType: extra.salonType === 'LADIES' ? null : 'LADIES' })} />
        {rupees ? <Chip title={say('Under ₹300', '₹300 तक')} on={extra.priceMax === 300} onPress={() => change({ priceMax: extra.priceMax === 300 ? null : 300 })} /> : null}
      </Strip>
      {salons.some((s) => s.distanceKm === null && s.lat !== null && s.lng !== null) ? <HowFar onAllowed={refresh} /> : null}
      <View style={{ paddingLeft: 8, paddingRight: SIDE }}>
        {list.state === 'loading' ? [0, 1, 2, 3].map((i) => <Row key={i} style={{ gap: 14, height: 142, alignItems: 'flex-start', paddingLeft: 24 }}><Ghost style={{ width: 38, height: 32, borderRadius: 10 }} /><Ghost style={{ width: 4, height: 142, borderRadius: 0 }} /><Ghost style={{ width: 92, height: 122 }} /><View style={{ flex: 1, gap: 8 }}><Ghost style={{ height: 20, borderRadius: 8 }} /><Ghost style={{ height: 16, width: '60%', borderRadius: 8 }} /></View></Row>)
          : list.state === 'error' ? <Quiet style={{ marginLeft: SIDE - 8 }} title={say('The salons could not be loaded', 'सैलून लोड नहीं हो सके')} text={list.message ?? undefined} action={say('Try again', 'फिर कोशिश करें')} onPress={refresh} />
            : !salons.length ? <Quiet style={{ marginLeft: SIDE - 8 }} title={say('No salon matches this', 'इससे कोई सैलून नहीं मिला')} text={say('Change the service, the place or a filter.', 'सर्विस, जगह या फ़िल्टर बदलें।')} action={say('Show all salons', 'सारे सैलून दिखाएँ')} onPress={() => { setExtra({}); setWhat({}); }} />
              : salons.map((s, i) => <Stop key={s.id} salon={s} later={later} last={i === salons.length - 1} />)}
      </View>
      {salons.length ? <Tap role="link" onPress={() => go(everything)} label={say('Map, comparison and all filters', 'मैप, तुलना और सारे फ़िल्टर')} style={{ minHeight: 56, justifyContent: 'center', paddingHorizontal: SIDE }}><T size={17} weight={700} color={look.pink}>{say('Map, comparison and all filters', 'मैप, तुलना और सारे फ़िल्टर')}</T></Tap> : null}
      <View accessibilityLiveRegion="polite" accessible accessibilityLabel={list.state === 'ready' ? say(`${salons.length} salons, ${free} free now`, `${salons.length} सैलून, ${free} अभी खाली`) : ''} style={{ height: 1 }} />

      <WhatSheet open={sheet === 'what'} now={what} onClose={() => setSheet(null)} onPick={setWhat} />
      <WhereSheet open={sheet === 'where'} now={at} onClose={() => { setSheet(null); setOwn(true); }} />
      <MoreSheet open={sheet === 'more'} extra={extra} types={types} rupees={rupees} onChange={change} onClose={() => setSheet(null)} onClear={() => setExtra({})} onAll={() => { setSheet(null); go(everything); }} />
    </Frame>
  );
}

/** Kilometres need the phone's own place: one tap asks for it, and only here is it asked. */
function HowFar({ onAllowed }: { onAllowed: () => void }) {
  const { say } = useSay();
  const look = useLook();
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState<'refused' | 'off' | null>(null);
  const ask = async () => {
    setBusy(true);
    try {
      const answer = await Location.requestForegroundPermissionsAsync();
      if (answer.status !== 'granted') {
        if (stopped === 'refused') await Linking.openSettings();
        else if (!answer.canAskAgain) setStopped('refused');
      } else if (await getViewerCoordinatesIfAllowed()) onAllowed();
      else setStopped('off');
    } catch { setStopped('off'); } finally { setBusy(false); }
  };
  const title = busy ? say('Finding you…', 'आपकी जगह देख रहे हैं…') : stopped === 'refused' ? say('Allow location in the phone settings', 'फ़ोन की सेटिंग में लोकेशन की अनुमति दें') : stopped === 'off' ? say('Turn on the phone\'s location and tap again', 'फ़ोन की लोकेशन चालू करके फिर दबाएँ') : say('Show how far each salon is', 'हर सैलून कितनी दूर है, देखें');
  return (
    <Tap onPress={() => void ask()} disabled={busy} label={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, marginHorizontal: SIDE, marginBottom: 20, paddingHorizontal: 16, borderRadius: 16, backgroundColor: look.soft }}>
      <Icon name="pin" color={look.pink} />
      <T weight={700} style={{ flex: 1 }}>{title}</T>
      <Icon name="next" size={18} color={look.mut} />
    </Tap>
  );
}

function MoreSheet({ open, extra, types, rupees, onChange, onClose, onClear, onAll }: { open: boolean; extra: Extra; types: Array<[SalonTypeFilter | null, string]>; rupees: boolean; onChange: (next: Extra) => void; onClose: () => void; onClear: () => void; onAll: () => void }) {
  const { say } = useSay();
  const wrap = { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 20 } as const;
  return (
    <Sheet open={open} title={say('Filters', 'फ़िल्टर')} onClose={onClose} foot={<Row style={{ gap: 10 }}><Go plain title={say('Clear', 'हटाएँ')} onPress={onClear} style={{ flex: 1 }} /><Go title={say('Show salons', 'सैलून दिखाएँ')} onPress={onClose} style={{ flex: 1.6 }} /></Row>}>
      <Title>{say('Salon for', 'सैलून किसके लिए')}</Title>
      <View style={wrap}>{types.map(([id, name]) => <Chip key={name} title={name} on={(extra.salonType ?? null) === id} onPress={() => onChange({ salonType: id })} />)}</View>
      {rupees ? <><Title>{say('Price up to', 'कीमत ज़्यादा से ज़्यादा')}</Title><View style={wrap}><Chip title={say('Any', 'कोई भी')} on={!extra.priceMax} onPress={() => onChange({ priceMax: null })} />{PRICES.map((n) => <Chip key={n} title={money(n, { currency: 'INR', countryCode: 'IN' })} on={extra.priceMax === n} onPress={() => onChange({ priceMax: n })} />)}</View></> : null}
      <Title>{say('Rating from', 'रेटिंग कम से कम')}</Title>
      <View style={wrap}><Chip title={say('Any', 'कोई भी')} on={!extra.minRating} onPress={() => onChange({ minRating: null })} />{[3, 4, 4.5].map((n) => <Chip key={n} title={`${n}+`} on={extra.minRating === n} onPress={() => onChange({ minRating: n })} />)}</View>
      <Choice title={say('Only salons with an offer', 'सिर्फ़ ऑफ़र वाले सैलून')} on={Boolean(extra.offersOnly)} onPress={() => onChange({ offersOnly: !extra.offersOnly })} />
      <Choice title={say('Map, comparison and all filters', 'मैप, तुलना और सारे फ़िल्टर')} onPress={onAll} />
    </Sheet>
  );
}
