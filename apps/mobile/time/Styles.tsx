import { useCallback, useMemo, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { STYLE_GALLERY_CATALOG, type StyleLookDto } from '@barbercue/shared';
import { useAuth } from '../lib/auth-context';
import { galleryImageUrl } from '../lib/style-looks-api';
import { useGo } from './go';
import { Icon } from './icons';
import { BRAND, ON, SIDE, shade, useLook } from './look';
import { Nav } from './Nav';
import { Chip, Frame, Ghost, Go, Logo, Photo, Row, Strip, T, Tap, Title } from './parts';
import { useSay } from './say';
import { myLooks, useLookPicture, type GalleryLook } from './style-data';

type Kind = 'all' | 'hair' | 'beard';
const STEP = 12;
export const lookHref = (id: string): string => `/style-gallery?look=${id}`;

/** The looks first, as large as they go: a customer points at one and sees it on their own face. */
export default function Styles() {
  const { say } = useSay();
  const look = useLook();
  const go = useGo();
  const signedIn = useAuth().status === 'authenticated';
  const { width } = useWindowDimensions();
  const [kind, setKind] = useState<Kind>('all');
  const [many, setMany] = useState(STEP);
  const [mine, setMine] = useState<StyleLookDto[]>([]);
  useFocusEffect(useCallback(() => { if (signedIn) void myLooks().then(setMine).catch(() => undefined); }, [signedIn]));
  const looks = useMemo(() => STYLE_GALLERY_CATALOG.filter((l) => kind === 'all' || l.kind === kind), [kind]);
  const wide = Math.floor((Math.min(width, 640) - SIDE * 2 - 12) / 2);
  const count = (k: Kind) => STYLE_GALLERY_CATALOG.filter((l) => k === 'all' || l.kind === k).length;
  return (
    <Frame nav={<Nav on="styles" />}>
      <View style={{ paddingHorizontal: SIDE }}>
        <Logo />
        <T size={38} weight={700} height={1.12} accessibilityRole="header" style={{ marginTop: 20 }}>{say('See it on you before the cut', 'कटवाने से पहले खुद पर देखें')}</T>
        <Tap onPress={() => go('/style-advisor')} label={say('Which look suits my face? Three looks on your own photo', 'मेरे चेहरे पर क्या जँचेगा? आपकी फ़ोटो पर तीन लुक')} style={[{ borderRadius: 28, padding: 22, marginTop: 20 }, BRAND]}>
          <T size={26} weight={700} color={ON} height={1.15}>{say('Which look suits my face?', 'मेरे चेहरे पर क्या जँचेगा?')}</T>
          <Row style={{ gap: 10, marginTop: 8 }}><T size={17} color={ON} style={{ flex: 1 }}>{say('Add one photo and see three looks on you', 'एक फ़ोटो डालें और खुद पर तीन लुक देखें')}</T><Icon name="arrow" size={26} color={ON} width={2.4} /></Row>
        </Tap>
      </View>

      {mine.length ? (
        <View style={{ marginTop: 28 }}>
          <Title style={{ paddingHorizontal: SIDE }} side={<Tap role="link" onPress={() => go('/account/style-gallery')} label={say('All my looks', 'मेरे सारे लुक')} style={{ minHeight: 44, justifyContent: 'center' }}><T weight={700} color={look.pink}>{say('See all', 'सब देखें')}</T></Tap>}>{say('My looks', 'मेरे लुक')}</Title>
          <Strip gap={10} style={{ paddingTop: 6 }}>{mine.slice(0, 8).map((l) => <Small key={l.id} look={l} />)}</Strip>
        </View>
      ) : null}

      <Title style={{ paddingHorizontal: SIDE, marginTop: 28 }}>{say('Pick a look to try', 'आज़माने के लिए लुक चुनें')}</Title>
      <Strip style={{ paddingTop: 10, paddingBottom: 14 }}>
        {([['all', say('All', 'सब')], ['hair', say('Hair', 'बाल')], ['beard', say('Beard', 'दाढ़ी')]] as Array<[Kind, string]>).map(([id, name]) => <Chip key={id} title={`${name} (${count(id)})`} on={kind === id} onPress={() => { setKind(id); setMany(STEP); }} />)}
      </Strip>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: SIDE }}>
        {looks.slice(0, many).map((l) => <Example key={l.id} look={l} wide={wide} />)}
      </View>
      {many < looks.length ? <Go plain title={say('Show more looks', 'और लुक दिखाएँ')} onPress={() => setMany((n) => n + STEP)} style={{ marginHorizontal: SIDE, marginTop: 16 }} /> : null}
      <T size={15} color={look.mut} style={{ paddingHorizontal: SIDE, marginTop: 18 }}>{say('These examples were made by AI. They are not real customers.', 'ये नमूने AI ने बनाए हैं। ये असली ग्राहक नहीं हैं।')}</T>
    </Frame>
  );
}

function Example({ look, wide }: { look: GalleryLook; wide: number }) {
  const go = useGo();
  return (
    <Tap onPress={() => go(lookHref(look.id))} label={look.name} style={{ width: wide, height: Math.round(wide * 1.24), borderRadius: 24, overflow: 'hidden' }}>
      <Photo url={galleryImageUrl(look.id)} name={look.name} style={{ flex: 1 }} />
      <View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, shade('linear-gradient(180deg, rgba(20,6,28,0) 55%, rgba(20,6,28,.88) 100%)')]} />
      <T size={18} weight={700} color={ON} height={1.15} numberOfLines={2} style={{ position: 'absolute', left: 14, right: 12, bottom: 13 }}>{look.name}</T>
    </Tap>
  );
}

function Small({ look }: { look: StyleLookDto }) {
  const { say } = useSay();
  const colors = useLook();
  const go = useGo();
  const uri = useLookPicture(look.id);
  const name = look.label ?? say('Saved look', 'सेव किया लुक');
  return (
    <Tap onPress={() => go('/account/style-gallery')} label={look.useNext ? say(`${name}, for the next visit`, `${name}, अगली विज़िट के लिए`) : name} style={{ width: 108 }}>
      <View style={{ width: 108, height: 132, borderRadius: 20, overflow: 'hidden', borderWidth: look.useNext ? 3 : 0, borderColor: colors.go }}>{uri ? <Photo url={uri} name={name} style={{ flex: 1 }} /> : <Ghost style={{ flex: 1, borderRadius: 0 }} />}</View>
      <T size={15} weight={600} numberOfLines={1} style={{ marginTop: 6 }}>{name}</T>
      {look.useNext ? <T size={14} weight={600} color={colors.go} numberOfLines={1}>{say('Next visit', 'अगली विज़िट')}</T> : null}
    </Tap>
  );
}
