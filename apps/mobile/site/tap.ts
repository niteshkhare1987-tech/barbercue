import { interact } from './ask';
import type { PressLink } from './context';
import { makeEvent, type Facade } from './dom';

// ---------- what a tap does ----------
export function tapOn(link: PressLink): void {
  interact(() => {
    const event = makeEvent('click', link.el);
    for (let l: PressLink | null = link; l && !event.stopped; l = l.up) {
      event.currentTarget = l.el;
      l.onClick?.(event);
    }
    if (event.defaultPrevented) return;
    for (let l: PressLink | null = link; l; l = l.up) {
      const { el } = l;
      const { props, page } = el;
      if (el.tagName === 'A' && props.href) { if (props.target === '_blank' || props.download) page!.go(String(props.href), 'push'); else page!.go(String(props.href), props.replace ? 'replace' : 'push'); return; }
      if (el.tagName === 'BUTTON') { if (el.type === 'submit' && el.form) sendForm(el.form, el); else if (el.type === 'reset') el.form?.reset(); return; }
      if (el.tagName === 'SUMMARY') { const details = el.parent; details?.control.toggle?.(); return; }
      if (el.tagName === 'LABEL') {
        const target = props.htmlFor ? page!.ids.get(String(props.htmlFor)) : el.fields[0];
        if (target && !target.disabled) { if (/^(checkbox|radio|file)$/.test(target.type)) target.click(); else target.focus(); }
        return;
      }
    }
  });
}

export function sendForm(form: Facade, submitter: Facade | null): void {
  const { props, page } = form;
  if (!props.noValidate && !submitter?.props.formNoValidate) {
    const wrong = form.fields.find((f) => f.problem());
    if (wrong) {
      wrong.scrollIntoView();
      wrong.focus();
      wrong.control.complain?.(wrong.problem());
      return;
    }
  }
  const event = makeEvent('submit', form, { nativeEvent: { submitter }, submitter });
  interact(() => { event.defaultPrevented = false; (props.onSubmit as ((e: unknown) => void) | undefined)?.(event); });
  if (event.defaultPrevented || !props.action || typeof props.action !== 'string') return;
  const query = form.fields.filter((f) => f.name && f.value).map((f) => `${encodeURIComponent(f.name)}=${encodeURIComponent(f.value)}`).join('&');
  page!.go(`${props.action}${query ? `?${query}` : ''}`);
}
