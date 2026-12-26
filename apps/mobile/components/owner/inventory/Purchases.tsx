import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, orderMessage, stockUnitsFrom, type CreatePurchaseInput, type DuplicateCandidateDto, type InventoryProductDto, type InventoryUnit, type InvoiceDraftDto, type PurchaseDto, type PurchaseListDto } from '@barbercue/shared';
import { apiFetch, apiUploadImage } from '../../../lib/api';
import { canPickPdf, pickPdf } from '../../../lib/document-picker';
import { dayText, invPath, money, post, problemText, qtyText, readDay, readNumber, shareDownload, unitName, useLoaded, useSaver } from '../../../lib/inventory-suite';
import { useInventoryLookups } from '../../../lib/use-inventory-lookups';
import { whatsappLink } from '../../../lib/whatsapp';
import type { Say } from '../../../lib/owner-dashboard';
import { CardTitle, DashCard, DetailSheet } from '../dashboard/parts';
import { ProductPicker } from './ProductPicker';
import { BranchPicker, Btn, Choices, DateField, Empty, Field, FilterChips, Fold, Line, Loadable, Notice, NumberField, SelectField, Tag, useInv, useInvStyles, useInvText } from './ui';

export const statusWord = (s: string, say: Say): string => ({ DRAFT: say('Draft', 'ड्राफ़्ट'), ORDERED: say('Ordered', 'ऑर्डर किया'), PARTIALLY_RECEIVED: say('Partly received', 'कुछ आया'), RECEIVED: say('Received', 'आ गया'), CANCELLED: say('Cancelled', 'रद्द'), DISPATCHED: say('On the way', 'रास्ते में'), SUBMITTED: say('Waiting for approval', 'मंज़ूरी बाकी'), APPROVED: say('Applied', 'लागू हुआ') })[s] ?? s;
export const statusTone = (s: string) => (s === 'RECEIVED' || s === 'APPROVED' ? 'good' as const : s === 'CANCELLED' ? 'critical' as const : 'warning' as const);
export const payWords = (say: Say) => [{ id: 'CASH' as const, label: say('Cash', 'नकद') }, { id: 'UPI' as const, label: 'UPI' }, { id: 'CARD' as const, label: say('Card', 'कार्ड') }, { id: 'BANK' as const, label: say('Bank', 'बैंक') }, { id: 'CHEQUE' as const, label: say('Cheque', 'चेक') }, { id: 'OTHER' as const, label: say('Other', 'अन्य') }];
const n0 = (v: string | null | undefined) => (v ? String(Number(v)) : '');

export function PurchasesPage({ salonId, filter: first }: { salonId: string; filter?: 'OPEN' | 'UNPAID' }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, locale } = useInvText();
  const [filter, setFilter] = useState<'ALL' | 'OPEN' | 'UNPAID' | 'RECEIVED' | 'DRAFT'>(first ?? 'ALL');
  const [offset, setOffset] = useState(0);
  const currency = inv.branches.find((b) => b.id === salonId)?.currency ?? null;
  const q = new URLSearchParams({ offset: String(offset), limit: '30', ...(filter === 'ALL' ? {} : { status: filter }) });
  const data = useLoaded<PurchaseListDto>(`${invPath(salonId, P.purchases)}?${q}`);
  return (
    <View style={s.gap}>
      <BranchPicker />
      <View style={s.row}>
        <Btn kind="primary" icon="plus" title={say('New order', 'नया ऑर्डर')} onPress={() => inv.go({ page: 'purchase-new', salonId })} style={s.flex} testID="purchase-new" />
        <Btn icon="receipt" title={say('Stock from a bill', 'बिल से स्टॉक')} onPress={() => inv.go({ page: 'invoice', salonId })} style={s.flex} />
      </View>
      <FilterChips value={filter} onChange={(f) => { setFilter(f); setOffset(0); }} items={[{ id: 'ALL', label: say('All', 'सभी') }, { id: 'OPEN', label: say('To receive', 'आना बाकी') }, { id: 'UNPAID', label: say('To pay', 'भुगतान बाकी') }, { id: 'RECEIVED', label: say('Received', 'आ गया') }, { id: 'DRAFT', label: say('Drafts', 'ड्राफ़्ट') }]} />
      <Loadable of={data}>
        {(d) => (
          <>
            {Number(d.outstanding) > 0 ? <Notice tone="warning" text={`${say('Owed to suppliers', 'सप्लायर का बाकी')}: ${money(d.outstanding, currency)} (${d.unpaidCount})`} /> : null}
            {d.items.length === 0 ? <Empty text={say('No purchases here yet.', 'यहाँ अभी कोई ख़रीद नहीं।')} /> : null}
            {d.items.map((p) => (
              <Pressable key={p.id} accessibilityRole="button" onPress={() => inv.go({ page: 'purchase', purchaseId: p.id, salonId })} style={({ pressed }) => [s.card, pressed && s.pressed]}>
                <View style={s.between}><Text style={[s.bodyBold, s.flex]} numberOfLines={1}>{p.supplier?.name ?? say('No supplier', 'सप्लायर नहीं')}</Text><Text style={s.bodyBold}>{money(p.total, currency)}</Text></View>
                <Text style={s.small}>{[`#${p.number}`, p.invoiceNumber, dayText(p.invoiceDate ?? p.createdAt, locale), `${p.items.length} ${say(p.items.length === 1 ? 'product' : 'products', 'उत्पाद')}`].filter(Boolean).join(' · ')}</Text>
                <View style={s.wrap}><Tag tone={statusTone(p.status)} text={statusWord(p.status, say)} />{Number(p.outstanding) > 0 ? <Tag tone={p.overdue ? 'critical' : 'warning'} text={`${p.overdue ? say('Overdue', 'समय निकल गया') : say('To pay', 'बाकी')} ${money(p.outstanding, currency)}`} /> : null}</View>
              </Pressable>
            ))}
            {offset || d.hasMore ? <View style={s.row}><Btn title={say('Newer', 'नए')} disabled={!offset} onPress={() => setOffset(Math.max(0, offset - 30))} style={s.flex} /><Btn title={say('Older', 'पुराने')} disabled={!d.hasMore} onPress={() => setOffset(offset + 30)} style={s.flex} /></View> : null}
          </>
        )}
      </Loadable>
    </View>
  );
}

export function PurchasePage({ salonId, purchaseId }: { salonId: string; purchaseId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const path = invPath(salonId, P.purchases, purchaseId);
  const data = useLoaded<PurchaseDto>(path);
  const save = useSaver(say);
  const [sheet, setSheet] = useState<'receive' | 'pay' | 'return' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const branch = inv.branches.find((b) => b.id === salonId);
  const currency = branch?.currency ?? null;
  const done = (text: string) => { setSheet(null); setMessage(text); void data.reload(); };
  const simple = (step: string, text: string) => void save.run((h) => post(`${path}/${step}`, undefined, h), () => done(text));
  const attach = () => void save.run(async () => {
    const image = async () => { const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 }); const a = r.canceled ? null : r.assets[0]; return a ? { uri: a.uri, name: a.fileName ?? 'bill.jpg', type: a.mimeType ?? 'image/jpeg' } : null; };
    const kind = canPickPdf() ? await new Promise<'photo' | 'pdf' | null>((ok) => Alert.alert(say('Attach the bill', 'बिल जोड़ें'), undefined, [{ text: say('Photo', 'फ़ोटो'), onPress: () => ok('photo') }, { text: 'PDF', onPress: () => ok('pdf') }, { text: say('Cancel', 'रद्द करें'), style: 'cancel', onPress: () => ok(null) }], { cancelable: true, onDismiss: () => ok(null) })) : 'photo';
    const file = kind === 'pdf' ? await pickPdf() : kind === 'photo' ? await image() : null;
    if (!file) return false;
    await apiUploadImage(`${path}/${P.attachments}`, file, {}, 'file');
    return true;
  }, (ok) => { if (ok) done(say('Bill attached.', 'बिल जुड़ गया।')); });
  return (
    <Loadable of={data}>
      {(p) => {
        const open = p.status === 'ORDERED' || p.status === 'PARTIALLY_RECEIVED';
        const arrived = p.items.some((i) => Number(i.receivedQuantity) - Number(i.returnedQuantity) > 0);
        const share = () => Alert.alert(say('Share on WhatsApp?', 'WhatsApp पर भेजें?'), `${p.supplier?.name ?? say('You choose who gets it', 'किसे भेजना है, आप चुनेंगे')}. ${say('WhatsApp opens with the order typed in. You press send.', 'WhatsApp में ऑर्डर लिखा खुलेगा। भेजना आप दबाएँगे।')}`, [{ text: say('Cancel', 'रद्द करें'), style: 'cancel' }, { text: say('Open WhatsApp', 'WhatsApp खोलें'), onPress: () => void Linking.openURL(whatsappLink(orderMessage(branch?.name ?? '', p.items.map((i) => ({ name: i.productName, quantity: n0(i.purchaseQuantity), unit: i.purchaseUnitName ?? unitName(i.unit, i.customUnitName, false) })), p.number), p.supplier?.phone)).catch(() => save.setError(say('WhatsApp could not be opened.', 'WhatsApp नहीं खुला।'))) }]);
        const cancel = () => Alert.alert(say('Cancel this order?', 'यह ऑर्डर रद्द करें?'), say('It stays in your list as cancelled.', 'यह सूची में रद्द के रूप में रहेगा।'), [{ text: say('Keep it', 'रहने दें'), style: 'cancel' }, { text: say('Cancel order', 'ऑर्डर रद्द करें'), style: 'destructive', onPress: () => simple(P.cancel, say('Order cancelled.', 'ऑर्डर रद्द हुआ।')) }]);
        return (
          <View style={s.gap}>
            <View style={s.between}><Text style={[s.h2, s.flex]}>{p.supplier?.name ?? say('No supplier', 'सप्लायर नहीं')}</Text><Tag tone={statusTone(p.status)} text={statusWord(p.status, say)} /></View>
            <Text style={s.small}>{[`#${p.number}`, p.invoiceNumber ? `${say('Invoice', 'बिल')} ${p.invoiceNumber}` : null, dayText(p.invoiceDate ?? p.createdAt, locale), p.expectedOn && open ? `${say('expected', 'आना है')} ${dayText(p.expectedOn, locale)}` : null].filter(Boolean).join(' · ')}</Text>
            {message ? <Notice tone="good" text={message} /> : null}
            {save.error ? <Notice tone="critical" text={save.error} /> : null}
            <DashCard>
              <CardTitle icon="box" title={say('Products', 'उत्पाद')} />
              {p.items.map((i) => (
                <View key={i.id} style={s.item}>
                  <View style={s.flex}>
                    <Text style={s.body}>{i.productName}</Text>
                    <Text style={s.small}>{`${n0(i.purchaseQuantity)}${i.purchaseUnitName ? ` ${i.purchaseUnitName} × ${n0(i.unitsPerPurchaseUnit)}` : ''} = ${qtyText(i.quantity, i.unit, i.customUnitName, hi)}${i.unitCost ? ` · ${money(i.unitCost, currency)} ${say('each', 'एक का')}` : ` · ${say('price not known', 'दाम पता नहीं')}`}`}</Text>
                    <Text style={s.small}>{[`${say('received', 'आया')} ${qtyText(i.receivedQuantity, i.unit, i.customUnitName, hi)}`, Number(i.returnedQuantity) > 0 ? `${say('returned', 'वापस')} ${qtyText(i.returnedQuantity, i.unit, i.customUnitName, hi)}` : null, i.batchNumber ? `${say('Batch', 'बैच')} ${i.batchNumber}` : null, i.expiryDate ? `${say('Exp', 'एक्स.')} ${dayText(i.expiryDate, locale)}` : null].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={s.bodyBold}>{money(i.lineTotal, currency)}</Text>
                </View>
              ))}
              <Line label={say('Goods', 'सामान')} value={money(p.subtotal, currency)} />
              {Number(p.gstAmount) ? <Line label={p.gstInCost ? say('GST (part of cost)', 'GST (लागत में शामिल)') : say('GST (claimed back)', 'GST (वापस लिया जाएगा)')} value={money(p.gstAmount, currency)} /> : null}
              {Number(p.discountAmount) ? <Line label={say('Discount', 'छूट')} value={`− ${money(p.discountAmount, currency)}`} /> : null}
              {Number(p.otherCharges) ? <Line label={say('Delivery and other', 'डिलीवरी और अन्य')} value={money(p.otherCharges, currency)} /> : null}
              <Line strong label={say('Total', 'कुल')} value={money(p.total, currency)} />
              {Number(p.returned) ? <Line label={say('Returned', 'वापस')} value={`− ${money(p.returned, currency)}`} /> : null}
              <Line label={say('Paid', 'दिया')} value={money(p.paid, currency)} />
              <Line strong label={say('Still to pay', 'बाकी')} value={money(p.outstanding, currency)} />
              {p.dueOn ? <Line label={say('Pay by', 'कब तक देना है')} value={dayText(p.dueOn, locale)} /> : null}
              {p.notes ? <Text style={s.small}>{p.notes}</Text> : null}
            </DashCard>
            {open ? <Btn kind="primary" icon="check" title={say('Receive stock', 'स्टॉक लें')} onPress={() => setSheet('receive')} testID="purchase-receive" /> : null}
            {p.status === 'DRAFT' ? <Btn kind="primary" icon="check" title={say('Mark as ordered', 'ऑर्डर हो गया')} loading={save.busy} onPress={() => simple(P.order, say('Marked as ordered.', 'ऑर्डर दर्ज हुआ।'))} /> : null}
            {Number(p.outstanding) > 0 ? <Btn kind={open ? 'outline' : 'primary'} icon="rupee" title={say('Record payment', 'भुगतान लिखें')} onPress={() => setSheet('pay')} testID="purchase-pay" /> : null}
            <View style={s.grid}>
              {p.status !== 'CANCELLED' ? <Btn icon="open" title="WhatsApp" onPress={share} style={s.half} /> : null}
              <Btn icon="photo" title={say('Attach bill', 'बिल जोड़ें')} loading={save.busy} onPress={attach} style={s.half} />
              {arrived ? <Btn icon="returning" title={say('Return items', 'सामान लौटाएँ')} onPress={() => setSheet('return')} style={s.half} /> : null}
              {p.status === 'DRAFT' || p.status === 'ORDERED' ? <Btn kind="danger" icon="cancel" title={say('Cancel order', 'ऑर्डर रद्द करें')} onPress={cancel} style={s.half} /> : null}
            </View>
            {p.payments.length || p.returns.length || p.receipts.length || p.attachments.length ? (
              <DashCard>
                <CardTitle icon="returning" title={say('History', 'इतिहास')} />
                {p.receipts.map((r) => <Line key={r.id} label={`${say('Received', 'आया')}${r.note ? ` · ${r.note}` : ''}`} value={dayText(r.receivedAt, locale)} />)}
                {p.payments.map((r) => <Line key={r.id} label={`${say('Paid', 'दिया')} ${dayText(r.paidOn, locale)} · ${payWords(say).find((w) => w.id === r.method)?.label ?? r.method}${r.reference ? ` · ${r.reference}` : ''}`} value={money(r.amount, currency)} />)}
                {p.returns.map((r) => <Line key={r.id} label={`${say('Returned', 'वापस')} ${dayText(r.returnedAt, locale)} · ${r.reason}`} value={money(r.creditAmount, currency)} />)}
                {p.attachments.map((a) => <View key={a.id} style={s.item}><Text style={[s.body, s.flex]} numberOfLines={1}>{a.fileName}</Text><Btn small title={say('Open', 'खोलें')} label={`${say('Open', 'खोलें')} ${a.fileName}`} onPress={() => void save.run(() => shareDownload(`${path}/${P.attachments}/${a.id}`, a.fileName, a.mimeType))} /></View>)}
              </DashCard>
            ) : null}
            {sheet === 'receive' ? <ReceiveSheet p={p} path={path} onClose={() => setSheet(null)} onDone={() => done(say('Stock received.', 'स्टॉक आ गया।'))} /> : null}
            {sheet === 'pay' ? <PaySheet p={p} path={path} currency={currency} onClose={() => setSheet(null)} onDone={() => done(say('Payment saved.', 'भुगतान सेव हुआ।'))} /> : null}
            {sheet === 'return' ? <ReturnSheet p={p} path={path} onClose={() => setSheet(null)} onDone={() => done(say('Return saved. Stock is reduced.', 'वापसी सेव हुई। स्टॉक घटा।'))} /> : null}
          </View>
        );
      }}
    </Loadable>
  );
}

function ReceiveSheet({ p, path, onClose, onDone }: { p: PurchaseDto; path: string; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const due = p.items.filter((i) => Number(i.quantity) > Number(i.receivedQuantity));
  const [f, setF] = useState(() => Object.fromEntries(due.map((i) => [i.id, { quantity: String(Math.round((Number(i.quantity) - Number(i.receivedQuantity)) * 1000) / 1000), batch: i.batchNumber ?? '', expiry: i.expiryDate ? i.expiryDate.split('-').reverse().join('/') : '' }])));
  const [note, setNote] = useState('');
  const set = (id: string, patch: Partial<(typeof f)[string]>) => setF((v) => ({ ...v, [id]: { ...v[id], ...patch } }));
  const submit = () => {
    const lines = due.map((i) => ({ i, n: readNumber(f[i.id].quantity), expiry: readDay(f[i.id].expiry) }));
    if (lines.some((l) => l.n === undefined || l.expiry === undefined)) return save.setError(say('Check the quantities and dates.', 'मात्रा और तारीख़ें देख लें।'));
    const got = lines.filter((l) => l.n);
    if (!got.length) return save.setError(say('Enter what arrived.', 'क्या आया, यह लिखें।'));
    void save.run((h) => post(`${path}/${P.receive}`, { lines: got.map((l) => ({ itemId: l.i.id, quantity: l.n, batchNumber: f[l.i.id].batch.trim() || null, expiryDate: l.expiry })), note: note.trim() || null }, h), onDone);
  };
  return (
    <DetailSheet visible title={say('What arrived', 'क्या आया')} onClose={onClose} footer={<Btn kind="primary" testID="receive-save" title={say('Add to stock', 'स्टॉक में जोड़ें')} loading={save.busy} onPress={submit} />}>
      <Text style={s.muted}>{say('Change a quantity if some is still to come. Put 0 for what did not arrive.', 'कुछ आना बाकी है तो मात्रा बदलें। जो नहीं आया उसमें 0 लिखें।')}</Text>
      {due.map((i) => (
        <View key={i.id} style={s.card}>
          <Text style={s.bodyBold}>{i.productName}</Text>
          <NumberField testID={`receive-${i.id}`} label={`${say('Arrived', 'आया')} (${unitName(i.unit, i.customUnitName, hi)})`} value={f[i.id].quantity} onChange={(quantity) => set(i.id, { quantity })} />
          <View style={[s.row, { alignItems: 'flex-start' }]}><View style={s.flex}><Field label={say('Batch', 'बैच')} value={f[i.id].batch} onChange={(batch) => set(i.id, { batch })} max={60} /></View><View style={s.flex}><DateField label={say('Expiry', 'एक्सपायरी')} value={f[i.id].expiry} onChange={(expiry) => set(i.id, { expiry })} /></View></View>
        </View>
      ))}
      <Field label={say('Note', 'नोट')} value={note} onChange={setNote} max={300} />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

function PaySheet({ p, path, currency, onClose, onDone }: { p: PurchaseDto; path: string; currency: string | null; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say } = useInvText();
  const save = useSaver(say);
  const [amount, setAmount] = useState(n0(p.outstanding));
  const [method, setMethod] = useState<ReturnType<typeof payWords>[number]['id']>('UPI');
  const [reference, setReference] = useState('');
  const [on, setOn] = useState('');
  const submit = () => {
    const n = readNumber(amount, 2), day = readDay(on);
    if (!n) return save.setError(say('Enter the amount.', 'रकम लिखें।'));
    if (day === undefined) return save.setError(say('Check the date.', 'तारीख़ देख लें।'));
    void save.run((h) => post(`${path}/${P.payments}`, { amount: n, method, reference: reference.trim() || null, ...(day ? { paidOn: day } : {}) }, h), onDone);
  };
  return (
    <DetailSheet visible title={say('Record payment', 'भुगतान लिखें')} onClose={onClose} footer={<Btn kind="primary" testID="pay-save" title={say('Save payment', 'भुगतान सेव करें')} loading={save.busy} onPress={submit} />}>
      <Text style={s.muted}>{`${say('Still to pay', 'बाकी')}: ${money(p.outstanding, currency)}. ${say('This only records a payment you already made. FastQue does not send money.', 'यह सिर्फ़ किया हुआ भुगतान लिखता है। FastQue पैसा नहीं भेजता।')}`}</Text>
      <NumberField testID="pay-amount" label={say('Amount', 'रकम')} value={amount} onChange={setAmount} />
      <Choices label={say('Paid by', 'कैसे दिया')} value={method} onChange={setMethod} items={payWords(say)} />
      <Field label={say('Reference', 'रेफ़रेंस')} value={reference} onChange={setReference} max={120} />
      <DateField label={say('Paid on', 'कब दिया')} value={on} onChange={setOn} hint={say('Empty = today', 'ख़ाली = आज')} />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

function ReturnSheet({ p, path, onClose, onDone }: { p: PurchaseDto; path: string; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const [q, setQ] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const left = p.items.filter((i) => Number(i.receivedQuantity) > Number(i.returnedQuantity));
  const submit = () => {
    const lines = left.map((i) => ({ itemId: i.id, quantity: readNumber(q[i.id] ?? '') }));
    if (lines.some((l) => l.quantity === undefined)) return save.setError(say('Check the quantities.', 'मात्रा देख लें।'));
    if (!lines.some((l) => l.quantity)) return save.setError(say('Enter what goes back.', 'क्या लौटा रहे हैं, यह लिखें।'));
    if (reason.trim().length < 3) return save.setError(say('Write a short reason.', 'छोटी सी वजह लिखें।'));
    void save.run((h) => post(`${path}/${P.returns}`, { lines: lines.filter((l) => l.quantity), reason: reason.trim() }, h), onDone);
  };
  return (
    <DetailSheet visible title={say('Return to supplier', 'सप्लायर को लौटाएँ')} onClose={onClose} footer={<Btn kind="primary" title={say('Save return', 'वापसी सेव करें')} loading={save.busy} onPress={submit} />}>
      {left.map((i) => <NumberField key={i.id} label={`${i.productName} (${unitName(i.unit, i.customUnitName, hi)})`} hint={`${say('up to', 'ज़्यादा से ज़्यादा')} ${qtyText(Number(i.receivedQuantity) - Number(i.returnedQuantity), i.unit, i.customUnitName, hi)}`} value={q[i.id] ?? ''} onChange={(v) => setQ((x) => ({ ...x, [i.id]: v }))} />)}
      <Field required label={say('Reason', 'वजह')} value={reason} onChange={setReason} max={300} />
      <Text style={s.small}>{say('The amount is taken off what you owe.', 'यह रकम आपके बाकी से घट जाएगी।')}</Text>
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

// ---------- New order or bill ----------

interface FormLine { key: number; productId: string | null; name: string; unit: InventoryUnit; customUnitName: string | null; quantity: string; packName: string; perPack: string; price: string; gst: string; discount: string; batch: string; expiry: string; /** From a bill photo: what it said, still to be matched to a product. */ printed: string | null; checked: boolean }
let lineKey = 0;
const blank = (over: Partial<FormLine>): FormLine => ({ key: ++lineKey, productId: null, name: '', unit: 'EACH', customUnitName: null, quantity: '', packName: '', perPack: '', price: '', gst: '', discount: '', batch: '', expiry: '', printed: null, checked: true, ...over });
const fromProduct = (p: Pick<InventoryProductDto, 'id' | 'name' | 'unit'> & Partial<InventoryProductDto>): Partial<FormLine> => ({ productId: p.id, name: p.name, unit: p.unit, customUnitName: p.customUnitName ?? null, packName: p.purchaseUnitName ?? '', perPack: p.unitsPerPurchaseUnit ? n0(p.unitsPerPurchaseUnit) : '', gst: n0(p.gstRatePercent) });

export function NewPurchasePage({ salonId, lines: given, supplierId, draft, direct = false }: { salonId: string; lines?: { productId: string; quantity: string }[]; supplierId?: string | null; draft?: InvoiceDraftDto; direct?: boolean }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const adder = useSaver(say);
  const { suppliers } = useInventoryLookups(salonId);
  const currency = inv.branches.find((b) => b.id === salonId)?.currency ?? null;
  const [lines, setLines] = useState<FormLine[]>(() => (draft?.lines ?? []).map((l) => blank({ name: l.name, printed: l.name, checked: l.checked, unit: l.unit ?? 'EACH', quantity: l.quantity ? String(l.quantity) : '', price: l.unitPrice === null ? '' : String(l.unitPrice), gst: l.gstRatePercent === null ? '' : String(l.gstRatePercent), batch: l.batchNumber ?? '', expiry: l.expiryDate ?? '' })));
  const [f, setF] = useState({ supplierId: supplierId ?? null, supplierName: draft?.supplierName ?? null as string | null, invoice: draft?.invoiceNumber ?? '', date: draft?.invoiceDate ?? '', expected: '', due: '', discount: '', other: '', notes: '', gstInCost: 'yes' as 'yes' | 'no' });
  const [picking, setPicking] = useState<number | 'new' | null>(null);
  const [loading, setLoading] = useState(!!given?.length || !!draft?.lines.length);
  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  const setLine = (key: number, patch: Partial<FormLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // Suggested products are filled in from the shop's list; lines read from a bill are matched by exact name only.
  useEffect(() => {
    let on = true;
    const start = lines;
    void (async () => {
      try {
        if (given?.length) {
          const found = await Promise.all(given.map((g) => apiFetch<InventoryProductDto>(invPath(salonId, INVENTORY_PATHS.products, g.productId))));
          if (on) setLines(found.map((p, i) => { const per = Number(p.unitsPerPurchaseUnit ?? 0); const q = Number(given[i].quantity); return blank({ ...fromProduct(p), quantity: String(per ? Math.ceil(q / per) : q) }); }));
        } else if (draft?.lines.length) {
          const hits = await Promise.all(start.map((l) => apiFetch<DuplicateCandidateDto[]>(`${invPath(salonId, P.duplicates)}?${new URLSearchParams({ name: l.name.slice(0, 120) })}`).catch(() => [])));
          if (on) setLines((all) => all.map((l, i) => { const h = hits[i]?.find((x) => x.match === 'NAME'); return h && !l.productId ? { ...l, productId: h.id, name: h.name, unit: h.unit, customUnitName: h.customUnitName } : l; }));
        }
      } catch (e) { if (on) save.setError(problemText(e, say)); } finally { if (on) setLoading(false); }
    })();
    return () => { on = false; };
    // Runs once for the page it was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const createFor = (l: FormLine, name = l.printed ?? l.name) => void adder.run(
    (h) => post<{ product: InventoryProductDto }>(invPath(salonId, P.quickAdd), { name: name.slice(0, 120), unit: l.unit, usage: 'PROFESSIONAL', quantity: 0 }, h),
    (r) => { setPicking(null); setLines((all) => all.some((x) => x.key === l.key) ? all.map((x) => (x.key === l.key ? { ...x, ...fromProduct(r.product), gst: x.gst } : x)) : [...all, blank(fromProduct(r.product))]); },
  );
  const total = lines.reduce((sum, l) => { const v = (readNumber(l.quantity) ?? 0) * (readNumber(l.price, 2) ?? 0) - (readNumber(l.discount, 2) ?? 0); return sum + v * (1 + (readNumber(l.gst, 2) ?? 0) / 100); }, 0) - (readNumber(f.discount, 2) ?? 0) + (readNumber(f.other, 2) ?? 0);

  const submit = (status: CreatePurchaseInput['status']) => {
    if (!lines.length) return save.setError(say('Add at least one product.', 'कम से कम एक उत्पाद जोड़ें।'));
    if (lines.some((l) => !l.productId)) return save.setError(say('Choose a product for every line.', 'हर लाइन के लिए उत्पाद चुनें।'));
    const dates = { invoiceDate: readDay(f.date), expectedOn: readDay(f.expected), dueOn: readDay(f.due) };
    const parsed = lines.map((l) => ({ l, q: readNumber(l.quantity), per: readNumber(l.perPack), price: readNumber(l.price, 2), gst: readNumber(l.gst, 2), discount: readNumber(l.discount, 2), expiry: readDay(l.expiry) }));
    if (parsed.some((x) => !x.q)) return save.setError(say('Enter a quantity for every product.', 'हर उत्पाद की मात्रा लिखें।'));
    if (parsed.some((x) => [x.per, x.price, x.gst, x.discount, x.expiry].includes(undefined)) || Object.values(dates).includes(undefined) || readNumber(f.discount, 2) === undefined || readNumber(f.other, 2) === undefined) return save.setError(say('Check the numbers and dates.', 'संख्याएँ और तारीख़ें देख लें।'));
    void save.run(async (h) => {
      let supplier = f.supplierId;
      if (!supplier && f.supplierName) {
        const same = suppliers.find((x) => x.name.toLowerCase() === f.supplierName!.trim().toLowerCase());
        supplier = same?.id ?? (await post<{ id: string }>(invPath(salonId, INVENTORY_PATHS.suppliers), { name: f.supplierName.trim().slice(0, 120) })).id;
        set({ supplierId: supplier, supplierName: null });
      }
      const body: CreatePurchaseInput = { supplierId: supplier, status, invoiceNumber: f.invoice.trim() || null, ...dates, gstInCost: f.gstInCost === 'yes', discountAmount: readNumber(f.discount, 2) ?? 0, otherCharges: readNumber(f.other, 2) ?? 0, notes: f.notes.trim() || null,
        lines: parsed.map((x) => ({ productId: x.l.productId!, purchaseUnitName: x.l.packName.trim() || null, purchaseQuantity: x.q!, unitsPerPurchaseUnit: x.per || 1, purchaseUnitPrice: x.price ?? null, gstRatePercent: x.gst ?? 0, lineDiscount: x.discount ?? 0, batchNumber: x.l.batch.trim() || null, expiryDate: x.expiry ?? null })) };
      return post<{ purchase: PurchaseDto }>(invPath(salonId, P.purchases), body, h);
    }, (r) => inv.swap({ page: 'purchase', purchaseId: r.purchase.id, salonId }));
  };

  return (
    <View style={s.gap}>
      {given || draft ? null : <BranchPicker />}
      {draft ? <Notice tone={draft.lines.length ? 'info' : 'warning'} text={draft.lines.length ? say('Read from your bill. Check every line; nothing is saved yet.', 'आपके बिल से पढ़ा गया। हर लाइन जाँचें; अभी कुछ सेव नहीं हुआ।') : say('No product lines could be read. Add them by hand, or try a sharper photo.', 'कोई उत्पाद नहीं पढ़ा जा सका। हाथ से जोड़ें या साफ़ फ़ोटो लें।')} /> : null}
      <SelectField label={say('Supplier', 'सप्लायर')} value={f.supplierId ?? f.supplierName} none={say('No supplier', 'सप्लायर नहीं')} options={suppliers.map((x) => ({ id: x.id, label: x.name }))} onChange={(id) => set({ supplierId: id, supplierName: null })} create={(name) => set({ supplierName: name, supplierId: null })} />
      {direct ? <View style={[s.row, { alignItems: 'flex-start' }]}><View style={s.flex}><Field label={say('Invoice number', 'बिल नंबर')} value={f.invoice} onChange={(invoice) => set({ invoice })} max={60} /></View><View style={s.flex}><DateField label={say('Invoice date', 'बिल तारीख़')} value={f.date} onChange={(date) => set({ date })} /></View></View> : null}
      {loading ? <Text style={s.muted}>{say('Matching products…', 'उत्पाद मिलाए जा रहे हैं…')}</Text> : null}
      {lines.map((l) => {
        const q = readNumber(l.quantity), per = readNumber(l.perPack);
        return (
          <View key={l.key} style={s.card}>
            <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{l.productId ? l.name : `“${l.printed}”`}</Text><Btn small icon="trash" title={say('Remove', 'हटाएँ')} label={`${say('Remove', 'हटाएँ')} ${l.name}`} onPress={() => setLines((all) => all.filter((x) => x.key !== l.key))} /></View>
            {l.printed && l.productId ? <Text style={s.small}>{`${say('On the bill', 'बिल पर')}: ${l.printed}`}</Text> : null}
            {!l.checked ? <Text style={s.bad}>{say('These figures could not be confirmed against the bill. Please check them.', 'ये आँकड़े बिल से पक्के नहीं हुए। देख लें।')}</Text> : null}
            {!l.productId ? <View style={s.wrap}><Btn small kind="primary" title={say('Choose product', 'उत्पाद चुनें')} onPress={() => setPicking(l.key)} /><Btn small icon="plus" title={say('Add as new', 'नया जोड़ें')} loading={adder.busy} onPress={() => createFor(l)} /></View> : null}
            <View style={[s.row, { alignItems: 'flex-start' }]}>
              <View style={s.flex}><NumberField testID={`line-quantity-${l.key}`} label={`${say('Quantity', 'मात्रा')} (${per ? l.packName || say('packs', 'पैक') : unitName(l.unit, l.customUnitName, hi)})`} value={l.quantity} onChange={(quantity) => setLine(l.key, { quantity })} hint={per && q ? `= ${qtyText(stockUnitsFrom(q, per), l.unit, l.customUnitName, hi)}` : undefined} /></View>
              <View style={s.flex}><NumberField testID={`line-price-${l.key}`} label={say('Price of one', 'एक का दाम')} value={l.price} onChange={(price) => setLine(l.key, { price })} hint={l.price ? undefined : say('Empty = not known yet', 'ख़ाली = अभी पता नहीं')} /></View>
            </View>
            <Fold title={say('Pack, GST, discount, batch', 'पैक, GST, छूट, बैच')} note={[per ? `1 ${l.packName || say('pack', 'पैक')} = ${per}` : null, l.gst ? `GST ${l.gst}%` : null, l.batch, l.expiry].filter(Boolean).join(' · ')}>
              <Field label={say('Bought in (box, carton…)', 'किसमें आता है (डिब्बा, कार्टन…)')} value={l.packName} onChange={(packName) => setLine(l.key, { packName })} max={30} />
              <NumberField label={say('How many in one', 'एक में कितने')} value={l.perPack} onChange={(perPack) => setLine(l.key, { perPack })} suffix={unitName(l.unit, l.customUnitName, hi)} />
              <NumberField label="GST %" value={l.gst} onChange={(gst) => setLine(l.key, { gst })} />
              <NumberField label={say('Discount on this line', 'इस लाइन पर छूट')} value={l.discount} onChange={(discount) => setLine(l.key, { discount })} />
              <Field label={say('Batch number', 'बैच नंबर')} value={l.batch} onChange={(batch) => setLine(l.key, { batch })} max={60} />
              <DateField label={say('Expiry date', 'एक्सपायरी तारीख़')} value={l.expiry} onChange={(expiry) => setLine(l.key, { expiry })} />
            </Fold>
          </View>
        );
      })}
      <Btn icon="plus" title={say('Add a product', 'उत्पाद जोड़ें')} onPress={() => setPicking('new')} testID="purchase-add-line" />
      <Fold title={say('Dates, GST and charges', 'तारीख़ें, GST और ख़र्च')}>
        {direct ? null : <DateField label={say('Expected on', 'कब आएगा')} value={f.expected} onChange={(expected) => set({ expected })} />}
        <DateField label={say('Pay by', 'कब तक देना है')} value={f.due} onChange={(due) => set({ due })} />
        <Choices label={say('Do you claim GST back?', 'क्या आप GST वापस लेते हैं?')} value={f.gstInCost} onChange={(gstInCost) => set({ gstInCost })} items={[{ id: 'yes', label: say('No, count it as cost', 'नहीं, लागत में गिनें') }, { id: 'no', label: say('Yes, leave it out of cost', 'हाँ, लागत से बाहर रखें') }]} />
        <NumberField label={say('Discount on the bill', 'बिल पर छूट')} value={f.discount} onChange={(discount) => set({ discount })} />
        <NumberField label={say('Delivery and other charges', 'डिलीवरी और अन्य ख़र्च')} value={f.other} onChange={(other) => set({ other })} />
        <Field label={say('Note', 'नोट')} value={f.notes} onChange={(notes) => set({ notes })} max={500} multiline />
      </Fold>
      {lines.length ? <Line strong label={say('Total with GST (approx.)', 'GST सहित कुल (लगभग)')} value={money(Math.max(0, total), currency)} /> : null}
      {draft?.total && Math.abs(draft.total - total) > 1 ? <Notice tone="warning" text={`${say('The bill says', 'बिल पर लिखा है')} ${money(draft.total, currency)}. ${say('Check quantities, prices and GST.', 'मात्रा, दाम और GST देखें।')}`} /> : null}
      {save.error || adder.error ? <Notice tone="critical" text={(save.error ?? adder.error)!} /> : null}
      {direct
        ? <Btn kind="primary" testID="purchase-save" title={say('Save and add to stock', 'सेव करें और स्टॉक में जोड़ें')} loading={save.busy} onPress={() => submit('RECEIVED')} />
        : <><Btn kind="primary" testID="purchase-save" title={say('Save as ordered', 'ऑर्डर सेव करें')} loading={save.busy} onPress={() => submit('ORDERED')} /><Btn title={say('Save as draft', 'ड्राफ़्ट सेव करें')} disabled={save.busy} onPress={() => submit('DRAFT')} /></>}
      <ProductPicker salonId={salonId} visible={picking !== null} title={say('Choose product', 'उत्पाद चुनें')} onClose={() => setPicking(null)}
        onNew={(name) => createFor(typeof picking === 'number' ? lines.find((l) => l.key === picking)! : blank({ name }), name)}
        onPick={(r) => { const base = { productId: r.id, name: r.name, unit: r.unit, customUnitName: r.customUnitName }; const key = picking; setPicking(null); const at = typeof key === 'number' ? key : ++lineKey; if (typeof key === 'number') setLine(key, base); else setLines((all) => [...all, { ...blank(base), key: at }]); void apiFetch<InventoryProductDto>(invPath(salonId, INVENTORY_PATHS.products, r.id)).then((p) => setLines((all) => all.map((l) => (l.key === at ? { ...l, packName: l.packName || (p.purchaseUnitName ?? ''), perPack: l.perPack || (l.printed ? '' : n0(p.unitsPerPurchaseUnit)), gst: l.gst || n0(p.gstRatePercent) } : l)))).catch(() => undefined); }} />
    </View>
  );
}
