import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type KeyboardTypeOptions, type StyleProp, type ViewStyle } from 'react-native';
import { readsHindi, type InventoryBranchDto, type InventoryRole, type StockLevel } from '@barbercue/shared';
import { useLanguage } from '../../../lib/language-context';
import { dayText, levelTone, problemText, readDay, timeText, type Loaded } from '../../../lib/inventory-suite';
import { font, fontSize, lineHeightFor, radius, space } from '../../../lib/theme';
import { ON_ACCENT, useThemedStyles, useThemeTokens, type ThemeTokens } from '../../../lib/theme-mode';
import type { InventoryPageParams } from '../../../navigation/inventory-pages';
import { GradientView } from '../../ui/GradientView';
import { SafeImage } from '../../ui/SafeImage';
import { DetailSheet, OwnerIcon, toneColor, useGold, useSay, type OwnerIconName } from '../dashboard/parts';

/** Who is looking, at which branch, and how to move between the inventory pages. */
export interface Inv {
  branches: InventoryBranchDto[];
  /** Null = all branches together (only the overview, products and activity can show that). */
  salonId: string | null;
  setSalonId: (id: string | null) => void;
  role: InventoryRole;
  currency: string | null;
  go: (params: InventoryPageParams) => void;
  /** Opens a page in place of this one, so Back skips a finished form. */
  swap: (params: InventoryPageParams) => void;
  back: () => void;
}
const InvContext = createContext<Inv | null>(null);
export const InvProvider = InvContext.Provider;
export function useInv(): Inv {
  const inv = useContext(InvContext);
  if (!inv) throw new Error('useInv must be used inside an inventory page');
  return inv;
}
export function useInvText() {
  const { say, locale } = useSay();
  const { language } = useLanguage();
  return { say, locale, hi: readsHindi(language) };
}

// ---------- Page ----------

export function InvPage({ title, backLabel, onBack, hideBack = false, right, children, refresh, footer }: { title: string; backLabel: string; onBack: () => void; hideBack?: boolean; right?: ReactNode; children: ReactNode; refresh?: { on: boolean; run: () => void }; footer?: ReactNode }) {
  const s = useInvStyles();
  const { fastQue } = useThemeTokens();
  return (
    <View style={s.page}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.pageBody} refreshControl={refresh ? <RefreshControl refreshing={refresh.on} onRefresh={refresh.run} tintColor={fastQue.pink} colors={[fastQue.pink]} /> : undefined}>
        <View style={s.head}>
          {hideBack ? <View /> : <Pressable accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack} hitSlop={6} style={({ pressed }) => [s.backPill, pressed && s.pressed]}>
            <Text style={s.backText} numberOfLines={1}>{`‹  ${backLabel}`}</Text>
          </Pressable>}
          {right ?? null}
        </View>
        <Text accessibilityRole="header" style={s.h1}>{title}</Text>
        {children}
      </ScrollView>
      {footer ? <View style={s.pageFoot}>{footer}</View> : null}
    </View>
  );
}

export function IconButton({ icon, label, onPress, badge, testID }: { icon: OwnerIconName; label: string; onPress: () => void; badge?: number; testID?: string }) {
  const s = useInvStyles();
  const { fastQue } = useThemeTokens();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge}` : label} onPress={onPress} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}>
      <OwnerIcon name={icon} size={20} color={fastQue.text} />
      {badge ? <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View> : null}
    </Pressable>
  );
}

// ---------- Buttons ----------

export function Btn({ title, onPress, icon, kind = 'outline', small = false, loading = false, disabled = false, style, testID, label }: { title: string; onPress: () => void; icon?: OwnerIconName; kind?: 'primary' | 'outline' | 'danger'; small?: boolean; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>; testID?: string; label?: string }) {
  const s = useInvStyles();
  const { fastQue } = useThemeTokens();
  const off = disabled || loading;
  const tint = kind === 'primary' ? ON_ACCENT : kind === 'danger' ? fastQue.error : fastQue.text;
  const body = loading ? <ActivityIndicator color={tint} /> : (
    <>
      {icon ? <OwnerIcon name={icon} size={small ? 15 : 19} color={tint} /> : null}
      <Text style={[small ? s.btnTextSmall : s.btnText, { color: tint }]}>{title}</Text>
    </>
  );
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityState={{ disabled: off, busy: loading }} disabled={off} onPress={onPress} hitSlop={small ? 6 : 0} style={({ pressed }) => [small ? s.btnSmall : s.btn, kind !== 'primary' && s.btnLine, off && s.off, pressed && s.pressed, style]}>
      {kind === 'primary' ? <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={s.fill} /> : null}
      {body}
    </Pressable>
  );
}

/** Choices in one group; long lists wrap. */
export function Choices<T extends string>({ label, items, value, onChange }: { label?: string; items: readonly { id: T; label: string }[]; value: T | null; onChange: (id: T) => void }) {
  const s = useInvStyles();
  return (
    <View>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <View style={s.wrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {items.map((i) => (
          <Pressable key={i.id || 'none'} accessibilityRole="radio" accessibilityState={{ selected: i.id === value, checked: i.id === value }} onPress={() => onChange(i.id)} style={[s.choice, i.id === value && s.choiceOn]}>
            <Text style={[s.choiceText, i.id === value && s.choiceTextOn]}>{i.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Filters on one line that slides sideways, so nothing wraps into a tall block. */
export function FilterChips<T extends string>({ items, value, onChange }: { items: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  const s = useInvStyles();
  const { fastQue } = useThemeTokens();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipLine} keyboardShouldPersistTaps="handled">
      {items.map((i) => (
        <Pressable key={i.id} accessibilityRole="button" accessibilityState={{ selected: i.id === value }} onPress={() => onChange(i.id)} style={[s.chip, i.id === value && s.chipOn]}>
          {i.id === value ? <GradientView colors={[fastQue.gradientStart, fastQue.gradientMid, fastQue.gradientEnd]} stops={[0, 0.55, 1]} style={s.fill} /> : null}
          <Text style={[s.chipText, i.id === value && s.chipTextOn]}>{i.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

// ---------- Fields ----------

export function Field({ label, value, onChange, keyboard, placeholder, hint, error, max, multiline, testID, suffix, required }: { label: string; value: string; onChange: (v: string) => void; keyboard?: KeyboardTypeOptions; placeholder?: string; hint?: string; error?: string | null; max?: number; multiline?: boolean; testID?: string; suffix?: string; required?: boolean }) {
  const s = useInvStyles();
  const { fastQue } = useThemeTokens();
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}{required ? <Text style={s.need}> *</Text> : null}</Text>
      <View style={[s.inputBox, !!error && s.inputBad]}>
        <TextInput testID={testID} accessibilityLabel={label} accessibilityHint={error ?? hint} value={value} onChangeText={onChange} keyboardType={keyboard} placeholder={placeholder} placeholderTextColor={fastQue.textMuted} maxLength={max} multiline={multiline} style={[s.input, multiline && s.inputTall]} />
        {suffix ? <Text style={s.suffix}>{suffix}</Text> : null}
      </View>
      {error ? <Text accessibilityLiveRegion="polite" style={s.bad}>{error}</Text> : hint ? <Text style={s.small}>{hint}</Text> : null}
    </View>
  );
}
export const NumberField = (p: Omit<Parameters<typeof Field>[0], 'keyboard'>) => <Field {...p} keyboard="decimal-pad" />;

/** A date typed the way people write it; what was understood is shown underneath. */
export function DateField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const { say, locale } = useInvText();
  const day = readDay(value);
  return <Field label={label} value={value} onChange={onChange} placeholder="DD/MM/YYYY" max={20} keyboard="numbers-and-punctuation" error={day === undefined ? say('Write the date like 31/12/2026', 'तारीख़ ऐसे लिखें: 31/12/2026') : null} hint={day ? dayText(day, locale) : hint} />;
}

/** Opens a searchable list. `create` adds what was typed when it is not in the list. */
export function SelectField({ label, value, options, onChange, create, none, required }: { label: string; value: string | null; options: { id: string; label: string; note?: string }[]; onChange: (id: string | null) => void; create?: (text: string) => void; none?: string; required?: boolean }) {
  const s = useInvStyles();
  const { say } = useInvText();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const chosen = options.find((o) => o.id === value);
  const found = useMemo(() => { const t = q.trim().toLowerCase(); return (t ? options.filter((o) => `${o.label} ${o.note ?? ''}`.toLowerCase().includes(t)) : options).slice(0, 100); }, [q, options]);
  const close = () => { setOpen(false); setQ(''); };
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}{required ? <Text style={s.need}> *</Text> : null}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${chosen?.label ?? value ?? none ?? say('Choose', 'चुनें')}`} onPress={() => setOpen(true)} style={[s.inputBox, s.select]}>
        <Text style={[s.selectText, !chosen && !value && s.dim]} numberOfLines={1}>{chosen?.label ?? value ?? none ?? say('Choose', 'चुनें')}</Text>
        <OwnerIcon name="next" size={16} />
      </Pressable>
      <DetailSheet visible={open} title={label} onClose={close}>
        <Field label={say('Search', 'खोजें')} value={q} onChange={setQ} max={120} />
        {create && q.trim() && !options.some((o) => o.label.toLowerCase() === q.trim().toLowerCase()) ? <Btn kind="primary" icon="plus" title={`${say('Add', 'जोड़ें')} “${q.trim()}”`} onPress={() => { create(q.trim()); close(); }} /> : null}
        {none ? <OptionRow label={none} on={!value} onPress={() => { onChange(null); close(); }} /> : null}
        {found.map((o) => <OptionRow key={o.id} label={o.label} note={o.note} on={o.id === value} onPress={() => { onChange(o.id); close(); }} />)}
        {found.length === 0 ? <Text style={s.muted}>{say('Nothing found', 'कुछ नहीं मिला')}</Text> : null}
      </DetailSheet>
    </View>
  );
}
function OptionRow({ label, note, on, onPress }: { label: string; note?: string; on: boolean; onPress: () => void }) {
  const s = useInvStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={({ pressed }) => [s.option, pressed && s.pressed]}>
      <View style={s.flex}><Text style={s.body}>{label}</Text>{note ? <Text style={s.small}>{note}</Text> : null}</View>
      {on ? <OwnerIcon name="check" size={18} /> : null}
    </Pressable>
  );
}

/** An expandable part of a form. Filled fields inside are named when it is closed. */
export function Fold({ title, note, open: first = false, children }: { title: string; note?: string; open?: boolean; children: ReactNode }) {
  const s = useInvStyles();
  const [open, setOpen] = useState(first);
  return (
    <View style={s.fold}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={({ pressed }) => [s.foldHead, pressed && s.pressed]}>
        <View style={s.flex}><Text style={s.bodyBold}>{title}</Text>{note && !open ? <Text style={s.small} numberOfLines={1}>{note}</Text> : null}</View>
        <Text style={s.foldMark}>{open ? '−' : '+'}</Text>
      </Pressable>
      {open ? <View style={s.foldBody}>{children}</View> : null}
    </View>
  );
}

// ---------- States ----------

export function Notice({ text, tone = 'info', action }: { text: string; tone?: 'info' | 'good' | 'warning' | 'critical'; action?: { title: string; onPress: () => void } }) {
  const s = useInvStyles();
  const tokens = useThemeTokens();
  const gold = useGold();
  const tint = tone === 'info' ? gold : toneColor(tokens, tone);
  return (
    <View accessibilityRole={tone === 'critical' ? 'alert' : undefined} accessibilityLiveRegion="polite" style={[s.notice, { borderLeftColor: tint }]}>
      <Text style={[s.body, s.flex]}>{text}</Text>
      {action ? <Btn small title={action.title} onPress={action.onPress} /> : null}
    </View>
  );
}

/** Loading, failed and stale states in one place; `children` is drawn once there is something to show. */
export function Loadable<T>({ of, children, empty }: { of: Loaded<T>; children: (data: T) => ReactNode; empty?: { when: (data: T) => boolean; text: string } }) {
  const s = useInvStyles();
  const { say, locale } = useInvText();
  if (!of.data) {
    if (of.error) return <View style={s.gap}><Notice tone="critical" text={problemText(of.error, say)} /><Btn title={say('Try again', 'फिर कोशिश करें')} onPress={() => void of.reload()} /></View>;
    return <Loading />;
  }
  return (
    <>
      {of.error ? <Notice tone="warning" text={`${say('Could not refresh. Figures from', 'नया नहीं हो सका। ये आँकड़े इस समय के हैं:')} ${timeText(of.at ?? Date.now(), locale)}`} action={{ title: say('Retry', 'दोबारा'), onPress: () => void of.reload() }} /> : null}
      {empty?.when(of.data) ? <Empty text={empty.text} /> : children(of.data)}
    </>
  );
}
export function Loading() {
  const s = useInvStyles();
  const { say } = useInvText();
  const { fastQue } = useThemeTokens();
  return <View style={s.loading} accessible accessibilityRole="progressbar" accessibilityLabel={say('Loading', 'लोड हो रहा है')}><ActivityIndicator size="large" color={fastQue.pink} /></View>;
}
export function Empty({ text, action }: { text: string; action?: { title: string; onPress: () => void } }) {
  const s = useInvStyles();
  return <View style={s.empty}><OwnerIcon name="box" size={34} /><Text style={[s.muted, s.center]}>{text}</Text>{action ? <Btn title={action.title} onPress={action.onPress} kind="primary" /> : null}</View>;
}

// ---------- Stock pieces ----------

export function Thumb({ url, name, size = 46 }: { url: string | null; name: string; size?: number }) {
  const s = useInvStyles();
  if (url) return <SafeImage url={url} alt={name} style={{ width: size, height: size, borderRadius: 10 }} />;
  return <View style={[s.thumb, { width: size, height: size }]}><OwnerIcon name="box" size={size * 0.5} /></View>;
}

/** Green, amber or red, always with the word: colour alone never carries the meaning. */
export function LevelTag({ level }: { level: StockLevel }) {
  const s = useInvStyles();
  const tokens = useThemeTokens();
  const { say } = useInvText();
  const tint = toneColor(tokens, levelTone(level));
  return <View style={[s.tag, { borderColor: tint }]}><View style={[s.dot, { backgroundColor: tint }]} /><Text style={[s.tagText, { color: tint }]}>{level === 'OUT' ? say('Out', 'ख़त्म') : level === 'LOW' ? say('Low', 'कम') : say('In stock', 'स्टॉक है')}</Text></View>;
}
export function Tag({ text, tone }: { text: string; tone: 'good' | 'warning' | 'critical' }) {
  const s = useInvStyles();
  const tint = toneColor(useThemeTokens(), tone);
  return <View style={[s.tag, { borderColor: tint }]}><Text style={[s.tagText, { color: tint }]}>{text}</Text></View>;
}

/** Name on the left, figure on the right. */
export function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const s = useInvStyles();
  return <View accessible accessibilityLabel={`${label}: ${value}`} style={s.line}><Text style={[s.muted, s.flex]}>{label}</Text><Text style={strong ? s.bodyBold : s.body}>{value}</Text></View>;
}

/** Pages that work on one shop ask which one when "all branches" was chosen. */
export function BranchPicker({ all = false }: { all?: boolean }) {
  const inv = useInv();
  const { say } = useInvText();
  if (inv.branches.length < 2) return null;
  return <FilterChips value={inv.salonId ?? ''} onChange={(id) => inv.setSalonId(id || null)} items={[...(all ? [{ id: '', label: say('All branches', 'सभी शाखाएँ') }] : []), ...inv.branches.map((b) => ({ id: b.id, label: b.name }))]} />;
}

/** True on narrow phones, where two columns of labels would wrap badly. */
export const useNarrow = (): boolean => useWindowDimensions().width < 350;

export const useInvStyles = () => useThemedStyles(makeStyles);
const makeStyles = (tokens: ThemeTokens) => {
  const { fastQue } = tokens;
  const light = tokens.resolved === 'light';
  const line = light ? fastQue.border : 'rgba(255,255,255,0.20)';
  const soft = light ? fastQue.border : 'rgba(255,255,255,0.12)';
  const card = light ? fastQue.card : '#100e12';
  const text = (size: number, family: string = font.bodyRegular, tint: string = fastQue.text) => ({ fontFamily: family, fontSize: size, lineHeight: lineHeightFor(size), color: tint });
  return StyleSheet.create({
    flex: { flex: 1, minWidth: 0 },
    page: { flex: 1, backgroundColor: light ? fastQue.background : '#000000' },
    pageBody: { padding: space[3], paddingBottom: 96, gap: space[3] },
    pageFoot: { paddingHorizontal: space[4], paddingVertical: space[3], borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line, backgroundColor: card },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
    backPill: { minHeight: 44, maxWidth: '75%', justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: line },
    backText: text(fontSize.xs, font.bodySemiBold),
    h1: { ...text(26, font.displaySemiBold), marginTop: -4 },
    h2: text(fontSize.base, font.bodyBold),
    body: text(fontSize.sm, font.bodyMedium),
    bodyBold: text(fontSize.sm, font.bodyBold),
    big: text(28, font.bodyBold),
    muted: text(fontSize.xs, font.bodyRegular, fastQue.textSecondary),
    small: text(12, font.bodyRegular, fastQue.textSecondary),
    center: { textAlign: 'center' },
    right: { textAlign: 'right' },
    dim: { color: fastQue.textMuted },
    bad: text(12, font.bodyMedium, fastQue.error),
    need: { color: fastQue.error },
    pressed: { opacity: 0.72 },
    off: { opacity: 0.5 },
    gap: { gap: space[3] },
    gapSmall: { gap: space[2] },
    card: { backgroundColor: card, borderWidth: 1, borderColor: line, borderRadius: 16, padding: space[3], gap: space[2] },
    row: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
    between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
    half: { flexBasis: '47%', flexGrow: 1, minWidth: 0 },
    item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: soft },
    line: { flexDirection: 'row', alignItems: 'baseline', gap: space[3], paddingVertical: 4 },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: line, backgroundColor: card },
    badge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: fastQue.pink },
    badgeText: { fontFamily: font.bodyBold, fontSize: 11, lineHeight: 15, color: ON_ACCENT },
    fill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    btn: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, overflow: 'hidden' },
    btnSmall: { minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
    btnLine: { borderWidth: 1, borderColor: line, backgroundColor: card },
    btnText: { ...text(fontSize.sm, font.bodyBold), textAlign: 'center', flexShrink: 1 },
    btnTextSmall: { ...text(12, font.bodyBold), textAlign: 'center' },
    choice: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: line },
    choiceOn: { borderColor: fastQue.pink, backgroundColor: light ? 'rgba(242,10,131,0.08)' : 'rgba(242,10,131,0.18)' },
    choiceText: text(fontSize.xs, font.bodyMedium),
    choiceTextOn: { fontFamily: font.bodyBold },
    chipLine: { gap: 6, paddingRight: space[3] },
    chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: line, overflow: 'hidden' },
    chipOn: { borderColor: 'transparent' },
    chipText: text(fontSize.xs, font.bodyMedium),
    chipTextOn: { fontFamily: font.bodyBold, color: ON_ACCENT },
    field: { gap: 4 },
    label: { ...text(fontSize.xs, font.bodySemiBold), marginBottom: 2 },
    inputBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: line, borderRadius: 12, backgroundColor: light ? fastQue.input : '#0b0a0d' },
    inputBad: { borderColor: fastQue.error },
    input: { flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 12, paddingVertical: 8, fontFamily: font.bodyMedium, fontSize: fontSize.base, color: fastQue.text },
    inputTall: { minHeight: 84, textAlignVertical: 'top' },
    suffix: { ...text(fontSize.xs, font.bodyMedium, fastQue.textSecondary), paddingRight: 12 },
    select: { paddingHorizontal: 12, gap: 8 },
    selectText: { ...text(fontSize.sm, font.bodyMedium), flex: 1 },
    option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: soft },
    fold: { borderWidth: 1, borderColor: line, borderRadius: 14, backgroundColor: card, overflow: 'hidden' },
    foldHead: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: space[2], paddingHorizontal: 14, paddingVertical: 8 },
    foldMark: { fontFamily: font.bodyMedium, fontSize: 22, lineHeight: 28, color: goldText(light) },
    foldBody: { paddingHorizontal: 14, paddingBottom: 14, gap: space[3] },
    notice: { flexDirection: 'row', alignItems: 'center', gap: space[2], padding: space[3], borderRadius: 12, borderLeftWidth: 4, backgroundColor: light ? fastQue.backgroundRaised : '#1b171c' },
    loading: { paddingVertical: 60, alignItems: 'center' },
    empty: { alignItems: 'center', gap: space[3], paddingVertical: 32, paddingHorizontal: space[4] },
    thumb: { alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: light ? fastQue.backgroundRaised : '#1d191f' },
    tag: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 8, paddingVertical: 1, borderRadius: radius.pill, borderWidth: 1 },
    tagText: { fontFamily: font.bodySemiBold, fontSize: 11, lineHeight: 17 },
    dot: { width: 6, height: 6, borderRadius: 3 },
  });
};
const goldText = (light: boolean) => (light ? '#8a5f10' : '#fbd050');
