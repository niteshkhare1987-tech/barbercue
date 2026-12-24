import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { DISCOVERY_PATHS, POPULAR_SERVICES, type CityDto, type ServiceSuggestionDto } from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import { resolveHomeLocation } from '../lib/home-location';
import { filterCities, setLocationChoice, type LocationChoice } from '../lib/location-choice';
import type { Wish } from './data';
import { Icon } from './icons';
import { useLook } from './look';
import { Choice, Field, Quiet, Sheet, T, Tap, Wrong } from './parts';
import { useSay, type Say } from './say';

/** The popular services in a sentence: "I want a haircut", "मुझे हेयरकट चाहिए". */
const IN_A_SENTENCE: Record<string, readonly [string, string]> = {
  haircut: ['haircut', 'हेयरकट'], 'beard-styling': ['beard trim', 'दाढ़ी स्टाइल'], shaving: ['shave', 'शेव'], facial: ['facial', 'फेशियल'], 'hair-spa': ['hair spa', 'हेयर स्पा'],
  'hair-color': ['hair colour', 'हेयर कलर'], massage: ['massage', 'मसाज'], cleanup: ['cleanup', 'क्लीनअप'], bleach: ['bleach', 'ब्लीच'], detan: ['detan', 'डी-टैन'],
};
const upper = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1);
export function wishText(wish: Pick<Wish, 'popular' | 'text' | 'shopName'>, say: Say, first = false): string {
  if (wish.shopName) return wish.shopName;
  const known = wish.popular ? IN_A_SENTENCE[wish.popular] : undefined;
  const text = known ? say(known[0], known[1]) : wish.text || say('any service', 'कोई भी सर्विस');
  return first ? upper(text) : text;
}

type What = Pick<Wish, 'popular' | 'text' | 'shopName'>;
/** What do you want? One of the popular services, any other service, or a salon by its name. */
export function WhatSheet({ open, now, onClose, onPick }: { open: boolean; now: What; onClose: () => void; onPick: (what: What) => void }) {
  const { say } = useSay();
  const look = useLook();
  const [typed, setTyped] = useState('');
  const [hints, setHints] = useState<ServiceSuggestionDto[]>([]);
  const words = typed.trim();
  useEffect(() => { if (open) setTyped(''); }, [open]);
  useEffect(() => {
    if (words.length < 2) { setHints([]); return undefined; }
    let gone = false;
    const timer = setTimeout(() => {
      apiFetch<ServiceSuggestionDto[]>(`${DISCOVERY_PATHS.salons}/${DISCOVERY_PATHS.serviceSuggestions}?q=${encodeURIComponent(words)}&limit=8`)
        .then((r) => { if (!gone) setHints(Array.isArray(r) ? r : []); })
        .catch(() => { if (!gone) setHints([]); });
    }, 250);
    return () => { gone = true; clearTimeout(timer); };
  }, [words]);
  const pick = (what: What) => { onPick({ popular: null, text: null, shopName: null, ...what }); onClose(); };
  return (
    <Sheet open={open} title={say('What do you want?', 'आपको क्या चाहिए?')} onClose={onClose}>
      <Field label={say('A service or a salon', 'सर्विस या सैलून')} value={typed} onChangeText={setTyped} returnKeyType="search" onSubmitEditing={() => { if (words) pick({ text: words }); }} autoCorrect={false} />
      <View style={{ height: 8 }} />
      {words ? (
        <>
          {hints.map((h) => <Choice key={h.name} title={h.name} note={h.category ?? undefined} onPress={() => pick({ text: h.name })} />)}
          <Choice title={say(`Services like “${words}”`, `“${words}” जैसी सर्विस`)} onPress={() => pick({ text: words })} side={<Icon name="search" color={look.mut} />} />
          <Choice title={say(`Salons named “${words}”`, `“${words}” नाम के सैलून`)} onPress={() => pick({ shopName: words })} side={<Icon name="pin" color={look.mut} />} />
        </>
      ) : (
        <>
          {POPULAR_SERVICES.map((s) => <Choice key={s.id} title={wishText({ popular: s.id }, say, true)} on={now.popular === s.id} onPress={() => pick({ popular: s.id })} />)}
          <Choice title={say('Any service', 'कोई भी सर्विस')} on={!now.popular && !now.text && !now.shopName} onPress={() => pick({})} />
        </>
      )}
    </Sheet>
  );
}

let cityList: CityDto[] | null = null;
/** Where? The phone's own place, or a city with salons. The phone is asked only when that is tapped. */
export function WhereSheet({ open, now, onClose }: { open: boolean; now: LocationChoice | null; onClose: () => void }) {
  const { say } = useSay();
  const look = useLook();
  const [cities, setCities] = useState<CityDto[] | null>(cityList);
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState('');
  const [looking, setLooking] = useState(false);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    setTyped('');
    setRefused(false);
    if (cityList) return undefined;
    let gone = false;
    setFailed(false);
    apiFetch<CityDto[]>(DISCOVERY_PATHS.cities)
      .then((r) => { cityList = Array.isArray(r) ? r : []; if (!gone) setCities(cityList); })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [open]);
  const shown = useMemo(() => filterCities(cities ?? [], typed), [cities, typed]);
  const pick = (choice: LocationChoice | null) => { setLocationChoice(choice); onClose(); };
  const here = async () => {
    setLooking(true);
    setRefused(false);
    try {
      const r = await resolveHomeLocation(true, true);
      if (r) pick({ kind: 'gps', label: r.label, coords: r.coords }); else setRefused(true);
    } catch { setRefused(true); } finally { setLooking(false); }
  };
  return (
    <Sheet open={open} title={say('Where?', 'कहाँ?')} onClose={onClose}>
      <Tap onPress={() => void here()} disabled={looking} label={say('Near me', 'मेरे आसपास')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderRadius: 18, paddingHorizontal: 16, backgroundColor: look.soft }}>
        {looking ? <ActivityIndicator color={look.pink} /> : <Icon name="nav" color={look.pink} />}
        <T size={18} weight={700}>{looking ? say('Finding you…', 'आपकी जगह देख रहे हैं…') : say('Near me', 'मेरे आसपास')}</T>
      </Tap>
      {refused ? <Wrong style={{ marginTop: 10 }} text={say('Could not get your location. Allow location access, or choose a city.', 'लोकेशन नहीं मिली। अनुमति दें या शहर चुनें।')} /> : null}
      <View style={{ height: 16 }} />
      <Field label={say('City', 'शहर')} value={typed} onChangeText={setTyped} autoCorrect={false} />
      <View style={{ height: 6 }} />
      {failed ? <Quiet title={say('The cities could not be loaded', 'शहर लोड नहीं हो सके')} text={say('Check your internet and open this again.', 'इंटरनेट देखें और दोबारा खोलें।')} />
        : cities === null ? <ActivityIndicator color={look.pink} style={{ margin: 24 }} />
          : (
            <>
              {typed ? null : <Choice title={say('Any city', 'कोई भी शहर')} on={!now} onPress={() => pick(null)} />}
              {shown.map((c) => <Choice key={c.id} title={c.name} note={c.state ?? undefined} on={now?.kind === 'city' && now.city.id === c.id} onPress={() => pick({ kind: 'city', city: { id: c.id, name: c.name, slug: c.slug, countryCode: c.countryCode, state: c.state } })} />)}
              {typed && !shown.length ? <Quiet style={{ marginTop: 8 }} title={say('No salons there yet', 'वहाँ अभी कोई सैलून नहीं है')} /> : null}
            </>
          )}
    </Sheet>
  );
}

export type When = 'now' | 'later';
export function WhenSheet({ open, now, onClose, onPick }: { open: boolean; now: When; onClose: () => void; onPick: (when: When) => void }) {
  const { say } = useSay();
  const pick = (when: When) => { onPick(when); onClose(); };
  return (
    <Sheet open={open} title={say('When?', 'कब?')} onClose={onClose}>
      <Choice title={say('Right now', 'अभी')} note={say('Walk in or join a live line', 'सीधे जाएँ या लाइव लाइन में लगें')} on={now === 'now'} onPress={() => pick('now')} />
      <Choice title={say('Another time', 'बाद में')} note={say('Book a day and a time', 'दिन और समय बुक करें')} on={now === 'later'} onPress={() => pick('later')} />
    </Sheet>
  );
}
