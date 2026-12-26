import {
  inventoryWord,
  type InventoryTableReportDto,
  type ReportColumn,
} from '@barbercue/shared';
import { toXlsx } from '../../commerce/commerce-ops.service';
import {
  MARGIN,
  PAGE_H,
  PAGE_W,
  PageBuilder,
  assemblePdf,
  font,
  formatInvoiceMoney,
} from '../../owner-ops/invoice-pdf';

type Value = string | number | null | undefined;
const NOTES: Record<
  InventoryTableReportDto['notes'][number],
  { en: string; hi: string }
> = {
  UNKNOWN_COST: {
    en: 'Products whose purchase cost is not known are left out of the money figures.',
    hi: 'जिन उत्पादों की ख़रीद लागत पता नहीं है, वे रकम में शामिल नहीं हैं।',
  },
  INSUFFICIENT_DATA: {
    en: 'There is not enough data for this period yet.',
    hi: 'इस अवधि के लिए अभी पर्याप्त जानकारी नहीं है।',
  },
  NO_SERVICE_PRICE: {
    en: 'Some services have no price, so their profit is not shown.',
    hi: 'कुछ सेवाओं की कीमत नहीं है, इसलिए उनका मुनाफ़ा नहीं दिखाया गया।',
  },
  CURRENT_STOCK: {
    en: 'Stock as it is now, at purchase cost.',
    hi: 'अभी का स्टॉक, ख़रीद लागत पर।',
  },
  MARKETPLACE_INCLUDED: {
    en: 'Includes FastQue online shop orders that were collected.',
    hi: 'FastQue ऑनलाइन दुकान के उठाए गए ऑर्डर भी शामिल हैं।',
  },
};

/** Numbers stay numbers, so the sheet can be summed. Text cells are never read as formulas. */
export function reportXlsx(
  r: InventoryTableReportDto,
  lang: 'en' | 'hi',
): Buffer {
  const head = (c: ReportColumn) => (lang === 'hi' ? c.labelHi : c.label);
  const cell = (c: ReportColumn, v: Value) =>
    v == null
      ? null
      : c.type === 'code'
        ? inventoryWord(String(v), lang)
        : ['number', 'money', 'percent'].includes(c.type)
          ? Number(v)
          : String(v);
  const line = (row: Record<string, Value>) =>
    Object.fromEntries(r.columns.map((c) => [head(c), cell(c, row[c.key])]));
  const blank = Object.fromEntries(r.columns.map((c) => [head(c), null]));
  const first = head(r.columns[0]);
  return toXlsx([
    ...(r.rows.length ? r.rows.map(line) : [blank]),
    ...(r.totals
      ? [{ ...line(r.totals), [first]: lang === 'hi' ? 'कुल' : 'Total' }]
      : []),
    ...r.notes.map((n) => ({ ...blank, [first]: NOTES[n][lang] })),
  ]);
}

/**
 * The PDF is always in English: the embedded font has no Devanagari letters. Names typed in Hindi
 * are printed as "(name in Hindi)" with a line pointing to the Excel file, never as empty boxes.
 */
export function reportPdf(
  r: InventoryTableReportDto,
  title: string,
  shop: string,
): Buffer {
  const f = font();
  const printable = (s: string) =>
    [...s].every((ch) => f.glyphFor(ch.codePointAt(0)!) !== 0);
  let replaced = false;
  const safe = (s: string) => {
    if (printable(s)) return s;
    replaced = true;
    const kept = [...s]
      .map((ch) => (f.glyphFor(ch.codePointAt(0)!) !== 0 ? ch : ' '))
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    return /[\p{L}\d]/u.test(kept) ? kept : '(name in Hindi)';
  };
  const show = (c: ReportColumn, v: Value) => {
    if (v == null) return '-';
    if (c.type === 'money')
      return formatInvoiceMoney(Number(v), r.currency ?? 'INR');
    if (c.type === 'number') return String(Number(v));
    if (c.type === 'percent') return `${Number(v)}%`;
    if (c.type === 'code') return safe(inventoryWord(String(v)));
    return safe(String(v));
  };
  const right = PAGE_W - MARGIN;
  const width = right - MARGIN;
  const size = r.columns.length > 7 ? 7 : 8;
  const weight = (c: ReportColumn, i: number) =>
    i === 0 ? 2.4 : c.type === 'text' ? 1.5 : c.type === 'code' ? 0.9 : 1.2;
  const sum = r.columns.reduce((a, c, i) => a + weight(c, i), 0);
  let x = MARGIN;
  const cols = r.columns.map((c, i) => {
    const w = (weight(c, i) / sum) * width;
    const at = { c, x, w, right: c.type !== 'text' && c.type !== 'code' };
    x += w;
    return at;
  });
  const pages: PageBuilder[] = [];
  let page!: PageBuilder;
  let y = 0;
  const MUTED = [0.42, 0.39, 0.34] as const;
  const RULE = [0.906, 0.878, 0.827] as const;
  const TINT = [0.973, 0.945, 0.902] as const;
  const cells = (texts: string[], bold = false) => {
    const wrapped = cols.map((c, i) =>
      page.wrap(texts[i], c.w - 6, size).slice(0, 3),
    );
    const height = Math.max(...wrapped.map((w) => w.length)) * (size + 3) + 5;
    return {
      height,
      draw: () => {
        cols.forEach((c, i) =>
          wrapped[i].forEach((t, n) =>
            page.text(
              t,
              c.right ? c.x + c.w - 3 : c.x + 3,
              y + 3 + n * (size + 3),
              size,
              {
                bold,
                align: c.right ? 'right' : 'left',
              },
            ),
          ),
        );
        y += height;
      },
    };
  };
  const start = () => {
    page = new PageBuilder(f);
    pages.push(page);
    y = MARGIN;
    page.fillRect(0, 0, PAGE_W, 6, [0.949, 0.161, 0.361]);
    if (pages.length === 1) {
      page.text(title, MARGIN, y, 16, { bold: true });
      page.text(safe(shop), MARGIN, y + 22, 10, { color: MUTED });
      page.text(
        r.notes.includes('CURRENT_STOCK')
          ? `As of ${r.to}`
          : `${r.from} to ${r.to}`,
        right,
        y + 22,
        10,
        { color: MUTED, align: 'right' },
      );
      y += 44;
    }
    const h = cells(
      r.columns.map((c) => c.label),
      true,
    );
    page.fillRect(MARGIN, y, width, h.height, TINT);
    h.draw();
  };
  start();
  const add = (texts: string[], bold = false) => {
    const row = cells(texts, bold);
    if (y + row.height > PAGE_H - 60) {
      start();
      cells(texts, bold).draw();
    } else row.draw();
    page.hLine(MARGIN, right, y, RULE, 0.4);
  };
  for (const row of r.rows) add(r.columns.map((c) => show(c, row[c.key])));
  if (r.totals) {
    const t = r.totals;
    add(
      r.columns.map((c, i) =>
        i === 0 ? 'Total' : t[c.key] == null ? '' : show(c, t[c.key]),
      ),
      true,
    );
  }
  const notes = r.notes.map((n) => NOTES[n].en);
  if (!r.rows.length) notes.unshift('Nothing to show for this period.');
  if (replaced)
    notes.push(
      'Some names are in Hindi and cannot be printed here. The Excel file has them in full.',
    );
  y += 10;
  for (const n of notes)
    for (const line of page.wrap(n, width, 8)) {
      if (y > PAGE_H - 60) start();
      page.text(line, MARGIN, y, 8, { color: MUTED });
      y += 12;
    }
  pages.forEach((p, i) =>
    p.text(
      `FastQue inventory report - page ${i + 1} of ${pages.length}`,
      right,
      PAGE_H - 34,
      7,
      {
        color: MUTED,
        align: 'right',
      },
    ),
  );
  return assemblePdf(f, pages, title);
}
