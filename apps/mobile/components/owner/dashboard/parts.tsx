import type { ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ImageSourcePropType, type StyleProp, type ViewStyle, useWindowDimensions } from 'react-native';
import { readsHindi, type PeriodComparisonDto } from '@barbercue/shared';
import { hiDateLocale, hiText } from '../../../lib/hi-text';
import { useLanguage } from '../../../lib/language-context';
import { changeLabel, trendOf, type Say, type Split, type Tone } from '../../../lib/owner-dashboard';
import { font, fontSize, lineHeightFor, radius, space } from '../../../lib/theme';
import { ON_ACCENT, useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import { useRealInsets } from '../../TopBrandBar';
import { GradientView } from '../../ui/GradientView';

/** White line icons, coloured with tintColor. Plain images: no native library, so they ship over the air. */
const ICONS = {
  alert: require('../../../assets/owner/alert.png'),
  booking: require('../../../assets/owner/booking.png'),
  box: require('../../../assets/owner/box.png'),
  bulb: require('../../../assets/owner/bulb.png'),
  calendar: require('../../../assets/owner/calendar.png'),
  cancel: require('../../../assets/owner/cancel.png'),
  chair: require('../../../assets/owner/chair.png'),
  cart: require('../../../assets/owner/cart.png'),
  chart: require('../../../assets/owner/chart.png'),
  check: require('../../../assets/owner/check.png'),
  count: require('../../../assets/owner/count.png'),
  dots: require('../../../assets/owner/dots.png'),
  filter: require('../../../assets/owner/filter.png'),
  gear: require('../../../assets/owner/gear.png'),
  mic: require('../../../assets/owner/mic.png'),
  photo: require('../../../assets/owner/photo.png'),
  plus: require('../../../assets/owner/plus.png'),
  scan: require('../../../assets/owner/scan.png'),
  search: require('../../../assets/owner/search.png'),
  transfer: require('../../../assets/owner/transfer.png'),
  trash: require('../../../assets/owner/trash.png'),
  clock: require('../../../assets/owner/clock.png'),
  group: require('../../../assets/owner/group.png'),
  info: require('../../../assets/owner/info.png'),
  layers: require('../../../assets/owner/layers.png'),
  medal: require('../../../assets/owner/medal.png'),
  missed: require('../../../assets/owner/missed.png'),
  next: require('../../../assets/owner/next.png'),
  open: require('../../../assets/owner/open.png'),
  receipt: require('../../../assets/owner/receipt.png'),
  returning: require('../../../assets/owner/returning.png'),
  trophy: require('../../../assets/owner/trophy.png'),
  crown: require('../../../assets/owner/crown.png'),
  edit: require('../../../assets/owner/edit.png'),
  live: require('../../../assets/owner/live.png'),
  person: require('../../../assets/owner/people.png'),
  pin: require('../../../assets/owner/pin.png'),
  rupee: require('../../../assets/owner/rupee.png'),
  scissors: require('../../../assets/owner/scissors.png'),
  shop: require('../../../assets/owner/shop.png'),
  walkin: require('../../../assets/owner/walkin.png'),
} satisfies Record<string, ImageSourcePropType>;
/** Two-colour icons, shown as drawn. */
const BRAND_ICONS = { sparkle: require('../../../assets/owner/sparkle-brand.png'), chart: require('../../../assets/owner/chart-brand.png') } as const;
export function BrandIcon({ name, size }: { name: keyof typeof BRAND_ICONS; size: number }) {
  return <Image source={BRAND_ICONS[name]} accessible={false} fadeDuration={0} resizeMode="contain" style={{ width: size, height: size }} />;
}

export type OwnerIconName = keyof typeof ICONS;

export function OwnerIcon({ name, size = 20, color }: { name: OwnerIconName; size?: number; color?: string }) {
  const gold = useGold();
  return <Image source={ICONS[name]} accessible={false} fadeDuration={0} resizeMode="contain" tintColor={color ?? gold} style={{ width: size, height: size }} />;
}

/** The gold accent, dark enough to read on the light theme's white cards. */
export const goldFor = (tokens: Pick<ThemeTokens, 'resolved'>): string => (tokens.resolved === 'light' ? '#8a5f10' : '#fbd050');
export const useGold = (): string => goldFor(useThemeTokens());

/** The design's bright green on dark, the theme's darker one on white. */
export const goodFor = ({ fastQue, resolved }: Pick<ThemeTokens, 'fastQue' | 'resolved'>): string => (resolved === 'light' ? fastQue.success : '#5cec6a');
export const toneColor = (tokens: Pick<ThemeTokens, 'fastQue' | 'resolved'>, tone: Tone): string => { const { fastQue } = tokens; return tone === 'good' ? goodFor(tokens) : tone === 'warning' ? fastQue.warning : fastQue.error; };

/** English / Hindi / Hinglish wording plus the locale for the dates beside it. */
export function useSay(): { say: Say; locale: string } {
  const { language } = useLanguage();
  const hi = readsHindi(language);
  return { say: (en, hin) => (hi ? hiText(hin) : en), locale: hi ? hiDateLocale() : 'en-IN' };
}

export function DashCard({ children, style, onPress, label }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; label?: string }) {
  const styles = useThemedStyles(makeStyles);
  if (!onPress) return <View style={[styles.card, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && styles.pressed]}>
      {children}
    </Pressable>
  );
}

export function CardTitle({ icon, title, right, gold = false, more }: { icon?: OwnerIconName; title: string; right?: ReactNode; gold?: boolean; /** Opens the full list; its label is read out and `text` stands before the arrow. */ more?: { label: string; text?: string; onPress: () => void } }) {
  const styles = useThemedStyles(makeStyles);
  const tint = useGold();
  const { fastQue } = useThemeTokens();
  const body = (
    <>
      {icon ? <OwnerIcon name={icon} size={24} /> : null}
      <Text accessibilityRole={more ? undefined : 'header'} style={[styles.title, gold && { color: tint }]}>{title}</Text>
      {right}
      {more?.text ? <Text style={styles.linkNote}>{more.text}</Text> : null}
      {more ? <OwnerIcon name="next" size={18} color={fastQue.text} /> : null}
    </>
  );
  if (!more) return <View style={styles.titleRow}>{body}</View>;
  return <Pressable accessibilityRole="button" accessibilityLabel={more.label} hitSlop={8} onPress={more.onPress} style={({ pressed }) => [styles.titleRow, pressed && styles.pressed]}>{body}</Pressable>;
}

/** One number with its name. Pressable tiles open the page behind the number. */
export function StatTile({ label, value, icon, onPress, small = false, style }: { label: string; value: string; icon?: OwnerIconName; onPress?: () => void; small?: boolean; style?: StyleProp<ViewStyle> }) {
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();
  const tight = small && width < 380;
  const body = (
    <>
      {icon ? <OwnerIcon name={icon} size={20} /> : null}
      <View style={icon ? styles.flex : undefined}>
        <Text style={[styles.tileLabel, small && styles.tileLabelSmall, tight && styles.tileLabelTight]}>{label}</Text>
        <Text style={[styles.tileValue, small && styles.tileValueSmall]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      </View>
    </>
  );
  if (!onPress) return <View accessible accessibilityLabel={`${label}: ${value}`} style={[styles.tile, small && styles.tileSmall, tight && styles.tileTight, icon && styles.tileIcon, style]}>{body}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} style={({ pressed }) => [styles.tile, small && styles.tileSmall, tight && styles.tileTight, icon && styles.tileIcon, style, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

/** A row that opens something: icon, one or two lines, arrow. */
export function LinkRow({ icon, lead, title, note, value, onPress, last = false, iconColor }: { icon?: OwnerIconName; /** Bold words before the title. */ lead?: string; title: string; note?: string; value?: string; onPress: () => void; last?: boolean; iconColor?: string }) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue } = useThemeTokens();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[lead ? `${lead} ${title}` : title, value, note].filter(Boolean).join(', ')} onPress={onPress} style={({ pressed }) => [styles.linkRow, last && styles.linkRowLast, pressed && styles.pressed]}>
      {icon ? <OwnerIcon name={icon} size={24} color={iconColor} /> : null}
      <View style={styles.flex}>
        <Text style={styles.linkTitle}>{lead ? <Text style={styles.linkLead}>{`${lead} `}</Text> : null}{title}</Text>
        {note ? <Text style={styles.linkNote}>{note}</Text> : null}
      </View>
      {value ? <Text style={styles.linkValue}>{value}</Text> : null}
      <OwnerIcon name="next" size={18} color={fastQue.text} />
    </Pressable>
  );
}

export function TextLink({ title, onPress }: { title: string; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.textLink, pressed && styles.pressed]}>
      <Text style={styles.textLinkText}>{`${title}  ›`}</Text>
    </Pressable>
  );
}

/** Free places in green (amber when few). Taken ones are amber, or plain track with `showBusy` off. */
export function SplitBar({ split, tone, label, showBusy }: { split: Split; tone: Tone; label: string; showBusy: boolean }) {
  const tokens = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const share = (n: number) => `${(Math.max(0, n) / Math.max(1, split.total)) * 100}%` as const;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={styles.track}>
      {split.available > 0 ? <View style={[styles.fill, { width: share(split.available), backgroundColor: toneColor(tokens, tone) }]} /> : null}
      {showBusy && split.busy > 0 ? <View style={[styles.fill, { width: share(split.busy), backgroundColor: toneColor(tokens, tone === 'critical' ? 'critical' : 'warning'), opacity: tone === 'warning' ? 0.45 : 1 }]} /> : null}
    </View>
  );
}

/** Change against the period before. `goodWhen` decides the colour; the sign and arrow say it without colour. */
export function Change({ value, goodWhen = 'up' }: { value: PeriodComparisonDto; goodWhen?: 'up' | 'down' }) {
  const styles = useThemedStyles(makeStyles);
  const tokens = useThemeTokens();
  const { fastQue } = tokens;
  const { say } = useSay();
  const trend = trendOf(value.changePercent);
  if (trend === 'none') return <Text style={styles.linkNote}>{say('Nothing earlier to compare', 'तुलना के लिए पहले का डेटा नहीं')}</Text>;
  const tint = trend === 'same' ? fastQue.textMuted : trend === goodWhen ? goodFor(tokens) : fastQue.error;
  return <Text style={[styles.change, { color: tint }]}>{`${trend === 'up' ? '↑ ' : trend === 'down' ? '↓ ' : ''}${changeLabel(value.changePercent)}`}</Text>;
}

/** Two or more choices in one pill; the chosen one carries the brand gradient. */
export function Segments<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  const { fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  return (
    <View accessibilityRole="tablist" style={styles.segments}>
      {items.map((item) => {
        const on = item.id === value;
        const text = <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{item.label}</Text>;
        return (
          <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(item.id)} style={styles.segment}>
            {on ? <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={styles.segmentFill}>{text}</GradientView> : <View style={styles.segmentFill}>{text}</View>}
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chips<T extends string>({ items, value, onChange }: { items: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  const { fastQue } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.chips}>
      {items.map((item) => (
        <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === value }} onPress={() => onChange(item.id)} style={[styles.chip, item.id === value && styles.chipOn]}>
          {item.id === value ? <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={styles.chipFill} /> : null}
          <Text style={[styles.chipText, item.id === value && styles.chipTextOn]}>{item.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A full-screen page over the dashboard for details and short forms; the phone's Back closes it. */
export function DetailSheet({ visible, title, onClose, children, footer }: { visible: boolean; title: string; onClose: () => void; children: ReactNode; /** Stays in view under the scrolling part. */ footer?: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useRealInsets();
  const { say } = useSay();
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={styles.sheet} behavior="padding" enabled={Platform.OS !== 'web'}>
        <View style={[styles.sheetHead, { paddingTop: insets.top + space[2] }]}>
          <Text accessibilityRole="header" style={styles.sheetTitle} numberOfLines={2}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={say('Close', 'बंद करें')} onPress={onClose} hitSlop={8} style={styles.sheetClose}>
            <Text style={styles.sheetCloseText}>✕</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={[styles.sheetBody, { paddingBottom: insets.bottom + space[6] }]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? <View style={[styles.sheetFoot, { paddingBottom: insets.bottom + space[3] }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (tokens: ThemeTokens) => {
  const { fastQue } = tokens;
  const light = tokens.resolved === 'light';
  const line = light ? fastQue.border : 'rgba(255,255,255,0.20)';
  return StyleSheet.create({
    flex: { flex: 1, minWidth: 0 },
    pressed: { opacity: 0.75 },
    card: { backgroundColor: light ? fastQue.card : '#100e12', borderWidth: 1, borderColor: line, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    title: { flex: 1, fontFamily: font.bodyBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: fastQue.text },
    tile: { flex: 1, minWidth: 0, minHeight: 58, justifyContent: 'center', paddingVertical: 6, paddingLeft: 14, paddingRight: 6, borderRadius: 12, borderWidth: 1, borderColor: line, backgroundColor: light ? fastQue.backgroundRaised : '#09080b' },
    tileSmall: { paddingLeft: 9, paddingRight: 4 },
    tileTight: { paddingLeft: 7, paddingRight: 2 },
    tileLabelTight: { fontSize: 10.5, lineHeight: 16 },
    tileIcon: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 7 },
    tileValue: { fontFamily: font.bodyBold, fontSize: 22, lineHeight: 29, color: fastQue.text },
    tileValueSmall: { fontSize: 19, lineHeight: 26 },
    tileLabel: { fontFamily: font.bodyMedium, fontSize: 13, lineHeight: 19, color: fastQue.text },
    tileLabelSmall: { fontSize: 11.5, lineHeight: 17 },
    linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: line },
    linkRowLast: { borderBottomWidth: 0 },
    linkLead: { fontFamily: font.bodyBold },
    linkTitle: { fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
    linkNote: { fontFamily: font.bodyRegular, fontSize: 12, lineHeight: 18, color: fastQue.textMuted },
    linkValue: { fontFamily: font.bodyBold, fontSize: fontSize.sm, color: fastQue.text },
    change: { fontFamily: font.bodyBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm) },
    textLink: { alignSelf: 'center', minHeight: 40, justifyContent: 'center', paddingHorizontal: space[3], marginTop: 4 },
    textLinkText: { fontFamily: font.bodyBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.pink, textAlign: 'center' },
    track: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: light ? fastQue.border : '#474347' },
    fill: { height: '100%' },
    segments: { flexDirection: 'row', padding: 1, borderRadius: radius.pill, borderWidth: 1, borderColor: line, backgroundColor: light ? fastQue.card : '#0b0a0d' },
    segment: { flex: 1, borderRadius: radius.pill, overflow: 'hidden' },
    segmentFill: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
    segmentText: { fontFamily: font.bodySemiBold, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: fastQue.text },
    segmentTextOn: { fontFamily: font.bodyBold, color: ON_ACCENT },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { flexGrow: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.pill, borderWidth: 1, borderColor: line, overflow: 'hidden' },
    chipOn: { borderColor: 'transparent' },
    chipFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    chipText: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: fastQue.text },
    chipTextOn: { fontFamily: font.bodyBold, color: ON_ACCENT },
    sheet: { flex: 1, backgroundColor: fastQue.background },
    sheetHead: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4], paddingBottom: space[2], borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: fastQue.border, backgroundColor: fastQue.backgroundRaised },
    sheetTitle: { flex: 1, fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: fastQue.text },
    sheetClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: fastQue.border },
    sheetCloseText: { fontSize: 16, color: fastQue.text },
    sheetFoot: { paddingHorizontal: space[4], paddingTop: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: fastQue.border, backgroundColor: fastQue.backgroundRaised },
    sheetBody: { padding: space[4], gap: space[3] },
  });
};
