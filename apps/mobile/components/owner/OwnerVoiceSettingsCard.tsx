import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Speech from 'expo-speech';
import {
  OWNER_VOICE_STYLES,
  OWNER_VOICE_STYLE_LABELS,
  OWNER_VOICE_TONES,
  OWNER_VOICE_TONE_LABELS,
  speechLocaleForVoiceStyle,
  type OwnerVoiceStyle,
  type OwnerVoiceTone,
} from '@barbercue/shared';
import { useAuth } from '../../lib/auth-context';
import { useLanguage } from '../../lib/language-context';
import {
  setMobileOwnerVoiceProfile,
  useMobileOwnerVoiceProfile,
} from '../../lib/owner-voice-preference';
import { registerPushDeviceForUser } from '../../lib/push-notifications';
import { speakBooking } from '../../lib/voice-announce';
import { color, font, fontSize, lineHeightFor, radius, space } from '../../lib/theme';
import { Button, Card } from '../ui';
import { useSay } from './dashboard/parts';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';

function primarySubtag(locale: string | undefined): string {
  return locale?.split(/[-_]/)[0]?.toLowerCase() ?? '';
}

type PhoneAlerts = 'on' | 'silent' | 'off' | 'ask';

/** What the phone itself allows FastQue to do; null while unknown (and always on web). */
function usePhoneAlerts(): { state: PhoneAlerts | null; allow: () => Promise<void> } {
  const { user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;
  const [state, setState] = useState<PhoneAlerts | null>(null);
  const last = useRef<PhoneAlerts | null>(null);

  const refresh = useCallback(async () => {
    if (Platform.OS === 'web') return;
    try {
      const permission = await Notifications.getPermissionsAsync();
      const next: PhoneAlerts = !permission.granted
        ? permission.status === 'undetermined' && permission.canAskAgain ? 'ask' : 'off'
        : permission.ios?.allowsSound === false ? 'silent' : 'on';
      // Just switched on in the phone's settings: register now instead of at the next app start.
      const wasOff = last.current === 'off' || last.current === 'ask';
      if (wasOff && permission.granted) void registerPushDeviceForUser(userRef.current);
      last.current = next;
      setState(next);
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    // The owner comes back here from the phone's settings.
    const subscription = AppState.addEventListener('change', (next) => { if (next === 'active') void refresh(); });
    return () => subscription.remove();
  }, [refresh]);

  const allow = useCallback(async () => {
    await registerPushDeviceForUser(userRef.current);
    last.current = null;
    await refresh();
  }, [refresh]);

  return { state, allow };
}

/** Owner sound settings: spoken announcements on this phone, a test, and the phone's own notification sound. */
export function OwnerVoiceSettingsCard() {
  const { color } = useThemeTokens();
  const { say } = useSay();
  const phone = usePhoneAlerts();
  const [showVoice, setShowVoice] = useState(false);
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const profile = useMobileOwnerVoiceProfile();
  const [voices, setVoices] = useState<Speech.Voice[]>([]);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Speech.getAvailableVoicesAsync()
      .then((result) => {
        if (!cancelled) setVoices(result);
      })
      .catch(() => {
        if (!cancelled) setVoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const locale = speechLocaleForVoiceStyle(profile.style, language);
  const compatibleVoices = useMemo(() => {
    const primary = primarySubtag(locale);
    return voices
      .filter((voice) => primarySubtag(voice.language) === primary)
      .sort((left, right) => {
        const leftExact = left.language?.toLowerCase() === locale.toLowerCase() ? 0 : 1;
        const rightExact = right.language?.toLowerCase() === locale.toLowerCase() ? 0 : 1;
        return leftExact - rightExact || left.name.localeCompare(right.name);
      });
  }, [locale, voices]);

  function setStyle(style: OwnerVoiceStyle) {
    setWarning(null);
    void setMobileOwnerVoiceProfile({ ...profile, style, voiceIdentifier: null });
  }

  function setTone(tone: OwnerVoiceTone) {
    setWarning(null);
    void setMobileOwnerVoiceProfile({ ...profile, tone });
  }

  function selectVoice(identifier: string | null) {
    setWarning(null);
    void setMobileOwnerVoiceProfile({ ...profile, voiceIdentifier: identifier });
  }

  function preview() {
    setWarning(null);
    speakBooking({
      event: 'preview',
      bookingId: 'voice-preview',
      language,
      onHindiVoiceMissing: () =>
        setWarning(Platform.OS === 'ios'
          ? say('No Hindi voice was found on this iPhone. Add one in iPhone Settings, Accessibility, under the spoken content voices, then test again.', 'इस iPhone पर हिंदी आवाज़ नहीं मिली। iPhone सेटिंग, Accessibility में हिंदी आवाज़ जोड़ें, फिर टेस्ट करें।')
          : say('No Hindi voice was found on this phone. Add one in the phone’s text-to-speech settings, then test again.', 'इस फ़ोन पर हिंदी आवाज़ नहीं मिली। फ़ोन की text-to-speech सेटिंग में हिंदी आवाज़ जोड़ें, फिर टेस्ट करें।')),
    });
  }

  return (
    <Card style={styles.card}>
      <Text style={styles.title}>{say('Sound & alerts', 'आवाज़ और अलर्ट')}</Text>
      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.switchTitle}>{say('Spoken announcements', 'बोलकर सूचना')}</Text>
          <Text style={styles.switchNote}>
            {say('Says new queue customers and bookings out loud while FastQue is open on this phone.', 'इस फ़ोन पर FastQue खुला हो तो कतार के नए ग्राहक और बुकिंग बोलकर बताता है।')}
          </Text>
        </View>
        <Switch
          accessibilityLabel={say('Spoken announcements', 'बोलकर सूचना')}
          value={profile.enabled}
          onValueChange={(enabled) => { setWarning(null); void setMobileOwnerVoiceProfile({ ...profile, enabled }); }}
          trackColor={{ true: color.accent }}
        />
      </View>
      {profile.enabled ? (
        <>
          <Button title={say('Test sound', 'आवाज़ टेस्ट करें')} variant="outline" onPress={preview} />
          {warning ? <Text accessibilityRole="alert" style={styles.warning}>{warning}</Text> : null}
          <Text style={styles.caption}>
            {say('Hear nothing? Turn up the volume and turn off silent mode.', 'कुछ सुनाई नहीं दिया? वॉल्यूम बढ़ाएँ और साइलेंट मोड बंद करें।')}
          </Text>
        </>
      ) : null}

      {phone.state ? (
        <View style={styles.phone}>
          <Text style={styles.switchTitle}>{say('Phone notifications', 'फ़ोन की सूचनाएँ')}</Text>
          <Text style={phone.state === 'on' ? styles.switchNote : styles.warning}>
            {phone.state === 'on'
              ? say('On. FastQue can alert you when the app is closed.', 'चालू हैं। ऐप बंद होने पर भी FastQue आपको बता सकता है।')
              : phone.state === 'silent'
                ? say('On, but without sound. Turn on Sounds for FastQue in the phone settings.', 'चालू हैं, पर बिना आवाज़ के। फ़ोन की सेटिंग में FastQue के लिए Sounds चालू करें।')
                : say('Off. You will not be alerted when the app is closed.', 'बंद हैं। ऐप बंद होने पर आपको सूचना नहीं मिलेगी।')}
          </Text>
          {phone.state === 'ask' ? (
            <Button title={say('Allow notifications', 'सूचनाएँ चालू करें')} variant="outline" onPress={() => void phone.allow()} style={styles.phoneButton} />
          ) : (
            <Button title={say('Open phone settings', 'फ़ोन की सेटिंग खोलें')} variant="outline" onPress={() => void Linking.openSettings().catch(() => undefined)} style={styles.phoneButton} />
          )}
        </View>
      ) : null}

      {/* Android speaks in the app language with its best matching voice (see voice-announce.android.ts). */}
      {profile.enabled && Platform.OS !== 'android' ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showVoice }} onPress={() => setShowVoice((open) => !open)} style={styles.toggle}>
          <Text style={styles.toggleText}>
            {showVoice ? say('Hide voice and language', 'आवाज़ और भाषा छिपाएँ') : say('Change voice and language', 'आवाज़ और भाषा बदलें')}
          </Text>
        </Pressable>
      ) : null}
      {profile.enabled && showVoice && Platform.OS !== 'android' ? <>
      <Text style={styles.label}>{say('Announcement language', 'सूचना की भाषा')}</Text>
      <View style={styles.pillRow}>
        {OWNER_VOICE_STYLES.map((style) => (
          <Pressable
            key={style}
            accessibilityRole="radio"
            accessibilityState={{ checked: profile.style === style }}
            onPress={() => setStyle(style)}
            style={[styles.pill, profile.style === style && styles.pillActive]}
          >
            <Text style={[styles.pillText, profile.style === style && styles.pillTextActive]}>
              {OWNER_VOICE_STYLE_LABELS[style]}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>{say('Voice tone', 'आवाज़ का सुर')}</Text>
      <View style={styles.pillRow}>
        {OWNER_VOICE_TONES.map((tone) => (
          <Pressable
            key={tone}
            accessibilityRole="radio"
            accessibilityState={{ checked: profile.tone === tone }}
            onPress={() => setTone(tone)}
            style={[styles.pill, profile.tone === tone && styles.pillActive]}
          >
            <Text style={[styles.pillText, profile.tone === tone && styles.pillTextActive]}>
              {OWNER_VOICE_TONE_LABELS[tone]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>{say('Installed voice', 'फ़ोन में मौजूद आवाज़')}</Text>
      <Pressable
        onPress={() => selectVoice(null)}
        style={[styles.voiceRow, profile.voiceIdentifier === null && styles.voiceRowActive]}
      >
        <Text style={styles.voiceName}>{say('Automatic best match', 'अपने आप सबसे सही')}</Text>
        <Text style={styles.voiceMeta}>{locale}</Text>
      </Pressable>
      {compatibleVoices.map((voice) => (
        <Pressable
          key={voice.identifier}
          onPress={() => selectVoice(voice.identifier)}
          style={[styles.voiceRow, profile.voiceIdentifier === voice.identifier && styles.voiceRowActive]}
        >
          <Text style={styles.voiceName}>{voice.name}</Text>
          <Text style={styles.voiceMeta}>{voice.language}</Text>
        </Pressable>
      ))}
      {compatibleVoices.length === 0 && (
        <Text style={styles.warning}>
          {say(`No voice for ${locale} was found on this phone.`, `इस फ़ोन पर ${locale} की आवाज़ नहीं मिली।`)}
        </Text>
      )}

      </> : null}
    </Card>
  );
}

const makeStyles = ({ color, surface }: ThemeTokens) => StyleSheet.create({
  card: { marginTop: space[4] },
  title: {
    fontFamily: font.displaySemiBold,
    fontSize: fontSize.lg,
    lineHeight: lineHeightFor(fontSize.lg),
    color: color.ink,
    marginBottom: space[2],
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space[3], marginBottom: space[3] },
  switchText: { flex: 1 },
  switchTitle: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: color.ink },
  switchNote: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.muted, marginTop: 2 },
  phone: { marginTop: space[3], paddingTop: space[3], borderTopWidth: 1, borderTopColor: color.border },
  phoneButton: { marginTop: space[3] },
  toggle: { minHeight: 44, justifyContent: 'center', marginTop: space[2] },
  toggleText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.accent },
  label: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.sm,
    lineHeight: lineHeightFor(fontSize.sm),
    color: color.ink,
    marginTop: space[2],
    marginBottom: space[2],
  },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pill: {
    minHeight: 40,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.pill,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
  },
  pillActive: { backgroundColor: color.ink, borderColor: color.ink },
  pillText: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.ink,
  },
  pillTextActive: { color: surface.inverseText },
  caption: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.muted,
    marginTop: space[2],
    marginBottom: space[2],
  },
  voiceRow: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.md,
    paddingHorizontal: space[3],
    paddingVertical: space[2],
    marginBottom: space[2],
  },
  voiceRowActive: { borderColor: color.accent, backgroundColor: color.goldSoft },
  voiceName: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.sm,
    lineHeight: lineHeightFor(fontSize.sm),
    color: color.ink,
  },
  voiceMeta: {
    fontFamily: font.bodyRegular,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.muted,
    marginTop: 2,
  },
  warning: {
    fontFamily: font.bodyMedium,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.accent,
    marginTop: space[2],
  },
});
