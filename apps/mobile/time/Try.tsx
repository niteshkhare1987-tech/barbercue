import { useCallback, useEffect, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import type { HairstylePreviewDto, StyleAdvisorAllowanceDto, StyleJobState } from '@barbercue/shared';
import { useAuth } from '../lib/auth-context';
import { galleryImageUrl, lookError } from '../lib/style-looks-api';
import type { TimeParams } from '../lib/time-routes';
import { useBack, useGo } from './go';
import { ON, SIDE, useLook } from './look';
import { Bar, Chip, Field, Frame, Ghost, Go, Photo, Quiet, Row, T, Tap, Title, Wrong } from './parts';
import { useSay, type Say } from './say';
import { allowanceNow, drawLooks, jobNow, lookById, photoProblem, showExampleToSalon, showToSalon, takePhoto, type GalleryLook, type MyPhoto } from './style-data';
import { NOTE_HI } from './style-notes';

/** What the picture service understands best is written in English; the customer reads the name. */
const IDEAS: Array<{ name: [string, string]; words: string }> = [
  { name: ['Volume at the front', 'आगे से उठे बाल'], words: 'A textured pompadour with volume at the front and tapered sides' },
  { name: ['Short and neat', 'छोटे और साफ़'], words: 'A short textured crop with a soft fringe and clean tapered sides' },
  { name: ['Soft curled ends', 'नीचे से हल्के कर्ल'], words: 'A smooth, bouncy blowout with volume and soft curled ends' },
  { name: ['Warm highlights', 'हल्के भूरे हाइलाइट'], words: 'Warm caramel balayage with face-framing highlights and loose waves' },
  { name: ['Layers to the shoulder', 'कंधे तक लेयर'], words: 'Shoulder-length layers with a soft face-framing shape and rounded ends' },
];

/** One look from the gallery on the customer's photo, or (without a look) what suits their face. */
export default function Try() {
  const id = useRoute<RouteProp<TimeParams, 'TimeTry'>>().params?.look;
  const look = lookById(id);
  const { status } = useAuth();
  const { say, hi } = useSay();
  const colors = useLook();
  const go = useGo();
  const back = useBack();
  const { width } = useWindowDimensions();
  const [free, setFree] = useState<StyleAdvisorAllowanceDto | null | 'failed'>(null);
  const [photo, setPhoto] = useState<MyPhoto | null>(null);
  const [words, setWords] = useState('');
  const [made, setMade] = useState<HairstylePreviewDto[]>([]);
  const [job, setJob] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = status === 'authenticated';
  const read = useCallback(() => { if (signedIn) allowanceNow().then(setFree).catch(() => setFree('failed')); }, [signedIn]);
  useFocusEffect(read);
  const known = free && free !== 'failed' ? free : null;
  const needed = look || words.trim() ? 1 : known?.advisorRunImages ?? 3;
  const enough = Boolean(known?.available) && known!.freeLeftToday >= needed;

  const pick = async (from: 'camera' | 'photos') => {
    setError(null);
    const got = await takePhoto(from);
    if (!got) return;
    if ('problem' in got) { setError(photoProblem(got.problem, say)); return; }
    setPhoto(got.photo);
    setMade([]);
    setJob(null);
  };
  const draw = async () => {
    if (!photo || busy) return;
    setBusy(true);
    setError(null);
    try {
      const out = await drawLooks(photo, look?.id, look ? undefined : words.trim() || undefined);
      setJob(out.jobId ?? null);
      setMade(out.results);
      if (known && typeof out.freeLeftToday === 'number') setFree({ ...known, freeLeftToday: out.freeLeftToday });
    } catch (e) { setError(lookError(e, hi)); } finally { setBusy(false); }
  };
  const wide = Math.min(width, 640) - SIDE * 2;
  const half = Math.floor((wide - 12) / 2);
  const here = look ? `/style-gallery?look=${look.id}` : '/style-advisor';
  const title = look ? look.name : say('Which look suits my face?', 'मेरे चेहरे पर क्या जँचेगा?');
  const ready = signedIn && photo && !made.length && !job;

  return (
    <Frame foot={ready ? <Go title={busy ? '' : look ? say('Put this look on me', 'यह लुक मुझ पर लगाएँ') : needed === 1 ? say('Make my look', 'मेरा लुक बनाएँ') : say(`Show me ${needed} looks`, `मुझे ${needed} लुक दिखाएँ`)} busy={busy} disabled={!enough} onPress={() => void draw()} /> : undefined}>
      <Bar title="" onBack={back} />
      <View style={{ paddingHorizontal: SIDE }}>
        <T size={34} weight={700} height={1.12} accessibilityRole="header" style={{ marginTop: 6 }}>{title}</T>
        <T size={17} color={colors.mut} style={{ marginTop: 4 }}>{look ? say(look.note, NOTE_HI[look.id] ?? look.note) : say('Add a photo from the front. We put new looks on it.', 'सामने से ली हुई फ़ोटो डालें। हम उस पर नए लुक लगाएँगे।')}</T>

        {made.length ? <Results made={made} look={look} wide={wide} half={half} onAgain={() => { setMade([]); setError(null); }} onNewPhoto={() => { setMade([]); setPhoto(null); }} />
          : job ? <Waiting id={job} onBack={() => { setJob(null); read(); }} />
            : (
              <>
                <Row style={{ gap: 12, marginTop: 18, alignItems: 'flex-start' }}>
                  {look ? <View><Photo url={galleryImageUrl(look.id)} name={look.name} style={{ width: half, height: Math.round(half * 1.3), borderRadius: 24 }} /><T size={15} color={colors.mut} style={{ marginTop: 6 }}>{say('Example made by AI', 'AI से बना नमूना')}</T></View> : null}
                  <View style={look ? undefined : { flex: 1 }}>
                    {photo ? <Photo url={photo.uri} name={say('Your photo', 'आपकी फ़ोटो')} style={{ width: look ? half : wide, height: Math.round((look ? half : wide) * (look ? 1.3 : 1.1)), borderRadius: 24 }} />
                      : <Tap onPress={() => (signedIn ? void pick('photos') : go(`/login?next=${encodeURIComponent(here)}`))} label={say('Add your photo', 'अपनी फ़ोटो डालें')} style={{ width: look ? half : wide, height: look ? Math.round(half * 1.3) : 190, borderRadius: 24, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.pink, alignItems: 'center', justifyContent: 'center', padding: 14 }}><T size={44} color={colors.pink} height={1}>+</T><T size={18} weight={700} color={colors.pink} style={{ textAlign: 'center' }}>{say('Add your photo', 'अपनी फ़ोटो डालें')}</T></Tap>}
                    {photo && look ? <T size={15} color={colors.mut} style={{ marginTop: 6 }}>{say('Your photo', 'आपकी फ़ोटो')}</T> : null}
                  </View>
                </Row>
                {signedIn ? (
                  <Row style={{ gap: 10, marginTop: 14 }}>
                    <Go plain title={say('Camera', 'कैमरा')} disabled={busy} onPress={() => void pick('camera')} style={{ flex: 1 }} />
                    <Go plain title={photo ? say('Other photo', 'दूसरी फ़ोटो') : say('My photos', 'मेरी फ़ोटो')} disabled={busy} onPress={() => void pick('photos')} style={{ flex: 1 }} />
                  </Row>
                ) : status === 'loading' ? null : <Quiet style={{ marginTop: 14 }} title={say('Sign in to try it on your photo', 'अपनी फ़ोटो पर आज़माने के लिए साइन इन करें')} action={say('Sign in', 'साइन इन')} onPress={() => go(`/login?next=${encodeURIComponent(here)}`)} />}
                {error ? <Wrong text={error} style={{ marginTop: 14 }} /> : null}
                {!look && signedIn ? (
                  <View style={{ marginTop: 26 }}>
                    <Title>{say('Something special in mind?', 'कुछ खास सोचा है?')}</Title>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, marginBottom: 14 }}>{IDEAS.map((i) => <Chip key={i.words} title={say(...i.name)} on={words === i.words} onPress={() => setWords((now) => (now === i.words ? '' : i.words))} />)}</View>
                    <Field label={say('Or say it in your own words', 'या अपने शब्दों में बताएँ')} value={words} onChangeText={setWords} multiline maxLength={400} editable={!busy} placeholder={say('Longer on top, short at the sides', 'ऊपर से लंबे, साइड से छोटे')} style={{ minHeight: 84, paddingTop: 14, textAlignVertical: 'top' }} />
                  </View>
                ) : null}
                {signedIn ? <T size={16} weight={600} color={known && !enough ? colors.warn : colors.ink} style={{ marginTop: 16 }}>{leftText(free, enough, needed, say)}</T> : null}
                {busy ? <T size={16} color={colors.mut} accessibilityLiveRegion="polite" style={{ marginTop: 6 }}>{known?.queued ? say('Sending your photo…', 'आपकी फ़ोटो भेज रहे हैं…') : say('Making your look. This takes about 15 seconds for each picture.', 'आपका लुक बन रहा है। हर तस्वीर में करीब 15 सेकंड लगते हैं।')}</T> : null}
                {known ? <T size={15} color={colors.mut} style={{ marginTop: 14 }}>{known.queued
                  ? say('Your photo goes to FastQue\'s own computer only to make this look, and is not kept. The finished picture is saved in My looks.', 'आपकी फ़ोटो सिर्फ़ यह लुक बनाने के लिए FastQue के अपने कंप्यूटर पर जाती है और रखी नहीं जाती। तैयार तस्वीर "मेरे लुक" में सेव होती है।')
                  : say('Your photo and your words go to Google Gemini only to make this look. FastQue keeps nothing unless you save the look.', 'आपकी फ़ोटो और आपके शब्द सिर्फ़ यह लुक बनाने के लिए Google Gemini को जाते हैं। लुक सेव न करें तो FastQue कुछ नहीं रखता।')}</T> : null}
                {look ? <Example look={look} signedIn={signedIn} here={here} /> : null}
              </>
            )}
      </View>
    </Frame>
  );
}

function leftText(free: StyleAdvisorAllowanceDto | null | 'failed', enough: boolean, needed: number, say: Say): string {
  if (free === null) return say('Checking your free looks…', 'आपके मुफ़्त लुक देख रहे हैं…');
  if (free === 'failed') return say('Your free looks could not be checked. Open this page again.', 'आपके मुफ़्त लुक पता नहीं चले। यह पेज फिर से खोलें।');
  if (!free.available) return say('AI looks are paused right now. Please try again later.', 'AI लुक अभी रुके हुए हैं। थोड़ी देर बाद कोशिश करें।');
  if (enough) return say(`${free.freeLeftToday} of ${free.freePerDay} free pictures left today`, `आज ${free.freePerDay} में से ${free.freeLeftToday} मुफ़्त तस्वीरें बाकी`);
  return free.freeLeftToday && needed > 1
    ? say(`Only ${free.freeLeftToday} free left today. Choose an idea to make one picture.`, `आज सिर्फ़ ${free.freeLeftToday} मुफ़्त बाकी। एक तस्वीर के लिए कोई सुझाव चुनें।`)
    : say('Your free pictures for today are used up. New ones come tomorrow.', 'आज की मुफ़्त तस्वीरें खत्म। कल फिर मिलेंगी।');
}

/** The gallery picture itself can go to the salon, and it can be booked, without any photo. */
function Example({ look, signedIn, here }: { look: GalleryLook; signedIn: boolean; here: string }) {
  const { say } = useSay();
  const go = useGo();
  return (
    <View style={{ marginTop: 22, gap: 10 }}>
      <Go plain icon="arrow" title={say('Find a salon for this look', 'इस लुक के लिए सैलून खोजें')} onPress={() => go(`/search?style=${encodeURIComponent(look.name)}`)} />
      <Show quiet work={() => showExampleToSalon(look)} title={say('Send this example to my salon', 'यह नमूना मेरे सैलून को दिखाएँ')} before={signedIn ? undefined : () => go(`/login?next=${encodeURIComponent(here)}`)} />
    </View>
  );
}

/** Saves a picture and lets the salon see it with the next visit. */
function Show({ work, title, quiet, before }: { work: () => Promise<void>; title: string; quiet?: boolean; before?: () => void }) {
  const { say, hi } = useSay();
  const colors = useLook();
  const [state, setState] = useState<'no' | 'busy' | 'done'>('no');
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (before) { before(); return; }
    setState('busy');
    setError(null);
    try { await work(); setState('done'); } catch (e) { setError(lookError(e, hi)); setState('no'); }
  };
  if (state === 'done') return <T size={17} weight={700} color={colors.go} accessibilityLiveRegion="polite" style={{ paddingVertical: 12 }}>{say('Your salon will see it at your next visit', 'आपका सैलून इसे अगली विज़िट पर देखेगा')}</T>;
  return <View style={{ gap: 8 }}><Go plain={quiet} title={title} busy={state === 'busy'} onPress={() => void run()} />{error ? <Wrong text={error} /> : null}</View>;
}

function Results({ made, look, wide, half, onAgain, onNewPhoto }: { made: HairstylePreviewDto[]; look: GalleryLook | null; wide: number; half: number; onAgain: () => void; onNewPhoto: () => void }) {
  const { say } = useSay();
  const colors = useLook();
  const go = useGo();
  return (
    <View style={{ marginTop: 18, gap: 26 }}>
      {made.map((r) => (
        <View key={r.styleId}>
          <Photo url={r.previewUrl} name={say(`You with ${r.styleName}`, `${r.styleName} में आप`)} style={{ width: wide, height: Math.round(wide * 1.12), borderRadius: 28 }} />
          <View pointerEvents="none" style={{ position: 'absolute', left: 14, top: 14, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: 'rgba(20,8,28,.72)' }}><T size={15} weight={700} color={ON}>{say('Made by AI', 'AI से बनी')}</T></View>
          <T size={24} weight={700} style={{ marginTop: 12 }}>{r.styleId === 'custom' ? say('Your look', 'आपका लुक') : r.styleName}</T>
          <View style={{ gap: 10, marginTop: 10 }}>
            <Show work={() => showToSalon(r.previewUrl, r.styleName)} title={say('Show it to my salon', 'मेरे सैलून को दिखाएँ')} />
            <Go plain icon="arrow" title={say('Find a salon for it', 'इसके लिए सैलून खोजें')} onPress={() => go(r.styleId === 'custom' ? '/search' : `/search?style=${encodeURIComponent(r.styleName)}`)} />
          </View>
        </View>
      ))}
      {look ? <Row style={{ gap: 12 }}><Photo url={galleryImageUrl(look.id)} name={look.name} style={{ width: Math.round(half * 0.6), height: Math.round(half * 0.75), borderRadius: 18 }} /><T size={15} color={colors.mut} style={{ flex: 1 }}>{say('The example you picked. The real cut depends on your hair and your barber.', 'जो नमूना आपने चुना। असली कट आपके बाल और बार्बर पर निर्भर है।')}</T></Row>
        : <T size={15} color={colors.mut}>{say('The real cut depends on your hair and your barber.', 'असली कट आपके बाल और बार्बर पर निर्भर है।')}</T>}
      <Row style={{ gap: 10 }}>
        <Go plain title={look ? say('Other photo', 'दूसरी फ़ोटो') : say('More looks', 'और लुक')} onPress={look ? onNewPhoto : onAgain} style={{ flex: 1 }} />
        <Go plain title={say('My looks', 'मेरे लुक')} onPress={() => go('/account/style-gallery')} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

/** The picture is made on our own computer, one after another. Nobody has to wait on this screen. */
function Waiting({ id, onBack }: { id: string; onBack: () => void }) {
  const { say } = useSay();
  const colors = useLook();
  const go = useGo();
  const [state, setState] = useState<StyleJobState>('queued');
  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    let missed = 0;
    const look = () => {
      jobNow(id).then((job) => { missed = 0; if (gone) return; setState(job.state); if (job.state === 'queued' || job.state === 'working') timer = setTimeout(look, 15_000); })
        .catch(() => { if (gone) return; missed++; if (missed < 4) timer = setTimeout(look, 15_000); else setState('failed'); });
    };
    look();
    return () => { gone = true; clearTimeout(timer); };
  }, [id]);
  const busy = state === 'queued' || state === 'working';
  return (
    <View accessibilityLiveRegion="polite" style={{ marginTop: 20, gap: 12 }}>
      {busy ? <Ghost style={{ height: 240, borderRadius: 28 }} /> : null}
      <T size={24} weight={700} color={state === 'done' ? colors.go : colors.ink}>{state === 'queued' ? say('Your photo is in line', 'आपकी फ़ोटो लाइन में है') : state === 'working' ? say('Your look is being made', 'आपका लुक बन रहा है') : state === 'done' ? say('Your look is ready', 'आपका लुक तैयार है') : say('This look could not be made', 'यह लुक नहीं बन सका')}</T>
      <T size={17} color={colors.mut}>{busy ? say('It usually takes about 5 minutes, longer when others wait. You can leave this page: we will notify you.', 'आम तौर पर करीब 5 मिनट लगते हैं, भीड़ हो तो ज़्यादा। आप यह पेज छोड़ सकते हैं, हम बता देंगे।') : state === 'done' ? say('You find it in My looks.', 'यह "मेरे लुक" में है।') : say('Your free picture was given back. Please try again.', 'आपकी मुफ़्त तस्वीर वापस मिल गई। दोबारा कोशिश करें।')}</T>
      {state === 'done' ? <Go title={say('See my looks', 'मेरे लुक देखें')} onPress={() => go('/account/style-gallery')} /> : null}
      <Go plain title={state === 'failed' ? say('Try again', 'फिर कोशिश करें') : say('Back', 'वापस')} onPress={onBack} />
    </View>
  );
}
