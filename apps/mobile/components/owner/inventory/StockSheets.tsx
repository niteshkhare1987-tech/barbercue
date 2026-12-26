import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, SENSITIVE_STOCK_KINDS, mayApproveStock, stockUnitsFrom, type InventoryRole, type InventoryUnit, type StockActionResultDto } from '@barbercue/shared';
import { invPath, post, qtyText, readDay, readNumber, unitName, useSaver } from '../../../lib/inventory-suite';
import { useInventoryLookups } from '../../../lib/use-inventory-lookups';
import { DetailSheet } from '../dashboard/parts';
import { Btn, Choices, DateField, Field, Fold, Notice, NumberField, SelectField, useInvStyles, useInvText } from './ui';

export interface StockTarget { id: string; salonId: string; name: string; unit: InventoryUnit; customUnitName: string | null; stockOnHand: string; purchaseUnitName?: string | null; unitsPerPurchaseUnit?: string | null; supplierId?: string | null; costUnknown?: boolean }

/** Stock in: a quick delivery entry. Counted in the shop's unit or, when known, in the unit it is bought in. */
export function RestockSheet({ target, onClose, onDone, quantity: suggested }: { target: StockTarget | null; onClose: () => void; onDone: (message: string) => void; quantity?: string | null }) {
  return target ? <RestockForm key={target.id} target={target} suggested={suggested ?? null} onClose={onClose} onDone={onDone} /> : null;
}
function RestockForm({ target: p, suggested, onClose, onDone }: { target: StockTarget; suggested: string | null; onClose: () => void; onDone: (message: string) => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const { suppliers } = useInventoryLookups(p.salonId);
  const perPack = Number(p.unitsPerPurchaseUnit ?? 0);
  const [packed, setPacked] = useState<'unit' | 'pack'>(perPack > 0 && !suggested ? 'pack' : 'unit');
  const [f, setF] = useState({ quantity: suggested ? String(Number(suggested)) : '', cost: '', supplierId: p.supplierId ?? null, invoice: '', batch: '', expiry: '', note: '' });
  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  const unit = unitName(p.unit, p.customUnitName, hi);
  const pack = p.purchaseUnitName || say('pack', 'पैक');
  const inPacks = packed === 'pack' && perPack > 0;
  const n = readNumber(f.quantity);
  const cost = readNumber(f.cost, 2);
  const expiry = readDay(f.expiry);
  const units = n ? (inPacks ? stockUnitsFrom(n, perPack) : n) : 0;

  const submit = () => {
    if (!n) return save.setError(say('Enter how many you received.', 'कितना आया, यह लिखें।'));
    if (cost === undefined || cost === null) return save.setError(say('Enter what you paid, or 0 if it was free.', 'कितने में लिया, यह लिखें। मुफ़्त था तो 0 लिखें।'));
    if (expiry === undefined) return save.setError(say('Check the expiry date.', 'एक्सपायरी तारीख़ देख लें।'));
    void save.run(
      (headers) => post(invPath(p.salonId, INVENTORY_PATHS.products, p.id, INVENTORY_PATHS.movements), {
        kind: 'PURCHASE', quantity: units, unitCost: Math.round((inPacks ? cost / perPack : cost) * 10000) / 10000,
        ...(f.supplierId ? { supplierId: f.supplierId } : {}), ...(f.invoice.trim() ? { reference: f.invoice.trim() } : {}), ...(f.note.trim() ? { reason: f.note.trim() } : {}),
        ...(f.batch.trim() ? { batchNumber: f.batch.trim() } : {}), ...(expiry ? { expiryDate: expiry } : {}),
      }, headers),
      () => onDone(`${say('Added', 'जोड़ा गया')}: ${qtyText(units, p.unit, p.customUnitName, hi)} · ${p.name}`),
    );
  };
  return (
    <DetailSheet visible title={`${say('Stock in', 'स्टॉक जोड़ें')} · ${p.name}`} onClose={onClose} footer={<Btn kind="primary" testID="restock-save" title={say('Add stock', 'स्टॉक जोड़ें')} onPress={submit} loading={save.busy} />}>
      <Text style={s.muted}>{`${say('In stock now', 'अभी स्टॉक')}: ${qtyText(p.stockOnHand, p.unit, p.customUnitName, hi)}`}</Text>
      {perPack > 0 ? <Choices label={say('Count in', 'किसमें गिनें')} value={packed} onChange={setPacked} items={[{ id: 'pack', label: `${pack} (${qtyText(perPack, p.unit, p.customUnitName, hi)})` }, { id: 'unit', label: unit }]} /> : null}
      <NumberField testID="restock-quantity" required label={`${say('How many', 'कितने')} (${inPacks ? pack : unit})`} value={f.quantity} onChange={(quantity) => set({ quantity })} hint={inPacks && units ? `= ${qtyText(units, p.unit, p.customUnitName, hi)}` : undefined} />
      <NumberField testID="restock-cost" required label={`${say('Paid for one', 'एक का दाम')} (${inPacks ? pack : unit})`} value={f.cost} onChange={(v) => set({ cost: v })} />
      <SelectField label={say('Supplier', 'सप्लायर')} value={f.supplierId} none={say('No supplier', 'कोई सप्लायर नहीं')} options={suppliers.map((x) => ({ id: x.id, label: x.name }))} onChange={(supplierId) => set({ supplierId })} />
      <Fold title={say('Invoice, batch and expiry', 'बिल, बैच और एक्सपायरी')}>
        <Field label={say('Invoice number', 'बिल नंबर')} value={f.invoice} onChange={(invoice) => set({ invoice })} max={120} />
        <Field label={say('Batch number', 'बैच नंबर')} value={f.batch} onChange={(batch) => set({ batch })} max={60} />
        <DateField label={say('Expiry date', 'एक्सपायरी तारीख़')} value={f.expiry} onChange={(v) => set({ expiry: v })} />
        <Field label={say('Note', 'नोट')} value={f.note} onChange={(note) => set({ note })} max={300} />
      </Fold>
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

type OutKind = 'CONSUMPTION' | 'DAMAGE' | 'EXPIRY' | 'WASTAGE' | 'LOST' | 'ADJUSTMENT';
export interface BatchChoice { id: string; label: string; expired: boolean; remaining: string }

/** Stock out and corrections. Selling has its own page, because a sale also takes money. */
export function StockOutSheet({ target, role, first = 'CONSUMPTION', batches = [], onClose, onDone, onSell }: { target: StockTarget | null; role: InventoryRole; first?: OutKind; batches?: BatchChoice[]; onClose: () => void; onDone: (message: string) => void; onSell?: () => void }) {
  return target ? <StockOutForm key={target.id} target={target} role={role} first={first} batches={batches} onClose={onClose} onDone={onDone} onSell={onSell} /> : null;
}
function StockOutForm({ target: p, role, first, batches, onClose, onDone, onSell }: { target: StockTarget; role: InventoryRole; first: OutKind; batches: BatchChoice[]; onClose: () => void; onDone: (message: string) => void; onSell?: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const [kind, setKind] = useState<OutKind>(first);
  const [direction, setDirection] = useState<'INCREASE' | 'DECREASE'>('DECREASE');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [batchId, setBatchId] = useState<string | null>(first === 'EXPIRY' ? (batches.find((b) => b.expired)?.id ?? null) : null);
  const n = readNumber(quantity);
  const needsOwner = !mayApproveStock(role) && SENSITIVE_STOCK_KINDS.includes(kind);
  const kinds = useMemo(() => [
    { id: 'CONSUMPTION' as const, label: say('Used in salon', 'सैलून में इस्तेमाल') }, { id: 'DAMAGE' as const, label: say('Damaged', 'टूटा-फूटा') },
    { id: 'EXPIRY' as const, label: say('Expired', 'एक्सपायर') }, { id: 'WASTAGE' as const, label: say('Wasted', 'बर्बाद') },
    { id: 'LOST' as const, label: say('Lost', 'गुम') }, { id: 'ADJUSTMENT' as const, label: say('Correction', 'सुधार') },
  ], [say]);
  const submit = () => {
    if (!n) return save.setError(say('Enter how much.', 'कितना, यह लिखें।'));
    if (kind !== 'CONSUMPTION' && reason.trim().length < 3) return save.setError(say('Write a short reason.', 'छोटी सी वजह लिखें।'));
    void save.run(
      (headers) => post<StockActionResultDto>(invPath(p.salonId, INVENTORY_PATHS.products, p.id, P.stockActions), {
        kind, quantity: n, ...(kind === 'ADJUSTMENT' ? { direction } : {}), ...(reason.trim() ? { reason: reason.trim() } : {}), ...(batchId && direction === 'DECREASE' ? { batchId } : {}),
      }, headers),
      (r) => onDone(r.status === 'APPLIED' ? `${say('Saved', 'सेव हुआ')} · ${p.name}` : say('Sent to the owner for approval. Stock changes after they agree.', 'मालिक की मंज़ूरी के लिए भेजा। उनके हाँ कहने पर स्टॉक बदलेगा।')),
    );
  };
  return (
    <DetailSheet visible title={`${say('Stock out', 'स्टॉक घटाएँ')} · ${p.name}`} onClose={onClose} footer={<Btn kind="primary" testID="stock-out-save" title={needsOwner ? say('Ask the owner', 'मालिक से पूछें') : say('Save', 'सेव करें')} onPress={submit} loading={save.busy} />}>
      <Text style={s.muted}>{`${say('In stock now', 'अभी स्टॉक')}: ${qtyText(p.stockOnHand, p.unit, p.customUnitName, hi)}`}</Text>
      {onSell ? <Btn icon="cart" title={say('Sold to a customer', 'ग्राहक को बेचा')} onPress={onSell} /> : null}
      <Choices label={say('What happened', 'क्या हुआ')} items={kinds} value={kind} onChange={(k) => { setKind(k); setBatchId(k === 'EXPIRY' ? (batches.find((b) => b.expired)?.id ?? null) : null); }} />
      {kind === 'ADJUSTMENT' ? <Choices value={direction} onChange={setDirection} items={[{ id: 'DECREASE', label: say('Less than shown', 'दिखाए से कम है') }, { id: 'INCREASE', label: say('More than shown', 'दिखाए से ज़्यादा है') }]} /> : null}
      <NumberField testID="stock-out-quantity" required label={`${say('How much', 'कितना')} (${unitName(p.unit, p.customUnitName, hi)})`} value={quantity} onChange={setQuantity} />
      {batches.length > 1 && !(kind === 'ADJUSTMENT' && direction === 'INCREASE') ? (
        <SelectField label={say('From which batch', 'किस बैच से')} value={batchId} none={say('Earliest expiry first', 'पहले जो जल्दी एक्सपायर हो')} options={batches.map((b) => ({ id: b.id, label: b.label, note: qtyText(b.remaining, p.unit, p.customUnitName, hi) }))} onChange={setBatchId} />
      ) : null}
      <Field testID="stock-out-reason" label={say('Reason', 'वजह')} required={kind !== 'CONSUMPTION'} value={reason} onChange={setReason} max={300} multiline />
      {needsOwner ? <Notice text={say('Write-offs and corrections need the owner’s approval.', 'नुकसान और सुधार के लिए मालिक की मंज़ूरी चाहिए।')} /> : null}
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      <View />
    </DetailSheet>
  );
}
