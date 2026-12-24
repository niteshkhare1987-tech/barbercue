/**
 * Reads one of the website's CSS files and writes it as data the app can match against its pages
 * (see site/css.ts). Rules a phone can never show (print, hover, reduced motion) are dropped here.
 */
const fs = require('fs');
const path = require('path');
const postcss = require('postcss');
const { expand, split } = require('../css-expand');

const DEAD_PSEUDO = /^(hover|focus|active|focus-visible|focus-within|target|visited|autofill|-webkit-.*|-moz-.*|user-invalid|fullscreen|popover-open)$/;
const DEAD_ELEMENT = /^(-webkit-.*|-moz-.*|selection|backdrop|file-selector-button|marker|first-letter|first-line)$/;

/** Splits "a > .b:not(.c)" into compounds and combinators, right to left. null = can never match on a phone. */
function parseSelector(selector, scope) {
  const tokens = [];
  let rest = selector.trim();
  let compound = null;
  const push = () => { if (compound) tokens.push(compound); compound = null; };
  const open = () => (compound ??= {});
  while (rest) {
    let m;
    if ((m = /^\s*([>+~])\s*/.exec(rest)) || (m = /^(\s+)/.exec(rest))) {
      push();
      if (tokens.length) tokens.push(m[1].trim() || ' ');
    } else if ((m = /^\*/.exec(rest))) open();
    else if ((m = /^[a-zA-Z][\w-]*/.exec(rest))) open().t = m[0].toLowerCase();
    else if ((m = /^\.((?:[\w-]|\\.)+)/.exec(rest))) (open().c ??= []).push(scope(m[1]));
    else if ((m = /^#([\w-]+)/.exec(rest))) (open().a ??= []).push(['id', '=', m[1]]);
    else if ((m = /^\[\s*([\w-]+)\s*(?:([~|^$*]?=)\s*("[^"]*"|'[^']*'|[^\]\s]+)\s*i?)?\s*\]/.exec(rest))) {
      (open().a ??= []).push(m[2] ? [m[1], m[2], m[3].replace(/^["']|["']$/g, '')] : [m[1]]);
    } else if ((m = /^(::?)([\w-]+)/.exec(rest))) {
      let argument = null;
      let length = m[0].length;
      if (rest[length] === '(') {
        let depth = 0;
        let end = length;
        for (; end < rest.length; end++) {
          if (rest[end] === '(') depth++;
          if (rest[end] === ')' && --depth === 0) break;
        }
        argument = rest.slice(length + 1, end);
        length = end + 1;
      }
      const name = m[2];
      if (m[1] === '::' || name === 'before' || name === 'after') {
        if (DEAD_ELEMENT.test(name)) return null;
        open().e = name;
      } else if (name === 'global') {
        const inner = parseSelector(argument, (c) => c);
        if (!inner) return null;
        open();
        for (const k of ['t', 'c', 'a', 'p', 'n']) {
          if (inner[0][k] === undefined) continue;
          compound[k] = Array.isArray(inner[0][k]) ? [...(compound[k] ?? []), ...inner[0][k]] : inner[0][k];
        }
      } else if (name === 'not') {
        for (const part of split(argument, ',')) {
          const inner = parseSelector(part, scope);
          if (inner) (open().n ??= []).push(inner);
        }
      } else if (name === 'has') (open().h ??= []).push(...split(argument, ',').map((s) => parseSelector(s.replace(/^\s*>/, ''), scope)).filter(Boolean));
      else if (DEAD_PSEUDO.test(name)) return null;
      else (open().p ??= []).push(argument === null ? [name] : [name, argument.replace(/\s+/g, '')]);
      m = [rest.slice(0, length)];
    } else return null;
    rest = rest.slice(m[0].length);
  }
  push();
  return tokens.reverse();
}

function specificity(tokens) {
  let b = 0;
  let c = 0;
  for (const token of tokens) {
    if (typeof token === 'string') continue;
    b += (token.c?.length ?? 0) + (token.a?.length ?? 0) + (token.p?.length ?? 0);
    for (const inner of token.n ?? []) b += Math.max(1, Math.floor(specificity(inner) / 100));
    c += (token.t ? 1 : 0) + (token.e ? 1 : 0);
  }
  return b * 100 + c;
}

/** ":is(a, b) c" -> "a c", "b c" (also :where, whose weight we keep). */
function expandIs(selector) {
  const at = selector.search(/:(is|where)\(/);
  if (at === -1) return [selector];
  const start = selector.indexOf('(', at);
  let depth = 0;
  let end = start;
  for (; end < selector.length; end++) {
    if (selector[end] === '(') depth++;
    if (selector[end] === ')' && --depth === 0) break;
  }
  return split(selector.slice(start + 1, end), ',').flatMap((option) => {
    const before = selector.slice(0, at);
    // "h1:is(h2)" cannot be glued together; "x:is(.a)" can.
    const glued = /^[a-z]/i.test(option) && /[\w\])]$/.test(before) ? null : before + option + selector.slice(end + 1);
    return glued ? expandIs(glued) : [];
  });
}

/** Media/container query -> list of {min,max} ranges (any may hold); [] = never; null = always. */
function parseQuery(params) {
  const ranges = [];
  for (const query of split(params, ',')) {
    if (/\bprint\b|hover:\s*hover|pointer:\s*fine|any-hover|prefers-reduced|prefers-contrast|forced-colors|prefers-color-scheme|orientation:\s*landscape|min-resolution|display-mode/.test(query)) continue;
    const range = {};
    for (const [, kind, n, unit] of query.matchAll(/\((min|max)-width:\s*([\d.]+)(px|rem|em)\)/g)) range[kind] = Number(n) * (unit === 'px' ? 1 : 16);
    for (const [, op, n, unit] of query.matchAll(/width\s*(<=|>=|<|>)\s*([\d.]+)(px|rem|em)/g)) {
      const w = Number(n) * (unit === 'px' ? 1 : 16);
      if (op[0] === '<') range.max = op === '<' ? w - 0.02 : w;
      else range.min = op === '>' ? w + 0.02 : w;
    }
    for (const [, kind, n] of query.matchAll(/\((min|max)-height:\s*([\d.]+)px\)/g)) range[kind === 'min' ? 'minH' : 'maxH'] = Number(n);
    if (!Object.keys(range).length) return null;
    ranges.push(range);
  }
  return ranges;
}

const supported = (params) => {
  const about = /backdrop-filter|animation-timeline|anchor-name|view-transition/.test(params);
  return /^\s*not\b/.test(params) ? about : !about;
};

/**
 * @param {string} file absolute path
 * @param {{ scope?: string | null, imports?: (from: string) => string }} options scope: prefix of a CSS module's class names
 */
function compileCss(file, { scope = null, imports, more = '' } = {}) {
  const root = postcss.parse(fs.readFileSync(file, 'utf8') + more, { from: file });
  const name = scope === null ? (c) => c : (c) => `${scope}__${c}`;
  const classes = new Map();
  const local = (c) => {
    if (scope !== null && !classes.has(c)) classes.set(c, [name(c)]);
    return name(c);
  };
  const requires = [];
  const rules = [];

  root.walkRules((rule) => {
    const conditions = [];
    for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) {
      if (p.type !== 'atrule') continue;
      if (/keyframes|font-face/.test(p.name)) return;
      if (p.name === 'supports' && !supported(p.params)) return;
      if (p.name === 'media' || p.name === 'container') {
        const ranges = parseQuery(p.params);
        if (ranges === null) continue;
        if (!ranges.length) return;
        conditions.push(p.name === 'container' ? { c: ranges } : { m: ranges });
      }
    }
    const normal = [];
    const important = [];
    rule.each((d) => {
      if (d.type !== 'decl') return;
      if (d.prop === 'composes') {
        const [, list, from] = /^([\s\S]+?)(?:\s+from\s+["'](.+)["'])?$/.exec(d.value.trim());
        for (const selector of rule.selectors) {
          const own = selector.trim().replace(/^\./, '');
          local(own);
          for (const c of list.split(/\s+/)) {
            if (!from) classes.get(own).push({ local: c });
            else {
              const id = `_${requires.length}`;
              requires.push([id, imports ? imports(from) : from]);
              classes.get(own).push({ from: id, name: c });
            }
          }
        }
        return;
      }
      (d.important ? important : normal).push(...expand(d.prop, d.value.replace(/\s+/g, ' ').trim()).flat());
    });
    for (const written of rule.selectors.flatMap(expandIs)) {
      const selector = parseSelector(written, local);
      if (!selector || !selector.length) continue;
      const weight = specificity(selector);
      if (normal.length) rules.push([selector, weight, normal, conditions]);
      if (important.length) rules.push([selector, weight + 1e6, important, conditions]);
    }
  });

  return { classes, requires, rules };
}

/** The compiled file as a JS module: default export = the class names, as `import styles from "./x.module.css"` gives. */
function cssModuleSource(file, options) {
  const { classes, requires, rules } = compileCss(file, options);
  const names = [...classes].map(([key, parts]) => {
    const list = parts.map((p) => (typeof p === 'string' ? JSON.stringify(p) : p.local ? `${JSON.stringify(`${options.scope}__${p.local}`)}` : `${p.from}[${JSON.stringify(p.name)}]`));
    return `${JSON.stringify(key)}:${list.length === 1 ? list[0] : `[${list.join(',')}].join(" ")`}`;
  });
  return [
    `// ${path.basename(file)}: made from the website's file by site/tools/css.js`,
    "const { register } = require('@site/css');",
    ...requires.map(([id, from]) => `const ${id} = require(${JSON.stringify(from)}).default;`),
    `const styles = {${names.join(',')}};`,
    `register(${JSON.stringify(rules)});`,
    "Object.defineProperty(exports, '__esModule', { value: true });",
    'exports.default = styles;',
    '',
  ].join('\n');
}

/** customer-shell.module.css -> "customer-shell-module__x1y2" (the website's own names start the same way). */
function scopeOf(file, webRoot) {
  const relative = path.relative(webRoot, file).replace(/\\/g, '/');
  let hash = 5381;
  for (const ch of relative) hash = ((hash * 33) ^ ch.charCodeAt(0)) >>> 0;
  return `${path.basename(file).replace(/\.css$/, '').replace(/\./g, '-')}__${hash.toString(36)}`;
}

module.exports = { compileCss, cssModuleSource, scopeOf };
