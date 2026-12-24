import type { Translate } from "./translate";

/**
 * Shows the page in another language by changing only the characters inside existing text nodes and
 * text attributes. Nodes are never added, removed or moved, so React keeps working on the same page;
 * when React writes new English text, that text is translated again.
 */
const ATTRIBUTES = ["placeholder", "title", "aria-label", "alt"] as const;
const SKIP = "script,style,noscript,textarea,code,pre,[contenteditable],[translate=no],.notranslate";
/** A part React has not taken over by then is translated anyway. */
const REACT_WAIT_MS = 10_000;

export function startPageTranslator(root: HTMLElement, translate: Translate): () => void {
  const texts = new Map<Text, { english: string; shown: string }>();
  const attributes = new Map<Element, Map<string, { english: string; shown: string }>>();
  const options: MutationObserverInit = {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRIBUTES],
  };

  // React takes over the server's page one Suspense boundary at a time and compares the words with
  // its own. A boundary therefore stays in English until React has it; otherwise React throws that
  // part away and builds it again.
  const waiting = new Map<Node, number>();
  const released = new WeakSet<Node>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let reactKey: string | undefined;

  const takenOver = (node: Node) => {
    reactKey ??= Object.keys(node).find((key) => key.startsWith("__reactFiber$"));
    return reactKey !== undefined && reactKey in node;
  };

  /** The server puts comments around each boundary, and sends late ones in a hidden "S:" box. */
  const inBoundary = (node: Node) => {
    if ((node as Element).id?.startsWith?.("S:")) return true;
    let closed = 0;
    for (let n = node.previousSibling; n; n = n.previousSibling) {
      if (n.nodeType !== Node.COMMENT_NODE) continue;
      const mark = (n as Comment).data;
      if (mark === "/$" || mark === "/&") closed++;
      else if (/^(\$[?!~]?|&)$/.test(mark) && closed-- === 0) return true;
    }
    return false;
  };

  function awaitsReact(node: Node): boolean {
    for (let n: Node | null = node; n && n !== root; n = n.parentNode) {
      if (takenOver(n) || released.has(n)) return false;
      if (!inBoundary(n)) continue;
      if (!waiting.has(n)) waiting.set(n, Date.now() + REACT_WAIT_MS);
      timer ??= setInterval(translateTakenOver, 100);
      return true;
    }
    return false;
  }

  function translateTakenOver() {
    for (const [node, until] of waiting) {
      if (node.isConnected && Date.now() < until) {
        if (takenOver(node)) waiting.set(node, 0); // next round, when React is done with all of it
        continue;
      }
      waiting.delete(node);
      if (!node.isConnected) continue;
      released.add(node);
      if (node.nodeType === Node.ELEMENT_NODE) visit(node as Element);
      else if (node.parentElement && !skipped(node.parentElement)) translateChildren(node.parentElement);
    }
    observer.takeRecords(); // our own writes
    if (waiting.size) return;
    clearInterval(timer);
    timer = undefined;
  }

  const skipped = (el: Element | null) => {
    if (!el || el.closest(SKIP)) return true;
    // Without a value attribute the visible words ARE the value that gets saved.
    return el.tagName === "OPTION" && !el.hasAttribute("value");
  };

  const englishOf = (node: Text) => {
    const known = texts.get(node);
    if (known && known.shown === node.data) return known.english;
    texts.delete(node);
    return node.data;
  };

  /** A sentence like "3 people waiting" is several neighbouring text nodes; they are read as one. */
  function translateRun(run: Text[]) {
    const english = run.map(englishOf);
    const action = !!run[0]!.parentElement?.closest("a,button");
    const whole = run.length > 1 ? translate(english.join(""), action) : null;
    run.forEach((node, i) => {
      const shown = whole !== null ? (i === 0 ? whole : "") : (translate(english[i]!, action) ?? english[i]!);
      if (shown !== english[i]) texts.set(node, { english: english[i]!, shown });
      else texts.delete(node);
      if (node.data !== shown) node.data = shown;
    });
  }

  function translateChildren(el: Element) {
    let run: Text[] = [];
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.COMMENT_NODE) continue;
      if (child.nodeType === Node.TEXT_NODE && !awaitsReact(child)) run.push(child as Text);
      else {
        if (run.length) translateRun(run);
        run = [];
      }
    }
    if (run.length) translateRun(run);
  }

  function translateAttributes(el: Element) {
    for (const name of ATTRIBUTES) {
      const now = el.getAttribute(name);
      const known = attributes.get(el)?.get(name);
      if (now === null || now === known?.shown) continue;
      const shown = translate(now);
      if (shown === null || shown === now) {
        attributes.get(el)?.delete(name);
        continue;
      }
      if (!attributes.has(el)) attributes.set(el, new Map());
      attributes.get(el)!.set(name, { english: now, shown });
      el.setAttribute(name, shown);
    }
  }

  function visit(el: Element) {
    if (awaitsReact(el)) return;
    if (el.matches(SKIP)) {
      if (el.tagName === "TEXTAREA") translateAttributes(el);
      return;
    }
    if (!skipped(el)) translateChildren(el);
    translateAttributes(el);
    for (const child of el.children) visit(child);
  }

  const forgetRemoved = () => {
    for (const node of texts.keys()) if (!node.isConnected) texts.delete(node);
    for (const el of attributes.keys()) if (!el.isConnected) attributes.delete(el);
  };

  let changes = 0;
  const observer = new MutationObserver((records) => {
    const parents = new Set<Element>();
    const added = new Set<Element>();
    const changed = new Set<Element>();
    for (const r of records) {
      if (r.type === "attributes") changed.add(r.target as Element);
      else if (r.type === "characterData") {
        if (r.target.parentElement) parents.add(r.target.parentElement);
      } else {
        parents.add(r.target as Element);
        r.addedNodes.forEach((n) => n.nodeType === Node.ELEMENT_NODE && added.add(n as Element));
      }
    }
    for (const el of parents) if (el.isConnected && !skipped(el) && !awaitsReact(el)) translateChildren(el);
    for (const el of added) if (el.isConnected && !el.parentElement?.closest(SKIP)) visit(el);
    for (const el of changed) if (el.isConnected && !el.parentElement?.closest(SKIP) && !awaitsReact(el)) translateAttributes(el);
    if ((changes += records.length) > 2000) {
      changes = 0;
      forgetRemoved();
    }
    observer.takeRecords(); // our own writes
  });

  visit(root);
  observer.observe(root, options);

  // The browser's own question boxes ("Remove this chair?") are not part of the page.
  const { alert, confirm, prompt } = window;
  window.alert = (m?: unknown) => alert.call(window, typeof m === "string" ? (translate(m) ?? m) : m);
  window.confirm = (m?: string) => confirm.call(window, m === undefined ? m : (translate(m) ?? m));
  window.prompt = (m?: string, d?: string) => prompt.call(window, m === undefined ? m : (translate(m) ?? m), d);

  return () => {
    observer.disconnect();
    clearInterval(timer);
    Object.assign(window, { alert, confirm, prompt });
    for (const [node, t] of texts) if (node.data === t.shown) node.data = t.english;
    for (const [el, names] of attributes)
      for (const [name, t] of names) if (el.getAttribute(name) === t.shown) el.setAttribute(name, t.english);
  };
}
