import { useState } from 'react';
import { Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, type InventoryUnit, type RetailSaleDto, type RetailSalePageDto } from '@barbercue/shared';
import { invPath, money, post, qtyText, readNumber, timeText, unitName, useLoaded, useSaver } from '../../../lib/inventory-suite';
import { DetailSheet } from '../dashboard/parts';
import { ProductPicker } from './ProductPicker';
import { payWords } from './Purchases';
import { BranchPicker, Btn, Choices, Empty, Field, Line, Loadable, Notice, NumberField, SelectField, useInv, useInvStyles, useInvText } from './ui';

/** Counter sales. A sale takes the stock when it is saved; a return brings back only what is fit to sell again. */
export function SalesPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const [offset, setOffset] = useState(0);
  const data = useLoaded<RetailSalePageDto>(`${invPath(salonId, P.retailSales)}?offset=${offset}&limit=30`);
  const [selling, setSelling] = useState(false);
  const [back, setBack] = useState<RetailSaleDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const currency = inv.branches.find((b) => b.id === salonId)?.currency ?? null;
  const done = (text: string) => { setSelling(false); setBack(null); setMessage(text); void data.reload(); };
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Btn kind="primary" icon="cart" title={say('Sell products', 'उत्पाद बेचें')} onPress={() => setSelling(true)} testID="sale-new" />
      {message ? <Notice tone="good" text={message} /> : null}
      <Loadable of={data} empty={{ when: (d) => !d.items.length && !offset, text: say('No counter sales yet.', 'अभी कोई बिक्री नहीं।') }}>
        {(d) => (
          <>
            {d.items.map((x) => (
              <View key={x.id} style={s.card}>
                <View style={s.between}><Text style={[s.bodyBold, s.flex]} numberOfLines={1}>{x.customerName || `${say('Sale', 'बिक्री')} #${x.number}`}</Text><Text style={s.bodyBold}>{money(x.total, currency)}</Text></View>
                <Text style={s.small}>{[`#${x.number}`, timeText(x.soldAt, locale), x.staffName, payWords(say).find((w) => w.id === x.paymentMethod)?.label].filter(Boolean).join(' · ')}</Text>
                {x.items.map((i) => <Text key={i.id} style={s.small}>{`${i.productName} · ${qtyText(i.quantity, i.unit, i.customUnitName, hi)}${Number(i.returnedQuantity) ? ` (${say('returned', 'वापस')} ${qtyText(i.returnedQuantity, i.unit, i.customUnitName, hi)})` : ''}`}</Text>)}
                {Number(x.refunded) ? <Text style={s.small}>{`${say('Refunded', 'लौटाया')}: ${money(x.refunded, currency)}`}</Text> : null}
                {x.items.some((i) => Number(i.quantity) > Number(i.returnedQuantity)) ? <Btn small title={say('Customer returned something', 'ग्राहक ने लौटाया')} onPress={() => setBack(x)} style={{ alignSelf: 'flex-start' }} /> : null}
              </View>
            ))}
            {offset || d.hasMore ? <View style={s.row}><Btn title={say('Newer', 'नए')} disabled={!offset} onPress={() => setOffset(Math.max(0, offset - 30))} style={s.flex} /><Btn title={say('Older', 'पुराने')} disabled={!d.hasMore} onPress={() => setOffset(offset + 30)} style={s.flex} /></View> : null}
          </>
        )}
      </Loadable>
      {selling ? <SellSheet salonId={salonId} currency={currency} onClose={() => setSelling(false)} onDone={() => done(say('Sale saved. Stock is updated.', 'बिक्री सेव हुई। स्टॉक घट गया।'))} /> : null}
      {back ? <BackSheet salonId={salonId} sale={back} currency={currency} onClose={() => setBack(null)} onDone={() => done(say('Return saved.', 'वापसी सेव हुई।'))} /> : null}
    </View>
  );
}

interface Line_ { productId: string; name: string; unit: InventoryUnit; customUnitName: string | null; stock: string; quantity: string; price: string }
function SellSheet({ salonId, currency, onClose, onDone }: { salonId: string; currency: string | null; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const staff = useLoaded<{ id: string; displayName: string }[]>(`dashboard/salons/${salonId}/staff`);
  const [lines, setLines] = useState<Line_[]>([]);
  const [picking, setPicking] = useState(true);
  const [f, setF] = useState({ method: 'CASH' as ReturnType<typeof payWords>[number]['id'], customer: '', staffId: null as string | null, note: '' });
  const setLine = (id: string, patch: Partial<Line_>) => setLines((all) => all.map((l) => (l.productId === id ? { ...l, ...patch } : l)));
  const total = lines.reduce((sum, l) => sum + (readNumber(l.quantity) ?? 0) * (readNumber(l.price, 2) ?? 0), 0);
  const submit = () => {
    const read = lines.map((l) => ({ l, q: readNumber(l.quantity), price: readNumber(l.price, 2) }));
    if (!read.length) return save.setError(say('Choose a product.', 'उत्पाद चुनें।'));
    if (read.some((r) => !r.q || r.price === null || r.price === undefined)) return save.setError(say('Enter quantity and price for each product.', 'हर उत्पाद की मात्रा और दाम लिखें।'));
    const short = read.find((r) => r.q! > Number(r.l.stock));
    if (short) return save.setError(`${short.l.name}: ${say('only', 'सिर्फ़')} ${qtyText(short.l.stock, short.l.unit, short.l.customUnitName, hi)} ${say('in stock.', 'स्टॉक में है।')}`);
    void save.run((h) => post(invPath(salonId, P.retailSales), { lines: read.map((r) => ({ productId: r.l.productId, quantity: r.q, unitPrice: r.price })), paymentMethod: f.method, customerName: f.customer.trim() || null, staffId: f.staffId, note: f.note.trim() || null }, h), onDone);
  };
  if (picking) return <ProductPicker salonId={salonId} visible retail title={say('What was sold?', 'क्या बेचा?')} onClose={() => (lines.length ? setPicking(false) : onClose())} onPick={(r) => { setPicking(false); setLines((all) => (all.some((l) => l.productId === r.id) ? all : [...all, { productId: r.id, name: r.name, unit: r.unit, customUnitName: r.customUnitName, stock: r.usableStock, quantity: '1', price: r.sellingPrice ? String(Number(r.sellingPrice)) : '' }])); }} />;
  return (
    <DetailSheet visible title={say('Sell products', 'उत्पाद बेचें')} onClose={onClose} footer={<Btn kind="primary" testID="sale-save" title={`${say('Save sale', 'बिक्री सेव करें')} · ${money(total, currency)}`} loading={save.busy} onPress={submit} />}>
      {lines.map((l) => (
        <View key={l.productId} style={s.card}>
          <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{l.name}</Text><Btn small icon="trash" title={say('Remove', 'हटाएँ')} label={`${say('Remove', 'हटाएँ')} ${l.name}`} onPress={() => setLines((all) => all.filter((x) => x.productId !== l.productId))} /></View>
          <View style={[s.row, { alignItems: 'flex-start' }]}>
            <View style={s.flex}><NumberField testID="sale-quantity" label={unitName(l.unit, l.customUnitName, hi)} value={l.quantity} onChange={(quantity) => setLine(l.productId, { quantity })} hint={`${say('in stock', 'स्टॉक')} ${qtyText(l.stock, l.unit, l.customUnitName, hi)}`} /></View>
            <View style={s.flex}><NumberField testID="sale-price" label={say('Price of one', 'एक का दाम')} value={l.price} onChange={(price) => setLine(l.productId, { price })} /></View>
          </View>
        </View>
      ))}
      <Btn icon="plus" title={say('Another product', 'एक और उत्पाद')} onPress={() => setPicking(true)} />
      <Choices label={say('Paid by', 'भुगतान')} value={f.method} onChange={(method) => setF((v) => ({ ...v, method }))} items={payWords(say)} />
      <SelectField label={say('Sold by', 'किसने बेचा')} value={f.staffId} none={say('Not chosen', 'नहीं चुना')} options={(Array.isArray(staff.data) ? staff.data : []).map((x) => ({ id: x.id, label: x.displayName }))} onChange={(staffId) => setF((v) => ({ ...v, staffId }))} />
      <Field label={say('Customer name (optional)', 'ग्राहक का नाम (ज़रूरी नहीं)')} value={f.customer} onChange={(customer) => setF((v) => ({ ...v, customer }))} max={120} />
      <Text style={s.small}>{say('This records the sale and takes the stock. Take the payment as you usually do.', 'यह बिक्री लिखता है और स्टॉक घटाता है। भुगतान हमेशा की तरह लें।')}</Text>
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

function BackSheet({ salonId, sale, currency, onClose, onDone }: { salonId: string; sale: RetailSaleDto; currency: string | null; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const items = sale.items.filter((i) => Number(i.quantity) > Number(i.returnedQuantity));
  const [q, setQ] = useState<Record<string, string>>({});
  const [shelf, setShelf] = useState<Record<string, 'yes' | 'no' | undefined>>({});
  const [refund, setRefund] = useState('');
  const [reason, setReason] = useState('');
  const worth = items.reduce((sum, i) => sum + (readNumber(q[i.id] ?? '') ?? 0) * Number(i.unitPrice), 0);
  const submit = () => {
    const lines = items.map((i) => ({ i, n: readNumber(q[i.id] ?? '') }));
    if (lines.some((l) => l.n === undefined)) return save.setError(say('Check the quantities.', 'मात्रा देख लें।'));
    const got = lines.filter((l) => l.n);
    if (!got.length) return save.setError(say('Enter what came back.', 'क्या वापस आया, यह लिखें।'));
    if (got.some((l) => !shelf[l.i.id])) return save.setError(say('Say for each product if it can be sold again.', 'हर उत्पाद के लिए बताएँ कि दोबारा बिक सकता है या नहीं।'));
    const money_ = refund.trim() ? readNumber(refund, 2) : 0;
    if (money_ === undefined || money_ === null) return save.setError(say('Check the refund amount.', 'लौटाई रकम देख लें।'));
    if (reason.trim().length < 3) return save.setError(say('Write a short reason.', 'छोटी सी वजह लिखें।'));
    void save.run((h) => post(invPath(salonId, P.retailSales, sale.id, P.returns), { lines: got.map((l) => ({ itemId: l.i.id, quantity: l.n, restock: shelf[l.i.id] === 'yes' })), refundAmount: money_, reason: reason.trim() }, h), onDone);
  };
  return (
    <DetailSheet visible title={`${say('Return', 'वापसी')} · #${sale.number}`} onClose={onClose} footer={<Btn kind="primary" title={say('Save return', 'वापसी सेव करें')} loading={save.busy} onPress={submit} />}>
      {items.map((i) => (
        <View key={i.id} style={s.card}>
          <NumberField label={`${i.productName} (${unitName(i.unit, i.customUnitName, hi)})`} hint={`${say('up to', 'ज़्यादा से ज़्यादा')} ${qtyText(Number(i.quantity) - Number(i.returnedQuantity), i.unit, i.customUnitName, hi)}`} value={q[i.id] ?? ''} onChange={(v) => setQ((x) => ({ ...x, [i.id]: v }))} />
          {q[i.id] ? <Choices value={shelf[i.id] ?? null} onChange={(v) => setShelf((x) => ({ ...x, [i.id]: v }))} items={[{ id: 'yes', label: say('Sealed, back on shelf', 'बंद है, वापस रखें') }, { id: 'no', label: say('Opened or damaged', 'खुला या ख़राब') }]} /> : null}
        </View>
      ))}
      <NumberField label={say('Money given back', 'कितना पैसा लौटाया')} value={refund} onChange={setRefund} hint={worth ? `${say('They paid', 'उन्होंने दिया था')} ${money(worth, currency)}` : undefined} />
      <Field required label={say('Reason', 'वजह')} value={reason} onChange={setReason} max={300} />
      <Line label={say('Opened or damaged items stay out of stock', 'खुला या ख़राब सामान स्टॉक में नहीं जुड़ता')} value="" />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}
