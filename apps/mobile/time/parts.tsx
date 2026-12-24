import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './icons';
import { BRAND, HOT, ON, shade, SIDE, underline, useLook } from './look';
import { useSay } from './say';

// ---------- words and numbers ----------
type Weight = 400 | 500 | 600 | 700;
const FACE: Record<Weight, string> = { 400: 'AnekLatin-Regular', 500: 'AnekLatin-Medium', 600: 'AnekLatin-SemiBold', 700: 'AnekLatin-Bold' };
const DEVANAGARI = /[ऀ-ॿ]/;
const wordsOf = (children: ReactNode): string => (Array.isArray(children) ? children.map(wordsOf).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '');
/** The brand font has no Hindi letters: Hindi uses the phone's own font at the same weight. */
export const face = (weight: Weight, text = ''): TextStyle => (DEVANAGARI.test(text) ? { fontWeight: `${weight}` } : { fontFamily: FACE[weight] });

export function T({ size = 16, weight = 400, color, height, style, children, ...rest }: TextProps & { size?: number; weight?: Weight; color?: string; height?: number }) {
  const look = useLook();
  const text = wordsOf(children);
  const tall = DEVANAGARI.test(text) ? 1.12 : 1;
  return (
    <Text
      maxFontSizeMultiplier={size >= 26 ? 1.15 : 1.35}
      {...rest}
      style={[{ fontSize: size, lineHeight: Math.round(size * (height ?? 1.28) * tall), color: color ?? look.ink, letterSpacing: size >= 26 ? -size * 0.02 : 0, includeFontPadding: false }, face(weight, text), style]}
    >
      {children}
    </Text>
  );
}

/** A big number, exactly as high as its digits. */
export function Num({ children, size, color, style }: { children: string | number; size: number; color: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ height: size * 0.65, overflow: 'visible' }, style]}>
      <Text maxFontSizeMultiplier={1} numberOfLines={1} style={{ fontFamily: 'AnekLatinCondensed-Bold', fontSize: size, lineHeight: size * 1.1, height: size * 1.1, marginTop: -size * 0.255, letterSpacing: -size * 0.03, paddingRight: size * 0.05, color, includeFontPadding: false }}>{children}</Text>
    </View>
  );
}

export const Row = ({ children, style, ...rest }: { children: ReactNode; style?: StyleProp<ViewStyle> } & Omit<React.ComponentProps<typeof View>, 'style'>) => <View {...rest} style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;

export function Tap({ onPress, label, style, children, disabled, selected, role = 'button', hint }: { onPress: () => void; label: string; style?: StyleProp<ViewStyle>; children?: ReactNode; disabled?: boolean; selected?: boolean; role?: 'button' | 'link' | 'checkbox' | 'radio' | 'tab'; hint?: string }) {
  return (
    <Pressable
      onPress={onPress} disabled={disabled} accessibilityRole={role} accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled: Boolean(disabled), ...(selected === undefined ? {} : role === 'checkbox' ? { checked: selected } : { selected }) }}
      style={({ pressed }) => [style, pressed && { opacity: 0.72 }]}
    >
      {children}
    </Pressable>
  );
}

// ---------- the sentence: what you want is a sentence you can change ----------
export type Piece = string | { key: string; text: string; label: string; onPress: () => void };
/** '\n' in a text starts a new line. */
export function Sentence({ pieces, size, onDark = false }: { pieces: Piece[]; size: number; onDark?: boolean }) {
  const look = useLook();
  const ink = onDark ? ON : look.ink;
  const gap = Math.round(size * 0.23);
  const high = Math.round(size * 1.18);
  const out: ReactNode[] = [];
  pieces.forEach((piece, i) => {
    if (typeof piece !== 'string') {
      // A long answer may run over two lines: its words are drawn one by one, so each line has its underline.
      const words = piece.text.length > 14 ? piece.text.split(/\s+/) : [piece.text];
      words.forEach((word, k) => out.push(
        <Pressable
          key={`${piece.key}.${k}`} onPress={piece.onPress} accessibilityRole="button" accessible={!k} accessibilityLabel={k ? undefined : piece.label} importantForAccessibility={k ? 'no-hide-descendants' : 'yes'} accessibilityElementsHidden={k > 0}
          style={({ pressed }) => [{ paddingRight: k < words.length - 1 ? gap : 0, marginRight: k < words.length - 1 ? 0 : gap, maxWidth: '100%', flexShrink: 1 }, pressed && { opacity: 0.72 }]}
        >
          <View style={[{ position: 'absolute', left: 0, right: 0, bottom: size * 0.07, height: Math.max(3, Math.round(size * 0.11)), borderRadius: words.length > 1 ? 0 : 2 }, onDark ? { backgroundColor: 'rgba(255,255,255,.8)' } : underline(k / words.length, (k + 1) / words.length)]} />
          <T size={size} weight={700} color={onDark ? ON : look.pink} height={1.18}>{word}</T>
        </Pressable>,
      ));
      return;
    }
    piece.split(/(\n)|\s+/).filter(Boolean).forEach((word, j) => out.push(word === '\n'
      ? <View key={`${i}.${j}`} style={{ width: '100%', height: 0 }} />
      : <T key={`${i}.${j}`} size={size} weight={600} color={ink} height={1.18} style={{ marginRight: gap, minHeight: high }}>{word}</T>));
  });
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' }} accessibilityRole="header">{out}</View>;
}

// ---------- buttons ----------
export function Go({ title, onPress, icon, busy, disabled, style, plain, white }: { title: string; onPress: () => void; icon?: IconName; busy?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; plain?: boolean; white?: boolean }) {
  const look = useLook();
  const color = white ? HOT : plain ? look.ink : ON;
  return (
    <Tap onPress={onPress} label={title} disabled={disabled || busy} style={[{ minHeight: 58, borderRadius: 18, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }, white ? { backgroundColor: ON } : plain ? { backgroundColor: look.soft } : BRAND, disabled && { opacity: 0.45 }, style]}>
      {busy ? <ActivityIndicator color={color} /> : <><T size={19} weight={700} color={color} style={{ textAlign: 'center', flexShrink: 1 }}>{title}</T>{icon ? <Icon name={icon} color={color} width={2.2} /> : null}</>}
    </Tap>
  );
}

export function Round({ icon, label, onPress, filled, glass, count }: { icon: IconName; label: string; onPress: () => void; filled?: boolean; glass?: boolean; count?: number }) {
  const look = useLook();
  return (
    <Tap onPress={onPress} label={count ? `${label}, ${count}` : label} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: glass ? 'rgba(20,8,28,.55)' : 'transparent' }}>
      <Icon name={icon} color={glass ? ON : look.ink} filled={filled} />
      {count ? <View style={{ position: 'absolute', right: 8, top: 7, minWidth: 11, height: 11, borderRadius: 6, backgroundColor: glass ? ON : look.pink }} /> : null}
    </Tap>
  );
}

export function Chip({ title, on, onPress }: { title: string; on: boolean; onPress: () => void }) {
  const look = useLook();
  return (
    <Tap onPress={onPress} label={title} selected={on} style={{ minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 13, backgroundColor: on ? look.fill : look.soft }}>
      <T size={15} weight={600} color={on ? ON : look.ink}>{title}</T>
    </Tap>
  );
}

// ---------- pictures ----------
/** The salon's own photo. Without one: its first letter on a calm colour, never somebody else's picture. */
export function Photo({ url, name, style }: { url: string | null | undefined; name: string; style: StyleProp<ViewStyle> }) {
  const [failed, setFailed] = useState<string | null>(null);
  const show = Boolean(url) && failed !== url;
  return (
    <View style={[{ overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, show ? { backgroundColor: '#2b1c38' } : shade('linear-gradient(150deg, #4a2f63 0%, #1f1229 100%)'), style]}>
      {show
        ? <Image source={{ uri: url! }} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod={Platform.OS === 'android' ? 'resize' : undefined} onError={() => setFailed(url!)} accessibilityLabel={name} />
        : <T size={34} weight={700} color="rgba(255,255,255,.34)">{(name.trim()[0] ?? 'F').toUpperCase()}</T>}
    </View>
  );
}

// ---------- the frame of a screen ----------
export function Frame({ children, nav, foot, refreshing, onRefresh, over, light, scroll = true, background }: {
  children: ReactNode; nav?: ReactNode; foot?: ReactNode; refreshing?: boolean; onRefresh?: () => void;
  /** The top of the screen is a photo or the gradient that runs up behind the clock. */
  over?: boolean;
  /** White clock and battery. */
  light?: boolean; scroll?: boolean; background?: string;
}) {
  const look = useLook();
  const safe = useSafeAreaInsets();
  const focused = useIsFocused();
  const color = background ?? look.bg;
  // Behind the clock: nothing while the photo or gradient is there, the colour of the screen once the page has moved up.
  const [past, setPast] = useState(false);
  const covered = scroll && (!over || past);
  return (
    <View style={{ flex: 1, backgroundColor: color }}>
      {focused ? <StatusBar style={(light && !past) || look.dark ? 'light' : 'dark'} /> : null}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {scroll ? (
          <ScrollView
            style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
            onScroll={over ? (e) => setPast(e.nativeEvent.contentOffset.y > 320) : undefined} scrollEventThrottle={32}
            contentContainerStyle={{ paddingTop: over ? 0 : safe.top + 8, paddingBottom: 28 + (nav || foot ? 0 : safe.bottom), flexGrow: 1 }}
            refreshControl={onRefresh && Platform.OS !== 'web' ? <RefreshControl refreshing={Boolean(refreshing)} onRefresh={onRefresh} tintColor={look.pink} colors={[look.pink]} progressViewOffset={over ? safe.top : 0} /> : undefined}
          >
            {children}
          </ScrollView>
        ) : <View style={{ flex: 1, paddingTop: over ? 0 : safe.top + 8 }}>{children}</View>}
        {foot ? <View style={{ paddingHorizontal: SIDE, paddingTop: 12, paddingBottom: Math.max(safe.bottom, 12), backgroundColor: color, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: look.line }}>{foot}</View> : null}
      </KeyboardAvoidingView>
      {nav}
      {covered && safe.top ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: safe.top, backgroundColor: color }} /> : null}
    </View>
  );
}

const LOCKUP = require('../assets/brand/fastque-clean-lockup.png');
/** The picture is 958 × 259; the drawing inside it stands at 114, 82 and is 746 × 147. */
const ART = { width: 958, height: 259, left: 114, top: 82, wide: 746, high: 147 };
/**
 * Our original logo, never redrawn or retyped. It is made for a dark ground, so on a light screen,
 * on a photo and on the gradient it brings its own.
 */
export function Logo({ onDark = false, size = 40 }: { onDark?: boolean; size?: number }) {
  const look = useLook();
  const bare = look.dark && !onDark;
  const high = Math.round(size * 0.66);
  const k = high / ART.high;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="FastQue, Good looks. Less waiting." style={{ flexDirection: 'row' }}>
      <View style={bare ? undefined : { height: size, paddingHorizontal: Math.round(size * 0.26), borderRadius: Math.round(size * 0.32), backgroundColor: '#120b18', justifyContent: 'center' }}>
        <View style={{ width: Math.round(ART.wide * k), height: high, overflow: 'hidden' }}>
          <Image source={LOCKUP} style={{ position: 'absolute', left: -ART.left * k, top: -ART.top * k, width: ART.width * k, height: ART.height * k }} resizeMode="stretch" accessible={false} />
        </View>
      </View>
    </View>
  );
}

/** Back arrow, our logo and one action; the title of the screen stands below. */
export function Bar({ title, onBack, right }: { title: string; onBack: () => void; right?: ReactNode }) {
  const { say } = useSay();
  return (
    <View style={{ paddingHorizontal: SIDE - 11 }}>
      <Row style={{ minHeight: 48 }}>
        <Round icon="back" label={say('Back', 'वापस')} onPress={onBack} />
        <View style={{ flex: 1, alignItems: 'center' }}><Logo size={34} /></View>
        <View style={{ minWidth: 44, alignItems: 'flex-end' }}>{right}</View>
      </Row>
      {title ? <T size={18} weight={700} numberOfLines={1} style={{ textAlign: 'center', paddingHorizontal: 11, marginTop: 4 }}>{title}</T> : null}
    </View>
  );
}

/** A row that moves sideways; it is only as high as what is in it. */
export function Strip({ children, gap = 8, style }: { children: ReactNode; gap?: number; style?: StyleProp<ViewStyle> }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }} contentContainerStyle={[{ gap, paddingHorizontal: SIDE }, style]}>{children}</ScrollView>;
}

export function Title({ children, side, style }: { children: string; side?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Row style={[{ justifyContent: 'space-between', gap: 12 }, style]}>
      <T size={21} weight={700} accessibilityRole="header" style={{ flexShrink: 1 }}>{children}</T>
      {side}
    </Row>
  );
}

/** A quiet message with one way on: nothing found, no connection, nothing yet. */
export function Quiet({ title, text, action, onPress, style }: { title: string; text?: string; action?: string; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  const look = useLook();
  return (
    <View style={[{ borderRadius: 22, padding: 20, backgroundColor: look.soft, gap: 4 }, style]}>
      <T size={18} weight={700}>{title}</T>
      {text ? <T color={look.mut}>{text}</T> : null}
      {action && onPress ? <Tap onPress={onPress} label={action} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><T size={17} weight={700} color={look.pink}>{action}</T></Tap> : null}
    </View>
  );
}

export function Wrong({ text, style }: { text: string; style?: StyleProp<ViewStyle> }) {
  const look = useLook();
  return <View accessibilityRole="alert" style={[{ borderRadius: 14, padding: 14, backgroundColor: look.warnSoft }, style]}><T size={15} weight={600} color={look.warn}>{text}</T></View>;
}

/** A soft block while something loads. */
export function Ghost({ style }: { style: StyleProp<ViewStyle> }) {
  const look = useLook();
  const [glow] = useState(() => new Animated.Value(0.55));
  useEffect(() => {
    const move = Animated.loop(Animated.sequence([Animated.timing(glow, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }), Animated.timing(glow, { toValue: 0.55, duration: 700, useNativeDriver: Platform.OS !== 'web' })]));
    move.start();
    return () => move.stop();
  }, [glow]);
  return <Animated.View accessible={false} style={[{ backgroundColor: look.soft, borderRadius: 18, opacity: glow }, style]} />;
}

export function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
  const look = useLook();
  return (
    <View style={{ gap: 6 }}>
      <T size={15} weight={600} color={look.mut}>{label}</T>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={look.mut} maxFontSizeMultiplier={1.35} {...rest}
        style={[{ minHeight: 54, borderRadius: 16, paddingHorizontal: 16, backgroundColor: look.soft, color: look.ink, fontSize: 18, fontFamily: FACE[500] }, style]}
      />
    </View>
  );
}

// ---------- a sheet from below: every choice is made here ----------
/** Without `onClose` it stays until one of its buttons is pressed. */
export function Sheet({ open, title, onClose, children, foot }: { open: boolean; title: string; onClose?: () => void; children: ReactNode; foot?: ReactNode }) {
  const look = useLook();
  const { say } = useSay();
  const safe = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose ?? (() => undefined)} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(20,8,28,.5)' }]} onPress={onClose} accessible={Boolean(onClose)} accessibilityLabel={say('Close', 'बंद करें')} accessibilityRole="button" />
        <View style={{ maxHeight: height * 0.86, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: look.bg, paddingTop: 10 }} accessibilityViewIsModal>
          <View style={{ width: 44, height: 5, borderRadius: 3, backgroundColor: look.line, alignSelf: 'center' }} />
          <Row style={{ paddingLeft: SIDE, paddingRight: SIDE - 11, paddingTop: 6 }}>
            <T size={24} weight={700} style={{ flex: 1 }} accessibilityRole="header">{title}</T>
            {onClose ? <Round icon="close" label={say('Close', 'बंद करें')} onPress={onClose} /> : null}
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: foot ? 16 : 24 + safe.bottom }}>{children}</ScrollView>
          {foot ? <View style={{ paddingHorizontal: SIDE, paddingTop: 10, paddingBottom: Math.max(safe.bottom, 14) }}>{foot}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** One choice in a sheet. */
export function Choice({ title, note, on, onPress, side }: { title: string; note?: string; on?: boolean; onPress: () => void; side?: ReactNode }) {
  const look = useLook();
  return (
    <Tap onPress={onPress} label={note ? `${title}, ${note}` : title} selected={on} role="radio" style={{ flexDirection: 'row', alignItems: 'center', minHeight: 58, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: look.line, paddingVertical: 8 }}>
      {side}
      <View style={{ flex: 1 }}>
        <T size={18} weight={on ? 700 : 600} color={on ? look.pink : look.ink}>{title}</T>
        {note ? <T size={15} color={look.mut}>{note}</T> : null}
      </View>
      {on ? <Icon name="check" color={look.pink} width={2.4} /> : null}
    </Tap>
  );
}

// ---------- the seats of the line ----------
export function Seats({ ahead, size = 30, color, you }: { ahead: number; size?: number; color: string; you: string }) {
  const shown = Math.min(ahead, 6);
  const me = Math.round(size * 1.5);
  return (
    <Row style={{ gap: 8 }}>
      {ahead > shown ? <T size={16} weight={700} color={color}>{`+${ahead - shown}`}</T> : null}
      {Array.from({ length: shown }, (_, i) => <View key={i} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2.5, borderColor: color, backgroundColor: i === 0 ? 'rgba(255,255,255,.35)' : 'transparent' }} />)}
      <View style={{ minWidth: me, height: me, borderRadius: me / 2, paddingHorizontal: 8, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}><T size={15} weight={700} color={HOT} maxFontSizeMultiplier={1}>{you}</T></View>
    </Row>
  );
}
