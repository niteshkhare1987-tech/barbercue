/** Letter widths of the app's fonts, so the renderer can tell how wide words are before drawing them. */
const fs = require('fs');

const LETTERS = [...Array.from({ length: 95 }, (_, i) => 32 + i), 0xa0, 0xa9, 0xb0, 0xb7, 0xd7, 0xe9, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2026, 0x20b9, 0x2190, 0x2192, 0x2212, 0x2713];

function widths(file) {
  const b = fs.readFileSync(file);
  const tables = {};
  for (let i = 0; i < b.readUInt16BE(4); i++) tables[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
  const em = b.readUInt16BE(tables.head + 18);
  const metrics = b.readUInt16BE(tables.hhea + 34);
  let cmap = 0;
  for (let i = 0; i < b.readUInt16BE(tables.cmap + 2); i++) {
    const at = tables.cmap + b.readUInt32BE(tables.cmap + 8 + i * 8);
    if (b.readUInt16BE(at) === 4) cmap = at;
  }
  const count = b.readUInt16BE(cmap + 6) / 2;
  const glyph = (code) => {
    for (let i = 0; i < count; i++) {
      const end = b.readUInt16BE(cmap + 14 + i * 2);
      if (code > end) continue;
      const from = b.readUInt16BE(cmap + 16 + (count + i) * 2);
      if (code < from) return 0;
      const delta = b.readUInt16BE(cmap + 16 + (2 * count + i) * 2);
      const at = cmap + 16 + (3 * count + i) * 2;
      const range = b.readUInt16BE(at);
      if (!range) return (code + delta) & 0xffff;
      const g = b.readUInt16BE(at + range + (code - from) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
  const out = {};
  for (const code of LETTERS) {
    const g = glyph(code);
    if (g) out[String.fromCodePoint(code)] = Math.round((b.readUInt16BE(tables.hmtx + Math.min(g, metrics - 1) * 4) / em) * 1000);
  }
  return out;
}

const FONTS = ['work-sans/WorkSans_400Regular', 'work-sans/WorkSans_500Medium', 'work-sans/WorkSans_600SemiBold', 'work-sans/WorkSans_700Bold', 'fraunces/Fraunces_500Medium', 'fraunces/Fraunces_600SemiBold'];
exports.metrics = () => `// Letter widths (thousandths of the font size), made by site/tools/metrics.js\nmodule.exports = ${JSON.stringify(Object.fromEntries(FONTS.map((name) => {
  const [family, font] = name.split('/');
  return [font, widths(require.resolve(`@expo-google-fonts/${family}/${font.split('_')[1]}/${font}.ttf`))];
})))};\n`;
