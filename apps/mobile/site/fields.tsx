import { Children, Fragment, isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { interact } from './ask';
import type { Up } from './context';
import { pseudoOf, type Node } from './css';
import { Facade, makeEvent } from './dom';
import { sendForm, tapOn } from './tap';
import { sideRoom, textStyle } from './layout';
import { selectWidth } from './measure';
import { pickFiles } from './pick';
import { showTime, TimePicker } from './time-picker';

type Style = Record<string, unknown>;
type Props = Record<string, unknown> & { children?: ReactNode };
interface FieldProps { t?: string; node: Node; style: Style; p: Props; up: Up }

const call = (fn: unknown, event: unknown) => { if (typeof fn === 'function') interact(() => { (fn as (e: unknown) => void)(event); }); };

export function Field(props: FieldProps) {
  const type = props.t === 'textarea' ? 'textarea' : String(props.p.type ?? 'text');
  if (type === 'checkbox' || type === 'radio') return <Tick {...props} type={type} />;
  if (type === 'file') return <FileField {...props} />;
  if (type === 'range') return <Slider {...props} />;
  if (/^(date|time|month|datetime-local|week)$/.test(type)) return <TimeField {...props} type={type} />;
  if (/^(submit|button|reset|image)$/.test(type)) return <InputButton {...props} type={type} />;
  return <Words {...props} type={type} />;
}

/** Registers a field with its form, its label and the page's own `ref`. */
function useField({ t, node, p, up }: FieldProps): Facade {
  const [facade] = useState(() => new Facade('input'));
  facade.tagName = (t ?? 'input').toUpperCase();
  facade.props = p;
  facade.node = node;
  facade.page = up.page;
  facade.parent = up.el;
  useLayoutEffect(() => {
    up.el?.children.add(facade);
    const id = facade.id;
    if (id) up.page.ids.set(id, facade);
    return () => { up.el?.children.delete(facade); if (id && up.page.ids.get(id) === facade) up.page.ids.delete(id); };
  }, [facade, up.el, up.page, p.id]);
  const ref = p.ref as ((el: unknown) => void) | { current: unknown } | undefined;
  useLayoutEffect(() => {
    if (!ref) return undefined;
    if (typeof ref === 'function') { ref(facade); return () => { ref(null); }; }
    ref.current = facade;
    return () => { ref.current = null; };
  }, [ref, facade]);
  return facade;
}

/** What the browser says next to a field that keeps a form from being sent. */
function Complaint({ text }: { text: string }) {
  return text ? <View style={styles.complaint} pointerEvents="none"><Text style={styles.complaintText}>{text}</Text></View> : null;
}
function useComplaint(facade: Facade): string {
  const [text, setText] = useState('');
  facade.control.complain = setText;
  useEffect(() => { if (!text) return undefined; const timer = setTimeout(() => setText(''), 4000); return () => clearTimeout(timer); }, [text]);
  return text;
}

const KEYBOARD: Record<string, TextInputProps['keyboardType']> = { email: 'email-address', tel: 'phone-pad', number: 'decimal-pad', url: 'url', numeric: 'number-pad', decimal: 'decimal-pad' };

function Words(props: FieldProps & { type: string }) {
  const { node, style, p, up, type } = props;
  const facade = useField(props);
  const input = useRef<TextInput>(null);
  const controlled = p.value !== undefined;
  const [own, setOwn] = useState(String(p.defaultValue ?? ''));
  const text = controlled ? String(p.value ?? '') : own;
  facade.current = text;
  facade.control.focus = () => input.current?.focus();
  facade.control.blur = () => input.current?.blur();
  facade.control.set = (v) => { if (!controlled) setOwn(v); };
  const complaint = useComplaint(facade);
  const multiline = type === 'textarea';
  const { lineHeight, textAlign, ...font } = textStyle(node.text);
  const hint = typeof p.placeholder === 'string' ? (up.page.translate?.(p.placeholder) ?? p.placeholder) : undefined;
  const hintColor = pseudoOf(node, 'placeholder')!.text.color;
  const box: Style = { ...style };
  if (multiline && box.height === undefined) {
    const line = lineHeight ?? node.text.size * 1.2;
    const extra = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, k) => sum + (Number(box[k]) || 0), 0);
    box.minHeight = Math.max(Number(box.minHeight) || 0, line * Number(p.rows ?? 2) + extra);
  }
  if (box.width === undefined && !box.flexGrow && up.flow.mode !== 'cell' && box.alignSelf === undefined && up.flow.mode !== 'column') box.width = multiline ? 182 : 170;
  for (const side of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) box[side] ??= 0;
  const field = (
    <TextInput
      ref={(v) => { input.current = v; facade.view = v as never; }}
      style={[font, { textAlign, minWidth: 0 }, multiline ? { lineHeight, textAlignVertical: 'top' } : null, box] as never}
      value={text}
      onChangeText={(v) => {
        let next = v;
        if (type === 'number') next = v.replace(/[^\d.\-]/g, '');
        if (p.maxLength) next = next.slice(0, Number(p.maxLength));
        facade.current = next;
        if (!controlled) setOwn(next);
        const event = makeEvent('change', facade);
        call(p.onInput, event);
        call(p.onChange, event);
      }}
      placeholder={hint}
      placeholderTextColor={hintColor === node.text.color ? '#757575' : hintColor}
      editable={!p.disabled && !p.readOnly}
      multiline={multiline}
      secureTextEntry={type === 'password'}
      keyboardType={KEYBOARD[String(p.inputMode ?? type)] ?? 'default'}
      autoCapitalize={/email|password|url|search/.test(type) || p.autoCapitalize === 'none' || p.autoCapitalize === 'off' ? 'none' : p.autoCapitalize === 'characters' ? 'characters' : p.autoCapitalize === 'words' ? 'words' : 'sentences'}
      autoCorrect={!/email|password|url/.test(type)}
      autoComplete={(p.autoComplete === 'one-time-code' ? 'sms-otp' : /^(email|tel|name|username|postal-code|street-address)$/.test(String(p.autoComplete)) ? p.autoComplete : p.autoComplete === 'off' ? 'off' : undefined) as TextInputProps['autoComplete']}
      autoFocus={Boolean(p.autoFocus)}
      returnKeyType={type === 'search' ? 'search' : up.el?.closest('form') ? 'go' : 'done'}
      submitBehavior={multiline ? 'newline' : 'blurAndSubmit'}
      underlineColorAndroid="transparent"
      accessibilityLabel={(p['aria-label'] as string | undefined) ?? undefined}
      nativeID={p.id as string | undefined}
      onFocus={() => call(p.onFocus, makeEvent('focus', facade))}
      onBlur={() => call(p.onBlur, makeEvent('blur', facade))}
      onKeyPress={(e) => { const { key } = e.nativeEvent; if (key !== 'Enter') call(p.onKeyDown, makeEvent('keydown', facade, { key })); }}
      onSubmitEditing={() => {
        if (multiline) return;
        const event = makeEvent('keydown', facade, { key: 'Enter' });
        call(p.onKeyDown, event);
        const { form } = facade;
        if (!event.defaultPrevented && form) sendForm(form, null);
      }}
    />
  );
  return complaint ? <View style={{ alignSelf: 'stretch' }}>{field}<Complaint text={complaint} /></View> : field;
}

function InputButton(props: FieldProps & { type: string }) {
  const { node, style, p, up } = props;
  const facade = useField(props);
  facade.tagName = 'BUTTON';
  facade.control.click = () => tapOn({ el: facade, onClick: p.onClick as never, up: up.press });
  return <Pressable disabled={Boolean(p.disabled)} onPress={facade.control.click} style={[{ alignItems: 'center', justifyContent: 'center' }, style] as never}><Text style={textStyle(node.text)}>{String(p.value ?? 'Submit')}</Text></Pressable>;
}

function Tick(props: FieldProps & { type: 'checkbox' | 'radio' }) {
  const { node, style, p, up, type } = props;
  const facade = useField(props);
  const controlled = p.checked !== undefined;
  const [own, setOwn] = useState(Boolean(p.defaultChecked));
  const on = controlled ? Boolean(p.checked) : own;
  facade.checkedNow = on;
  facade.control.set = (v) => { if (!controlled) setOwn(v === 'on'); };
  const complaint = useComplaint(facade);
  const change = () => {
    if (p.disabled) return;
    if (type === 'radio' && on) return;
    const next = type === 'radio' ? true : !on;
    const event = makeEvent('change', facade);
    interact(() => {
      facade.checkedNow = next;
      (p.onClick as ((e: unknown) => void) | undefined)?.(event);
      (p.onChange as ((e: unknown) => void) | undefined)?.(event);
      if (!controlled) {
        setOwn(next);
        if (type === 'radio') for (const other of facade.form?.fields ?? []) if (other !== facade && other.type === 'radio' && other.name === facade.name) other.control.set?.('');
      }
    });
    // The page may keep the old value: then the box shows it again.
    if (controlled) facade.checkedNow = on;
  };
  facade.control.click = change;
  facade.control.focus = () => {};
  const accent = node.css['accent-color'] && node.css['accent-color'] !== 'auto' ? node.css['accent-color'] : '#0075ff';
  const bare = node.css.appearance === 'none' || node.css['-webkit-appearance'] === 'none';
  const w = typeof style.width === 'number' ? style.width : 13;
  const h = typeof style.height === 'number' ? style.height : w === 13 ? 13 : w;
  const size = Math.min(w, h);
  const { borderTopWidth: _a, borderRightWidth: _b, borderBottomWidth: _c, borderLeftWidth: _d, backgroundColor: _e, ...rest } = style as Record<string, unknown>;
  const face = bare ? null : (
    <View style={{ width: size, height: size, borderRadius: type === 'radio' ? size / 2 : 2.5, borderWidth: on && type === 'checkbox' ? 0 : 1, borderColor: on ? accent : '#767676', backgroundColor: on && type === 'checkbox' ? accent : '#ffffff', alignItems: 'center', justifyContent: 'center', opacity: p.disabled ? 0.5 : 1 }}>
      {on && type === 'checkbox' ? <View style={{ width: size * 0.32, height: size * 0.6, borderRightWidth: Math.max(1.6, size * 0.13), borderBottomWidth: Math.max(1.6, size * 0.13), borderColor: '#ffffff', transform: [{ translateY: -size * 0.06 }, { rotate: '45deg' }] }} /> : null}
      {on && type === 'radio' ? <View style={{ width: size * 0.56, height: size * 0.56, borderRadius: size, backgroundColor: accent }} /> : null}
      {!on && facade.indeterminate ? <View style={{ width: size * 0.6, height: 2, backgroundColor: accent }} /> : null}
    </View>
  );
  return (
    <View>
      <Pressable
        ref={(v) => { facade.view = v as never; }} onPress={change} disabled={Boolean(p.disabled)} hitSlop={8}
        accessibilityRole={type} accessibilityState={{ checked: on, disabled: Boolean(p.disabled) }} accessibilityLabel={p['aria-label'] as string | undefined}
        style={(bare ? style : { flexShrink: 0, alignItems: 'center', justifyContent: 'center', ...rest, width: w, height: h }) as never}
      >{face}</Pressable>
      <Complaint text={complaint} />
    </View>
  );
}

function FileField(props: FieldProps) {
  const { node, style, p, up } = props;
  const facade = useField(props);
  const [names, setNames] = useState('');
  facade.control.set = () => setNames('');
  facade.control.focus = () => {};
  const complaint = useComplaint(facade);
  facade.control.click = () => {
    if (p.disabled) return;
    void pickFiles({ accept: String(p.accept ?? ''), multiple: Boolean(p.multiple), capture: p.capture as string | boolean | undefined }).then((files) => {
      if (!files.length) return;
      facade.picked = files;
      facade.current = files[0].name;
      setNames(files.length > 1 ? `${files.length} files` : files[0].name);
      call(p.onChange, makeEvent('change', facade));
    });
  };
  const words = (s: string) => up.page.translate?.(s) ?? s;
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6 }, style, { borderWidth: 0, backgroundColor: 'transparent' }] as never}>
      <Pressable onPress={facade.control.click} disabled={Boolean(p.disabled)} accessibilityRole="button" style={styles.choose}><Text style={styles.chooseText}>{words(p.multiple ? 'Choose Files' : 'Choose File')}</Text></Pressable>
      <Text style={[textStyle(node.text), { flexShrink: 1 }]} numberOfLines={1}>{names || words('No file chosen')}</Text>
      <Complaint text={complaint} />
    </View>
  );
}

function Slider(props: FieldProps) {
  const { node, style, p } = props;
  const facade = useField(props);
  const [width, setWidth] = useState(0);
  const min = Number(p.min ?? 0);
  const max = Number(p.max ?? 100);
  const step = Number(p.step ?? 1) || 1;
  const controlled = p.value !== undefined;
  const [own, setOwn] = useState(Number(p.defaultValue ?? (min + max) / 2));
  const value = Math.min(max, Math.max(min, controlled ? Number(p.value) : own));
  facade.current = String(value);
  facade.control.set = (v) => { if (!controlled) setOwn(Number(v)); };
  const accent = node.css['accent-color'] && node.css['accent-color'] !== 'auto' ? node.css['accent-color'] : '#0075ff';
  const move = (x: number) => {
    if (!width || p.disabled) return;
    const raw = min + (Math.min(width, Math.max(0, x)) / width) * (max - min);
    const next = Math.min(max, min + Math.round((raw - min) / step) * step);
    if (String(next) === facade.current) return;
    facade.current = String(next);
    if (!controlled) setOwn(next);
    const event = makeEvent('change', facade);
    call(p.onInput, event);
    call(p.onChange, event);
  };
  const part = max > min ? (value - min) / (max - min) : 0;
  const { backgroundColor: _a, borderTopWidth: _b, borderRightWidth: _c, borderBottomWidth: _d, borderLeftWidth: _e, ...box } = style as Record<string, unknown>;
  return (
    <View
      style={[{ width: 129, height: 24, justifyContent: 'center' }, box] as never} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => move(e.nativeEvent.locationX)} onResponderMove={(e) => move(e.nativeEvent.locationX)}
      onResponderRelease={() => { const event = makeEvent('mouseup', facade); call(p.onMouseUp, event); call(p.onTouchEnd, event); call(p.onPointerUp, event); }}
      accessibilityRole="adjustable" accessibilityLabel={p['aria-label'] as string | undefined} accessibilityValue={{ min, max, now: value }}
    >
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: '#d5d5d5' }} />
      <View pointerEvents="none" style={{ position: 'absolute', height: 4, borderRadius: 2, backgroundColor: accent, width: part * width }} />
      <View pointerEvents="none" style={{ position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: accent, left: part * Math.max(0, width - 16) }} />
    </View>
  );
}

function TimeField(props: FieldProps & { type: string }) {
  const { node, style, p, up, type } = props;
  const facade = useField(props);
  const controlled = p.value !== undefined;
  const [own, setOwn] = useState(String(p.defaultValue ?? ''));
  const [open, setOpen] = useState(false);
  const value = controlled ? String(p.value ?? '') : own;
  facade.current = value;
  facade.control.set = (v) => { if (!controlled) setOwn(v); };
  facade.control.focus = () => { if (!p.disabled) setOpen(true); };
  facade.control.click = facade.control.focus;
  (facade as unknown as { showPicker: () => void }).showPicker = () => setOpen(true);
  const complaint = useComplaint(facade);
  const { textAlign: _t, ...font } = textStyle(node.text);
  return (
    <>
      <Pressable
        ref={(v) => { facade.view = v as never; }} disabled={Boolean(p.disabled) || Boolean(p.readOnly)} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={(p['aria-label'] as string | undefined) ?? undefined}
        style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }, style] as never}
      >
        <Text style={font} numberOfLines={1}>{showTime(type, value)}</Text>
        <Text style={[font, { fontSize: 13 }]}>{type === 'time' ? '🕓' : '📅'}</Text>
      </Pressable>
      <Complaint text={complaint} />
      {open ? (
        <TimePicker
          type={type} value={value} min={p.min as string | undefined} max={p.max as string | undefined} language={up.node.env.lang} clearable={!p.required}
          onClose={() => setOpen(false)}
          onPick={(v) => { setOpen(false); facade.current = v; if (!controlled) setOwn(v); const event = makeEvent('change', facade); call(p.onInput, event); call(p.onChange, event); call(p.onBlur, makeEvent('blur', facade)); }}
        />
      ) : null}
    </>
  );
}

// ---------- <select> ----------
interface Option { value: string; label: string; disabled: boolean; group?: string }
function options(children: ReactNode, out: Option[], translate: (s: string) => string, group?: string): Option[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    const e = c as ReactElement<{ children?: ReactNode; t?: string; p?: Props }>;
    if (e.type === Fragment) { options(e.props.children, out, translate, group); return; }
    const { t, p } = e.props;
    if (t === 'optgroup') options(p!.children, out, translate, translate(String(p!.label ?? '')));
    else if (t === 'option' && !p!.hidden) {
      const words: string[] = [];
      Children.forEach(p!.children, (w) => { if (typeof w === 'string' || typeof w === 'number') words.push(String(w)); });
      const text = words.join('').replace(/\s+/g, ' ').trim();
      // Without a value attribute the visible words are the value that gets saved.
      out.push({ value: String(p!.value ?? text), label: p!.value === undefined ? text : translate(text), disabled: Boolean(p!.disabled), group });
    } else if (!t && typeof e.type === 'function') options((e.type as (props: unknown) => ReactNode)(e.props), out, translate, group);
  });
  return out;
}

export function SelectField(props: Omit<FieldProps, 't'>) {
  const { node, style, p, up } = props;
  const facade = useField({ ...props, t: 'select' });
  const [open, setOpen] = useState(false);
  const list = options(p.children, [], (s) => (up.raw ? s : (up.page.translate?.(s) ?? s)));
  const controlled = p.value !== undefined;
  const [own, setOwn] = useState(String(p.defaultValue ?? ''));
  const chosen = list.find((o) => o.value === String(controlled ? (p.value ?? '') : own)) ?? list.find((o) => !o.disabled) ?? list[0];
  facade.current = chosen?.value ?? '';
  facade.control.set = (v) => { if (!controlled) setOwn(v); };
  facade.control.focus = () => { if (!p.disabled) setOpen(true); };
  facade.control.click = facade.control.focus;
  const complaint = useComplaint(facade);
  const pick = (o: Option) => {
    setOpen(false);
    if (o.disabled || o.value === facade.current) return;
    facade.current = o.value;
    if (!controlled) setOwn(o.value);
    call(p.onChange, makeEvent('change', facade));
  };
  // A browser gives the words of a drop-down their natural height.
  const { textAlign: _t, lineHeight: _l, ...font } = textStyle(node.text);
  const arrow = node.css.appearance !== 'none';
  const wide = style.width === undefined && !style.flexGrow && style.position !== 'absolute' ? { width: selectWidth(p.children as ReactNode, node) + sideRoom(node, null), flexShrink: 1 } : null;
  return (
    <>
      <Pressable
        ref={(v) => { facade.view = v as never; }} disabled={Boolean(p.disabled)} onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={(p['aria-label'] as string | undefined) ?? undefined} accessibilityValue={{ text: chosen?.label }}
        style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, wide, style] as never}
      >
        <Text style={[font, { flexShrink: 1, paddingLeft: 4 }] as never} numberOfLines={1}>{chosen?.label ?? ''}</Text>
        {arrow ? <View style={{ width: 7.5, height: 7.5, marginLeft: 6, marginRight: 5, marginTop: -4, borderRightWidth: 2, borderBottomWidth: 2, borderColor: node.text.color, transform: [{ rotate: '45deg' }] }} /> : null}
      </Pressable>
      <Complaint text={complaint} />
      {open ? (
        <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
            <Pressable style={styles.list} onPress={() => {}}>
              <ScrollView keyboardShouldPersistTaps="handled">
                {list.map((o, i) => (
                  <View key={`${o.value}${i}`}>
                    {o.group && o.group !== list[i - 1]?.group ? <Text style={styles.group}>{o.group}</Text> : null}
                    <Pressable onPress={() => pick(o)} disabled={o.disabled} accessibilityRole="radio" accessibilityState={{ checked: o === chosen }} style={styles.option}>
                      <Text style={[styles.optionText, o.disabled ? { opacity: 0.4 } : null]}>{o.label}</Text>
                      <View style={[styles.dot, o === chosen ? { borderColor: '#0b57d0' } : null]}>{o === chosen ? <View style={styles.dotOn} /> : null}</View>
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 },
  list: { maxHeight: '80%', backgroundColor: '#ffffff', borderRadius: 12, paddingVertical: 8, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 48, paddingHorizontal: 20, paddingVertical: 10 },
  optionText: { flex: 1, fontSize: 16, color: '#1f1f1f', fontFamily: 'WorkSans_400Regular' },
  group: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4, fontSize: 13, color: '#5f5f5f', fontFamily: 'WorkSans_600SemiBold' },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#747775', alignItems: 'center', justifyContent: 'center' },
  dotOn: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#0b57d0' },
  choose: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, borderWidth: 1, borderColor: '#767676', backgroundColor: '#efefef' },
  chooseText: { fontSize: 13.3, color: '#000000' },
  complaint: { position: 'absolute', top: '100%', left: 0, marginTop: 6, zIndex: 50, maxWidth: 280, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#c4c4c4', borderRadius: 6, paddingHorizontal: 10, paddingVertical: 8, boxShadow: '0 4px 14px rgba(0,0,0,0.2)' },
  complaintText: { fontSize: 14, color: '#1f1f1f' },
});
