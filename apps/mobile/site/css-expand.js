/**
 * CSS shorthands -> longhands. Used by the build step (site/tools/css.js) for the website's style
 * files and on the phone for `style={{…}}` written inside its pages.
 */

/** Splits at `separator` outside brackets and quotes; ' ' means any white space. */
function split(text, separator) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0 && !quote && (separator === ' ' ? /\s/.test(ch) : ch === separator)) {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const SIDES = ['top', 'right', 'bottom', 'left'];
const CORNERS = ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'];
const four = (value) => {
  const [a, b = a, c = a, d = b] = split(value, ' ');
  return [a, b, c, d];
};
const two = (value) => {
  const [a, b = a] = split(value, ' ');
  return [a, b];
};
const INHERITED_FONT = ['font-size', 'font-weight', 'font-style', 'font-family', 'line-height'];

/** Everything a phone app can draw; the rest (cursor, transition, …) is left out. */
const KEEP = new Set(['mask-image', 'backdrop-filter', 
  'color', 'opacity', 'visibility', 'display', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'width', 'height', 'min-width',
  'min-height', 'max-width', 'max-height', 'aspect-ratio', 'object-fit', 'object-position', 'box-shadow', 'text-shadow', 'transform',
  'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-content', 'align-self', 'justify-items', 'justify-self',
  'order', 'flex-grow', 'flex-shrink', 'flex-basis', 'row-gap', 'column-gap', 'grid-template-columns', 'grid-template-rows', 'grid-template-areas',
  'grid-auto-flow', 'grid-auto-columns', 'grid-auto-rows', 'grid-column', 'grid-row', 'grid-area', 'letter-spacing', 'text-align', 'text-transform',
  'text-decoration', 'white-space', 'text-overflow', 'font-variant-numeric', 'list-style-type', 'line-clamp', 'content', 'pointer-events',
  'background', 'background-color', 'background-image', 'background-clip', 'text-fill-color', 'animation', 'overflow-x', 'overflow-y',
  'vertical-align', 'word-break', 'float', 'filter', 'appearance', 'container-type', 'accent-color', 'columns', 'column-count', 'border-collapse', 'border-spacing',
  'clip', 'clip-path', 'direction', 'resize', 'text-indent', 'caption-side', 'scroll-snap-type', 'scroll-margin-top',
  'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'fill-opacity', 'stroke-opacity', 'fill-rule',
  ...INHERITED_FONT, ...CORNERS,
  ...SIDES.flatMap((s) => [`margin-${s}`, `padding-${s}`, `border-${s}`, `border-${s}-width`, `border-${s}-style`, `border-${s}-color`]),
]);

const RENAME = {
  '-webkit-mask-image': 'mask-image',
  '-webkit-backdrop-filter': 'backdrop-filter',
  '-webkit-background-clip': 'background-clip',
  '-webkit-text-fill-color': 'text-fill-color',
  '-webkit-line-clamp': 'line-clamp',
  'inset-inline-start': 'left',
  'inset-inline-end': 'right',
  'margin-inline-start': 'margin-left',
  'margin-inline-end': 'margin-right',
  'margin-block-start': 'margin-top',
  'margin-block-end': 'margin-bottom',
  'padding-inline-start': 'padding-left',
  'padding-inline-end': 'padding-right',
  'padding-block-start': 'padding-top',
  'padding-block-end': 'padding-bottom',
  'border-inline-start': 'border-left',
  'border-inline-end': 'border-right',
  'grid-gap': 'gap',
  'grid-row-gap': 'row-gap',
  'grid-column-gap': 'column-gap',
  'text-decoration-line': 'text-decoration',
  'overflow-wrap': 'word-break',
  'word-wrap': 'word-break',
  'inline-size': 'width',
  'block-size': 'height',
  'max-inline-size': 'max-width',
  'min-block-size': 'min-height',
};

/** @returns {Array<[string, string]>} longhands, in order; empty for something a phone cannot draw. */
function expand(property, value) {
  const p = RENAME[property] ?? property;
  if (p.startsWith('--')) return [[p, value]];
  const both = (a, b) => { const [x, y] = two(value); return [[a, x], [b, y]]; };
  switch (p) {
    case 'margin': case 'padding': return four(value).map((v, i) => [`${p}-${SIDES[i]}`, v]);
    case 'inset': return four(value).map((v, i) => [SIDES[i], v]);
    case 'margin-inline': return both('margin-left', 'margin-right');
    case 'margin-block': return both('margin-top', 'margin-bottom');
    case 'padding-inline': return both('padding-left', 'padding-right');
    case 'padding-block': return both('padding-top', 'padding-bottom');
    case 'inset-inline': return both('left', 'right');
    case 'inset-block': return both('top', 'bottom');
    case 'border': return SIDES.map((s) => [`border-${s}`, value]);
    case 'border-inline': return [['border-left', value], ['border-right', value]];
    case 'border-block': return [['border-top', value], ['border-bottom', value]];
    case 'border-width': case 'border-style': case 'border-color': return four(value).map((v, i) => [`border-${SIDES[i]}-${p.slice(7)}`, v]);
    case 'border-radius': return four(split(value, '/')[0]).map((v, i) => [CORNERS[i], v]);
    case 'gap': return both('row-gap', 'column-gap');
    case 'overflow': return both('overflow-x', 'overflow-y');
    case 'place-items': return both('align-items', 'justify-items');
    case 'place-content': return both('align-content', 'justify-content');
    case 'place-self': return both('align-self', 'justify-self');
    case 'flex-flow': return split(value, ' ').map((v) => [/wrap/.test(v) ? 'flex-wrap' : 'flex-direction', v]);
    case 'list-style': return [['list-style-type', /none/.test(value) ? 'none' : split(value, ' ').find((v) => !/inside|outside|url/.test(v)) ?? 'disc']];
    case 'flex': return flex(value);
    case 'font': return font(value);
    default: return KEEP.has(p) ? [[p, value]] : [];
  }
}

function flex(value) {
  const make = (g, s, b) => [['flex-grow', g], ['flex-shrink', s], ['flex-basis', b]];
  if (value === 'none') return make('0', '0', 'auto');
  if (value === 'auto') return make('1', '1', 'auto');
  if (value === 'initial') return make('0', '1', 'auto');
  const parts = split(value, ' ');
  const isNumber = (v) => /^[\d.]+$/.test(v);
  if (parts.length === 1) return isNumber(parts[0]) ? make(parts[0], '1', '0%') : make('1', '1', parts[0]);
  if (parts.length === 2) return isNumber(parts[1]) ? make(parts[0], parts[1], '0%') : make(parts[0], '1', parts[1]);
  return make(parts[0], parts[1], parts[2]);
}

function font(value) {
  if (/^(inherit|unset)$/.test(value)) return INHERITED_FONT.map((p) => [p, 'inherit']);
  const parts = split(value.replace(/\s*\/\s*/, '/'), ' ');
  const out = { 'font-style': 'normal', 'font-weight': '400', 'line-height': 'normal' };
  let i = 0;
  for (; i < parts.length; i++) {
    const v = parts[i];
    if (v === 'italic' || v === 'oblique') out['font-style'] = 'italic';
    else if (/^(\d{3}|bold|bolder|lighter|normal)$/.test(v)) out['font-weight'] = v;
    else break;
  }
  const [size, line] = split(parts[i] ?? '1rem', '/');
  out['font-size'] = size;
  if (line) out['line-height'] = line;
  out['font-family'] = parts.slice(i + 1).join(' ') || 'inherit';
  return Object.entries(out);
}

/** Setting the key clears these, as a shorthand does in CSS. */
const RESETS = {
  background: ['background-color', 'background-image'],
  ...Object.fromEntries(SIDES.map((s) => [`border-${s}`, [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`]])),
};

module.exports = { expand, split, RESETS };
