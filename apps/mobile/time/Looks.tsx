import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { StyleLookDto } from '@barbercue/shared';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { useBack, useGo } from './go';
import { SIDE, useLook } from './look';
import { Nav } from './Nav';
import { Bar, Field, Frame, Ghost, Go, Photo, Quiet, Row, Sheet, T, Tap, Wrong } from './parts';
import { useSay } from './say';
import { addLook, myLooks, photoProblem, removeLook, showNextTime, takePhoto, useLookPicture, type MyPhoto } from './style-data';

/** The pictures a customer kept. The chosen one goes to the salon with the next booking or place in line. */
export default function Looks() {
  const { status } = useAuth();
  const { say } = useSay();
  const colors = useLook();
  const go = useGo();
  const back = useBack();
  const [looks, setLooks] = useState<StyleLookDto[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<StyleLookDto | null>(null);
  const [own, setOwn] = useState<MyPhoto | null>(null);
  const [name, setName] = useState('');
  const signedIn = status === 'authenticated';
  const said = useCallback((e: unknown) => (e instanceof ApiError ? e.message : say('Something went wrong. Please try again.', 'कुछ गड़बड़ हुई। दोबारा कोशिश करें।')), [say]);
  const load = useCallback(() => myLooks().then((l) => { setLooks(l); setError(null); }).catch((e: unknown) => setError(said(e))), [said]);
  useFocusEffect(useCallback(() => { if (signedIn) void load(); }, [load, signedIn]));
  const act = async (id: string, work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(id);
    setError(null);
    try { await work(); await load(); return true; } catch (e) { setError(said(e)); return false; } finally { setBusy(null); }
  };
  const add = async () => {
    setError(null);
    const got = await takePhoto('photos');
    if (!got) return;
    if ('problem' in got) setError(photoProblem(got.problem, say)); else { setName(''); setOwn(got.photo); }
  };
  const next = looks?.find((l) => l.useNext);
  return (
    <Frame nav={<Nav on="styles" />}>
      <Bar title="" onBack={back} />
      <View style={{ paddingHorizontal: SIDE }}>
        <T size={38} weight={700} height={1.12} accessibilityRole="header" style={{ marginTop: 6 }}>{say('My looks', 'मेरे लुक')}</T>
        <T size={17} color={colors.mut} style={{ marginTop: 4 }}>{say('Choose one, and your salon sees it when you book or join the line.', 'एक चुनें, और बुक करते या लाइन में लगते ही आपका सैलून उसे देखेगा।')}</T>
        {next ? <Row style={{ gap: 12, borderRadius: 22, padding: 16, marginTop: 16, backgroundColor: colors.goSoft }}><T size={17} weight={600} color={colors.go} style={{ flex: 1 }}>{say(`Next visit: ${next.label ?? 'your chosen look'}`, `अगली विज़िट: ${next.label ?? 'चुना हुआ लुक'}`)}</T><Tap onPress={() => go('/account/discover')} label={say('Find a salon', 'सैलून खोजें')} style={{ minHeight: 44, justifyContent: 'center' }}><T weight={700} color={colors.go}>{say('Find a salon', 'सैलून खोजें')}</T></Tap></Row> : null}
        {error ? <Wrong text={error} style={{ marginTop: 14 }} /> : null}
        {status === 'unauthenticated' ? <Quiet style={{ marginTop: 18 }} title={say('Sign in to see your looks', 'अपने लुक देखने के लिए साइन इन करें')} action={say('Sign in', 'साइन इन')} onPress={() => go('/login?next=%2Faccount%2Fstyle-gallery')} />
          : looks === null ? (error ? <Go plain title={say('Try again', 'फिर कोशिश करें')} onPress={() => void load()} style={{ marginTop: 14 }} /> : <Ghost style={{ height: 300, marginTop: 18, borderRadius: 28 }} />)
            : !looks.length ? <Quiet style={{ marginTop: 18 }} title={say('No looks yet', 'अभी कोई लुक नहीं')} text={say('Try one on your photo and tap "Show it to my salon".', 'अपनी फ़ोटो पर एक आज़माएँ और "मेरे सैलून को दिखाएँ" दबाएँ।')} action={say('Try a look', 'लुक आज़माएँ')} onPress={() => go('/style-gallery')} />
              : <View style={{ gap: 26, marginTop: 20 }}>{looks.map((l) => <One key={l.id} look={l} busy={busy === l.id} onUse={() => void act(l.id, () => showNextTime(l.id, !l.useNext))} onRemove={() => setGone(l)} />)}</View>}
        {signedIn ? <Go plain icon="plus" title={say('Add a picture I have', 'मेरे पास की तस्वीर जोड़ें')} busy={busy === 'add'} onPress={() => void add()} style={{ marginTop: 24 }} /> : null}
      </View>
      <Sheet open={Boolean(gone)} title={say('Delete this look?', 'यह लुक हटाएँ?')} onClose={() => setGone(null)} foot={<View style={{ gap: 10 }}><Go title={say('Keep it', 'रहने दें')} onPress={() => setGone(null)} /><Go plain title={say('Yes, delete it', 'हाँ, हटाएँ')} busy={Boolean(gone) && busy === gone?.id} onPress={() => { const l = gone; if (l) void act(l.id, () => removeLook(l.id)).then(() => setGone(null)); }} /></View>}>
        <T size={17}>{say('Salons you showed it to will no longer see it.', 'जिन सैलून को दिखाया था, वे इसे फिर नहीं देख पाएँगे।')}</T>
      </Sheet>
      <Sheet open={Boolean(own)} title={say('Keep this picture', 'यह तस्वीर रखें')} onClose={() => setOwn(null)} foot={<Go title={say('Save', 'सेव करें')} busy={busy === 'add'} onPress={() => { const p = own; if (p) void act('add', () => addLook(p, name.trim() || null)).then(() => setOwn(null)); }} />}>
        {own ? <Photo url={own.uri} name={say('Your picture', 'आपकी तस्वीर')} style={{ height: 260, borderRadius: 22, marginBottom: 16 }} /> : null}
        <Field label={say('Name, if you like', 'चाहें तो नाम दें')} value={name} onChangeText={setName} maxLength={80} />
      </Sheet>
    </Frame>
  );
}

function One({ look, busy, onUse, onRemove }: { look: StyleLookDto; busy: boolean; onUse: () => void; onRemove: () => void }) {
  const { say } = useSay();
  const colors = useLook();
  const uri = useLookPicture(look.id);
  const name = look.label ?? say('Saved look', 'सेव किया लुक');
  return (
    <View>
      <View style={{ height: 340, borderRadius: 28, overflow: 'hidden', borderWidth: look.useNext ? 4 : 0, borderColor: colors.go }}>{uri ? <Photo url={uri} name={name} style={{ flex: 1 }} /> : <Ghost style={{ flex: 1, borderRadius: 0 }} />}</View>
      <Row style={{ justifyContent: 'space-between', gap: 12, marginTop: 8 }}>
        <T size={21} weight={700} numberOfLines={2} style={{ flex: 1 }}>{name}</T>
        <Tap onPress={onRemove} label={say(`Delete ${name}`, `${name} हटाएँ`)} style={{ minHeight: 48, justifyContent: 'center' }}><T weight={600} color={colors.mut}>{say('Delete', 'हटाएँ')}</T></Tap>
      </Row>
      <Go plain={look.useNext} title={look.useNext ? say('Do not show it next time', 'अगली बार न दिखाएँ') : say('Show it at my next visit', 'अगली विज़िट पर दिखाएँ')} busy={busy} onPress={onUse} />
    </View>
  );
}
