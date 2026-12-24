import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { QUEUE_ENTRIES_PATH, type QueueFeedbackDto } from '@barbercue/shared';
import { ApiError, apiFetch } from '../lib/api';
import { useLook } from './look';
import { Field, Go, Row, T, Tap, Wrong } from './parts';
import { useSay } from './say';

/** Stars and a few words after a visit from the live line. A review needs a booking, so this has an address of its own. */
export function Rate({ entryId, token, style }: { entryId: string; token?: string | null; style?: object }) {
  const { say } = useSay();
  const look = useLook();
  const headers = token ? { 'X-Queue-Guest-Token': token } : undefined;
  const path = `${QUEUE_ENTRIES_PATH}/${entryId}/${token ? 'guest-feedback' : 'feedback'}`;
  const [given, setGiven] = useState<number | null | undefined>(undefined);
  const [stars, setStars] = useState(0);
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    apiFetch<QueueFeedbackDto | null>(path, { headers }).then((r) => { if (!gone) setGiven(r?.rating ?? null); }).catch(() => { if (!gone) setGiven(null); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, token]);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch<QueueFeedbackDto>(path, { method: 'POST', headers, body: JSON.stringify({ rating: stars, ...(words.trim() ? { comment: words.trim() } : {}) }) });
      setGiven(stars);
    } catch (e) {
      // Already given, for example on another phone.
      if (e instanceof ApiError && e.status === 409) setGiven(stars);
      else setError(e instanceof ApiError ? e.message : say('Could not send this. Please try again.', 'नहीं भेजा जा सका। दोबारा कोशिश करें।'));
    } finally { setBusy(false); }
  };
  if (given === undefined) return null;
  return (
    <View style={[{ borderRadius: 24, padding: 20, backgroundColor: look.soft }, style]}>
      <T size={21} weight={700} accessibilityRole="header">{given ? say('Thank you', 'धन्यवाद') : say('How was your visit?', 'आपकी विज़िट कैसी रही?')}</T>
      {given ? <T size={26} color={look.warn} style={{ marginTop: 4 }} accessibilityLabel={say(`${given} of 5 stars`, `5 में से ${given} स्टार`)}>{'★'.repeat(given)}</T> : (
        <>
          <Row style={{ gap: 4, marginTop: 8, marginLeft: -4 }}>
            {[1, 2, 3, 4, 5].map((n) => <Tap key={n} role="radio" selected={stars === n} onPress={() => setStars(n)} label={say(`${n} star${n > 1 ? 's' : ''}`, `${n} स्टार`)} style={{ width: 50, height: 50, alignItems: 'center', justifyContent: 'center' }}><T size={38} height={1.1} color={n <= stars ? '#f59a00' : look.mut} maxFontSizeMultiplier={1}>{n <= stars ? '★' : '☆'}</T></Tap>)}
          </Row>
          {stars ? (
            <View style={{ gap: 12, marginTop: 10 }}>
              <Field label={say('Tell us more, if you like', 'चाहें तो और बताएँ')} value={words} onChangeText={setWords} multiline maxLength={1000} style={{ backgroundColor: look.bg, minHeight: 84, paddingTop: 14, textAlignVertical: 'top' }} />
              {error ? <Wrong text={error} /> : null}
              <Go title={say('Send', 'भेजें')} busy={busy} onPress={() => void send()} />
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}
