import { useState } from 'react';
import { Text, View } from 'react-native';
import { INVENTORY_REPORT_KEYS, INVENTORY_SUITE_PATHS as P, type InventoryReportKey, type InventoryTableReportDto, type ReplenishmentDto, type ReportColumn } from '@barbercue/shared';
import { hiText } from '../../../lib/hi-text';
import { allPath, dayText, invPath, money, problemText, readDay, shareDownload, useLoaded, wordFor } from '../../../lib/inventory-suite';
import { todayInZone } from '../../../lib/revenue-report';
import type { Say } from '../../../lib/owner-dashboard';
import { PredictionsPanel } from '../InventoryPredictions';
import { CardTitle, DashCard } from '../dashboard/parts';
import { SmartList } from './Overview';
import { BranchPicker, Btn, Choices, DateField, Fold, Line, Loadable, Notice, SelectField, useInv, useInvStyles, useInvText } from './ui';

const titles = (say: Say): Record<InventoryReportKey, [string, string]> => ({
  valuation: [say('Stock valuation', 'स्टॉक का मूल्य'), say('What your stock cost, product by product', 'हर उत्पाद का स्टॉक कितने का है')],
  purchases: [say('Purchase spending', 'ख़रीद का ख़र्च'), say('What you bought and what it cost', 'क्या ख़रीदा और कितने में')],
  consumption: [say('Material used', 'इस्तेमाल हुआ सामान'), say('What was used and its cost', 'क्या इस्तेमाल हुआ और उसकी लागत')],
  retail: [say('Retail sales and profit', 'बिक्री और मुनाफ़ा'), say('Counter sales, less returns and cost', 'बिक्री, वापसी और लागत घटाकर')],
  services: [say('Service material cost', 'सेवा में सामान की लागत'), say('What each service uses and leaves', 'हर सेवा में कितना लगा और बचा')],
  turnover: [say('Stock turnover', 'स्टॉक टर्नओवर'), say('How fast stock is used, slowest first', 'स्टॉक कितनी जल्दी ख़त्म होता है, धीमे पहले')],
  'fast-movers': [say('Fast movers', 'तेज़ चलने वाले'), say('Products that leave the shelf most', 'जो उत्पाद सबसे ज़्यादा निकलते हैं')],
  losses: [say('Wastage and expiry', 'बर्बादी और एक्सपायरी'), say('What was lost and its cost', 'क्या गया और उसकी लागत')],
  employees: [say('Usage by employee', 'कर्मचारी के अनुसार इस्तेमाल'), say('Who recorded which use', 'किसने कितना इस्तेमाल किया')],
  suppliers: [say('Supplier performance', 'सप्लायर का प्रदर्शन'), say('Spending, delivery time and returns', 'ख़र्च, डिलीवरी का समय और वापसी')],
  branches: [say('Branch comparison', 'शाखाओं की तुलना'), say('Your branches side by side', 'आपकी शाखाएँ साथ-साथ')],
  reconciliation: [say('Count differences', 'गिनती का फ़र्क'), say('Counted against the system', 'गिनती और सिस्टम का फ़र्क')],
});

export function ReportsPage({ salonId }: { salonId: string | null }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const [key, setKey] = useState<InventoryReportKey>('valuation');
  const [range, setRange] = useState<'7' | '30' | '90' | 'own'>('30');
  const [own, setOwn] = useState({ from: '', to: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = titles(say);
  // The shop's calendar, not the phone's: the server counts days the same way.
  const zone = (inv.branches.find((b) => b.id === salonId) ?? inv.branches[0])?.timezone || 'Asia/Kolkata';
  const from = range === 'own' ? readDay(own.from) ?? null : todayInZone(zone, new Date(Date.now() - (Number(range) - 1) * 86400000));
  const to = range === 'own' ? readDay(own.to) ?? null : todayInZone(zone);
  const query = { salonId, from, to };
  const data = useLoaded<InventoryTableReportDto>(allPath(`${P.reports}/${key}`, query));
  const cell = (c: ReportColumn, v: string | number | null, currency: string | null) => v === null || v === undefined || v === '' ? '—' : c.type === 'money' ? money(v, currency) : c.type === 'percent' ? `${v}%` : c.type === 'date' ? dayText(String(v), locale) : c.type === 'code' ? wordFor(String(v), hi) : c.type === 'number' ? Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }) : String(v);
  const save = async (format: 'xlsx' | 'pdf') => {
    setBusy(format); setError(null);
    try { await shareDownload(allPath(`${P.reports}/${key}/${P.export}`, { ...query, format, language: hi ? 'hi' : 'en' }), `fastque-${key}.${format}`, format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }
    catch (e) { setError((e as Error).message === 'SHARE_UNAVAILABLE' ? say('This phone cannot share files.', 'यह फ़ोन फ़ाइल शेयर नहीं कर सकता।') : problemText(e, say)); } finally { setBusy(null); }
  };
  const notes = { UNKNOWN_COST: say('Products without a cost are not fully counted.', 'जिनकी लागत पता नहीं, वे पूरे नहीं गिने गए।'), INSUFFICIENT_DATA: say('Insufficient data: some figures need more history.', 'जानकारी कम है: कुछ आँकड़ों के लिए और इतिहास चाहिए।'), NO_SERVICE_PRICE: say('Some visits had no price, so their profit is not shown.', 'कुछ विज़िट का दाम नहीं था, इसलिए उनका मुनाफ़ा नहीं दिखा।'), CURRENT_STOCK: say('Shows stock as it is now, whatever the dates.', 'यह अभी का स्टॉक दिखाता है, तारीख़ें चाहे जो हों।'), MARKETPLACE_INCLUDED: say('Includes online orders collected from the shop.', 'दुकान से लिए गए ऑनलाइन ऑर्डर भी शामिल हैं।') };
  return (
    <View style={s.gap}>
      <BranchPicker all />
      <SelectField label={say('Report', 'रिपोर्ट')} value={key} options={INVENTORY_REPORT_KEYS.filter((k) => k !== 'branches' || inv.branches.length > 1).map((k) => ({ id: k, label: names[k][0], note: names[k][1] }))} onChange={(k) => k && setKey(k as InventoryReportKey)} />
      <Choices value={range} onChange={setRange} items={[{ id: '7', label: say('7 days', '7 दिन') }, { id: '30', label: say('30 days', '30 दिन') }, { id: '90', label: say('90 days', '90 दिन') }, { id: 'own', label: say('My dates', 'अपनी तारीख़ें') }]} />
      {range === 'own' ? <View style={[s.row, { alignItems: 'flex-start' }]}><View style={s.flex}><DateField label={say('From', 'कब से')} value={own.from} onChange={(v) => setOwn((o) => ({ ...o, from: v }))} /></View><View style={s.flex}><DateField label={say('To', 'कब तक')} value={own.to} onChange={(v) => setOwn((o) => ({ ...o, to: v }))} /></View></View> : null}
      <View style={s.row}>
        <Btn icon="receipt" title="Excel" label={say('Export to Excel', 'Excel में निकालें')} loading={busy === 'xlsx'} disabled={!!busy || !data.data} onPress={() => void save('xlsx')} style={s.flex} />
        <Btn icon="receipt" title="PDF" label={say('Export to PDF', 'PDF में निकालें')} loading={busy === 'pdf'} disabled={!!busy || !data.data} onPress={() => void save('pdf')} style={s.flex} />
      </View>
      {hi ? <Text style={s.small}>{say('The PDF is in English.', 'PDF अंग्रेज़ी में बनता है। हिंदी के लिए Excel लें।')}</Text> : null}
      {error ? <Notice tone="critical" text={error} /> : null}
      <Loadable of={data}>
        {(d) => {
          const [head, ...rest] = d.columns;
          const label = (c: ReportColumn) => (hi ? hiText(c.labelHi) : c.label);
          return (
            <View style={s.gap}>
              <Text style={s.small}>{`${dayText(d.from, locale)} – ${dayText(d.to, locale)}`}</Text>
              {d.notes.map((n) => <Text key={n} style={s.small}>{notes[n]}</Text>)}
              {d.totals ? <DashCard><CardTitle icon="chart" title={say('Total', 'कुल')} />{rest.filter((c) => d.totals![c.key] !== null && d.totals![c.key] !== undefined).map((c) => <Line key={c.key} strong label={label(c)} value={cell(c, d.totals![c.key], d.currency)} />)}</DashCard> : null}
              {d.rows.length === 0 ? <Notice text={say('Insufficient data for these dates.', 'इन तारीख़ों के लिए जानकारी नहीं है।')} /> : null}
              {d.rows.slice(0, 100).map((r, i) => (
                <View key={i} style={s.card}>
                  <Text style={s.bodyBold}>{cell(head, r[head.key], d.currency)}</Text>
                  {rest.filter((c) => r[c.key] !== null && r[c.key] !== undefined && r[c.key] !== '').map((c) => <Line key={c.key} label={label(c)} value={cell(c, r[c.key], d.currency)} />)}
                </View>
              ))}
              {d.rows.length > 100 ? <Notice text={`${say('Showing 100 of', 'दिख रहे हैं 100, कुल')} ${d.rows.length}. ${say('Export to see all.', 'सब देखने के लिए निकालें।')}`} /> : null}
            </View>
          );
        }}
      </Loadable>
      {salonId ? <Btn icon="chart" title={say('Charts', 'चार्ट')} onPress={() => inv.go({ page: 'charts', salonId })} /> : null}
    </View>
  );
}

/** What to buy, how many services the shelf can still serve, and the detailed forecast with its settings. */
export function PredictionsPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say } = useInvText();
  const data = useLoaded<ReplenishmentDto>(invPath(salonId, P.replenishment));
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Loadable of={data}>
        {(d) => (
          <>
            <SmartList items={d.items} currency={inv.branches.find((b) => b.id === salonId)?.currency ?? null} limit={100} />
            <DashCard>
              <CardTitle icon="scissors" title={say('Services your stock can cover', 'इस स्टॉक से कितनी सेवाएँ')} />
              {d.capacity.length ? d.capacity.map((c) => (
                <View key={c.serviceId} style={s.item}>
                  <View style={s.flex}><Text style={s.body}>{c.serviceName}</Text><Text style={s.small}>{[c.limitedBy ? `${say('limited by', 'सीमा')}: ${c.limitedBy}` : null, `${c.bookedNext14Days} ${say('booked in 14 days', '14 दिन में बुक')}`].filter(Boolean).join(' · ')}</Text></View>
                  <Text style={s.bodyBold}>{c.possible === null ? say('Not known', 'पता नहीं') : String(c.possible)}</Text>
                </View>
              )) : <Text style={s.muted}>{say('Add service recipes to see this.', 'यह देखने के लिए सेवा रेसिपी जोड़ें।')}</Text>}
              {d.capacity.some((c) => c.possible === null) ? <Text style={s.small}>{say('“Not known”: choose a usual product for every line of that recipe.', '“पता नहीं”: उस रेसिपी की हर लाइन में आम उत्पाद चुनें।')}</Text> : null}
            </DashCard>
          </>
        )}
      </Loadable>
      <Fold title={say('Detailed forecast, alerts and settings', 'पूरा अनुमान, सूचना और सेटिंग')}><PredictionsPanel salonId={salonId} /></Fold>
    </View>
  );
}
