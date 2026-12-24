import { findNodeHandle, UIManager, type View } from 'react-native';
import type { Node } from './css';
import type { Page } from './context';

/**
 * The little of a browser's element that the website's own code touches: `ref.current.focus()`,
 * `event.target.value`, `new FormData(event.currentTarget)`, …
 */
export interface FilePick { uri: string; name: string; type: string; size: number }

type Measured = { x: number; y: number; width: number; height: number };

export class Facade {
  tagName: string;
  node: Node | null = null;
  parent: Facade | null = null;
  page: Page | null = null;
  props: Record<string, unknown> = {};
  view: View | null = null;
  /** Fields: what is in them now. */
  current: string | null = null;
  checkedNow: boolean | null = null;
  picked: FilePick[] = [];
  indeterminate = false;
  error = '';
  control: { focus?: () => void; blur?: () => void; click?: () => void; set?: (value: string) => void; scrollTo?: (x: number, y: number) => void; toggle?: () => void; complain?: (text: string) => void } = {};
  readonly children: Set<Facade> = new Set();
  readonly style: Record<string, unknown> & { setProperty: () => void; removeProperty: () => void } = { setProperty() {}, removeProperty() {} };
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  private measured: Measured = { x: 0, y: 0, width: 0, height: 0 };
  /** ResizeObservers that look at this element. */
  readonly watchers = new Set<() => void>();
  get box(): Measured { return this.measured; }
  set box(now: Measured) {
    const was = this.measured;
    this.measured = now;
    if (was.width !== now.width || was.height !== now.height) this.watchers.forEach((fn) => fn());
  }
  scrollLeft = 0;
  scrollTop = 0;
  scrollWidth = 0;
  srcObject: unknown = null;
  returnValue = '';

  constructor(tag: string) { this.tagName = tag.toUpperCase(); }

  get id() { return String(this.props.id ?? ''); }
  get name() { return String(this.props.name ?? ''); }
  get type() { return String(this.props.type ?? (this.tagName === 'BUTTON' ? 'submit' : this.tagName === 'INPUT' ? 'text' : '')); }
  get value(): string {
    if (this.tagName === 'OPTION' || this.type === 'checkbox' || this.type === 'radio') return String(this.props.value ?? 'on');
    return this.current ?? String(this.props.value ?? this.props.defaultValue ?? '');
  }
  set value(v: string) { this.current = v; this.control.set?.(v); }
  get valueAsNumber() { return Number(this.value); }
  get checked(): boolean { return this.checkedNow ?? Boolean(this.props.checked ?? this.props.defaultChecked); }
  set checked(v: boolean) { this.checkedNow = v; this.control.set?.(v ? 'on' : ''); }
  get files(): FilePick[] | null { return this.type === 'file' ? this.picked : null; }
  get disabled() { return Boolean(this.props.disabled); }
  get dataset(): Record<string, string> {
    return Object.fromEntries(Object.entries(this.props).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5).replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), String(v)]));
  }
  get form(): Facade | null { for (let e: Facade | null = this.parent; e; e = e.parent) if (e.tagName === 'FORM') return e; return null; }
  get parentElement() { return this.parent; }
  get isConnected() { return this.view !== null; }
  get offsetWidth() { return this.box.width; }
  get offsetHeight() { return this.box.height; }
  get clientWidth() { return this.box.width; }
  get clientHeight() { return this.box.height; }
  get scrollHeight() { return this.box.height; }
  get offsetTop() { return this.box.y; }
  get offsetLeft() { return this.box.x; }
  get options() { return []; }
  get validity() { return { valid: !this.problem() }; }
  readonly classList = { add() {}, remove() {}, toggle() {}, contains: (c: string) => this.node?.classes.includes(c) ?? false };

  getAttribute(name: string): string | null { const v = this.props[name === 'class' ? 'className' : name]; return v === undefined || v === null ? null : String(v); }
  hasAttribute(name: string) { return this.getAttribute(name) !== null; }
  setAttribute() {}
  removeAttribute() {}
  focus() { this.control.focus?.(); }
  blur() { this.control.blur?.(); }
  click() { this.control.click?.(); }
  select() {}
  play() { return Promise.resolve(); }
  pause() {}
  load() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  setCustomValidity(text: string) { this.error = text; }
  getBoundingClientRect() { const { x, y, width, height } = this.box; return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height }; }
  contains(other: unknown): boolean { for (let e = other as Facade | null; e; e = e.parent) if (e === this) return true; return false; }
  closest(selector: string): Facade | null { for (let e: Facade | null = this; e; e = e.parent) if (e.matches(selector)) return e; return null; }
  matches(selector: string): boolean {
    return selector.split(',').some((s) => {
      const m = /^([a-z0-9]*)((?:\.[\w-]+|\[[^\]]+\]|#[\w-]+)*)/i.exec(s.trim());
      if (!m || (m[1] && m[1].toUpperCase() !== this.tagName)) return false;
      return (m[2].match(/\.[\w-]+|\[[^\]]+\]|#[\w-]+/g) ?? []).every((part) => {
        if (part[0] === '.') return this.classList.contains(part.slice(1));
        if (part[0] === '#') return this.id === part.slice(1);
        const [name, value] = part.slice(1, -1).split('=');
        return value === undefined ? this.hasAttribute(name) : this.getAttribute(name) === value.replace(/^["']|["']$/g, '');
      });
    });
  }
  all(): Facade[] { return [...this.children].flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(selector: string): Facade[] { return this.all().filter((e) => e.matches(selector)); }
  querySelector(selector: string): Facade | null { return this.querySelectorAll(selector)[0] ?? null; }
  addEventListener(name: string, fn: (event: unknown) => void) { (this.listeners.get(name) ?? this.listeners.set(name, new Set()).get(name)!).add(fn); }
  removeEventListener(name: string, fn: (event: unknown) => void) { this.listeners.get(name)?.delete(fn); }
  dispatchEvent() { return true; }
  scrollTo(x: number | { left?: number; top?: number }, y = 0) {
    if (typeof x === 'number') this.control.scrollTo?.(x, y);
    else this.control.scrollTo?.(x.left ?? this.scrollLeft, x.top ?? this.scrollTop);
  }
  scrollBy(x: number | { left?: number; top?: number }, y = 0) {
    const by = typeof x === 'number' ? { left: x, top: y } : x;
    this.scrollTo(this.scrollLeft + (by.left ?? 0), this.scrollTop + (by.top ?? 0));
  }
  scrollIntoView() {
    const target = this.view as unknown as { measureLayout?: (to: unknown, ok: (x: number, y: number) => void, fail: () => void) => void } | null;
    const to = this.page?.scrollNode();
    if (!target?.measureLayout || !to) return;
    target.measureLayout(to, (_x, y) => this.page?.scrollTo(Math.max(0, y - 72)), () => {});
  }

  // forms
  get fields(): Facade[] { return this.all().filter((e) => /^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)); }
  get elements() { return Object.assign(this.fields, { namedItem: (n: string) => this.fields.find((f) => f.name === n || f.id === n) ?? null }); }
  /** What a browser would say about this field when its form is sent; '' = fine. */
  problem(): string {
    const p = this.props;
    if (this.error) return this.error;
    if (this.disabled || p.readOnly) return '';
    const v = this.value;
    if (p.required && (this.type === 'checkbox' ? !this.checked : this.type === 'file' ? !this.picked.length : this.type !== 'radio' && !v.trim())) return this.type === 'checkbox' ? 'Please tick this box if you want to proceed.' : this.tagName === 'SELECT' ? 'Please select an item in the list.' : 'Please fill in this field.';
    if (!v || this.type === 'checkbox' || this.type === 'radio' || this.type === 'file') return '';
    if (this.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(v)) return 'Please enter an email address.';
    if (this.type === 'url' && !/^[a-z][a-z0-9+.-]*:/i.test(v)) return 'Please enter a URL.';
    if (typeof p.pattern === 'string' && !new RegExp(`^(?:${p.pattern})$`).test(v)) return String(p.title ?? 'Please match the requested format.');
    if (p.minLength && v.length < Number(p.minLength)) return `Please use at least ${p.minLength} characters.`;
    if (this.type === 'number') {
      if (Number.isNaN(Number(v))) return 'Please enter a number.';
      if (p.min !== undefined && Number(v) < Number(p.min)) return `Value must be greater than or equal to ${p.min}.`;
      if (p.max !== undefined && Number(v) > Number(p.max)) return `Value must be less than or equal to ${p.max}.`;
    }
    return '';
  }
  checkValidity() { return this.tagName === 'FORM' ? this.fields.every((f) => !f.problem()) : !this.problem(); }
  reportValidity() { return this.checkValidity(); }
  requestSubmit() { this.control.click?.(); }
  submit() { this.control.click?.(); }
  reset() {
    for (const f of this.fields) {
      f.picked = [];
      f.checkedNow = null;
      f.current = null;
      f.control.set?.(String(f.props.defaultValue ?? ''));
    }
  }
}

/** FormData that can also read a form of a page; `native()` gives what the phone's network layer sends. */
export class SiteFormData {
  readonly list: Array<[string, unknown, string?]> = [];
  constructor(form?: Facade, submitter?: Facade | null) {
    if (form instanceof Facade) for (const f of form.fields) {
      if (!f.name || f.disabled) continue;
      if (f.type === 'checkbox' || f.type === 'radio') { if (f.checked) this.append(f.name, f.value); } else if (f.type === 'file') f.picked.forEach((file) => this.append(f.name, file));
      else this.append(f.name, f.value);
    }
    if (submitter?.name) this.append(submitter.name, submitter.value);
  }
  append(name: string, value: unknown, fileName?: string) { this.list.push([name, typeof value === 'number' || typeof value === 'boolean' ? String(value) : value, fileName]); }
  set(name: string, value: unknown, fileName?: string) { this.delete(name); this.append(name, value, fileName); }
  delete(name: string) { for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i][0] === name) this.list.splice(i, 1); }
  get(name: string) { return this.list.find(([n]) => n === name)?.[1] ?? null; }
  getAll(name: string) { return this.list.filter(([n]) => n === name).map(([, v]) => v); }
  has(name: string) { return this.list.some(([n]) => n === name); }
  keys() { return this.list.map(([n]) => n)[Symbol.iterator](); }
  values() { return this.list.map(([, v]) => v)[Symbol.iterator](); }
  entries() { return this.list.map(([n, v]) => [n, v] as [string, unknown])[Symbol.iterator](); }
  [Symbol.iterator]() { return this.entries(); }
  forEach(fn: (value: unknown, name: string) => void) { this.list.forEach(([n, v]) => fn(v, n)); }
  native(): FormData {
    const data = new FormData();
    for (const [name, value, fileName] of this.list) {
      const file = value as Partial<FilePick> | null;
      if (file && typeof file === 'object' && file.uri) data.append(name, { uri: file.uri, name: fileName ?? file.name ?? 'file', type: file.type ?? 'application/octet-stream' } as unknown as Blob);
      else data.append(name, value as string);
    }
    return data;
  }
}

export function makeEvent(type: string, target: Facade, more: Record<string, unknown> = {}) {
  const event = {
    type, target, currentTarget: target, defaultPrevented: false, stopped: false, bubbles: true, key: '', clientX: 0, clientY: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, button: 0, detail: 1,
    nativeEvent: {} as Record<string, unknown>,
    preventDefault() { event.defaultPrevented = true; },
    stopPropagation() { event.stopped = true; },
    stopImmediatePropagation() { event.stopped = true; },
    isDefaultPrevented: () => event.defaultPrevented,
    isPropagationStopped: () => event.stopped,
    persist() {},
    ...more,
  };
  event.nativeEvent = { submitter: null, stopImmediatePropagation() {}, isComposing: false, ...(more.nativeEvent as object) };
  return event;
}

export const nativeHandle = (view: unknown): number | null => findNodeHandle(view as never);
export { UIManager };
