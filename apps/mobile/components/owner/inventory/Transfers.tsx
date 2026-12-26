import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, type BranchTransferDto, type StockRowDto } from '@barbercue/shared';
import { apiFetch } from '../../../lib/api';
import { dayText, invPath, post, qtyText, readNumber, unitName, useLoaded, useSaver } from '../../../lib/inventory-suite';
import { DetailSheet } from '../dashboard/parts';
import { ProductPicker } from './ProductPicker';
import { statusTone, statusWord } from './Purchases';
import { BranchPicker, Btn, Field, Loadable, Notice, NumberField, SelectField, Tag, useInv, useInvStyles, useInvText } from './ui';

export function TransfersPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const data = useLoaded<BranchTransferDto[]>(invPath(salonId, P.branchTransfers));
  const save = useSaver(say);
  const [receive, setReceive] = useState<BranchTransferDto | null>(null);
  const cancel = (t: BranchTransferDto) => Alert.alert(say('Cancel this transfer?', 'यह ट्रांसफ़र रद्द करें?'), say('The stock comes back to this branch.', 'स्टॉक इसी शाखा में वापस आएगा।'), [{ text: say('Keep it', 'रहने दें'), style: 'cancel' }, { text: say('Cancel transfer', 'ट्रांसफ़र रद्द करें'), style: 'destructive', onPress: () => void save.run((h) => post(invPath(salonId, P.branchTransfers, t.id, P.cancel), undefined, h), () => void data.reload()) }]);
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Btn kind="primary" icon="transfer" title={say('Send stock', 'स्टॉक भेजें')} onPress={() => inv.go({ page: 'transfer-new', salonId })} testID="transfer-new" />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      <Loadable of={data} empty={{ when: (d) => !d.length, text: say('No transfers yet.', 'अभी कोई ट्रांसफ़र नहीं।') }}>
        {(d) => (
          <>
            {d.map((t) => (
              <View key={t.id} style={s.card}>
                <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{t.direction === 'IN' ? `${say('From', 'कहाँ से')}: ${t.from.name}` : `${say('To', 'कहाँ')}: ${t.to.name}`}</Text><Tag tone={statusTone(t.status)} text={statusWord(t.status, say)} /></View>
                <Text style={s.small}>{[dayText(t.dispatchedAt, locale), t.note].filter(Boolean).join(' · ')}</Text>
                {t.items.map((i) => <Text key={i.id} style={s.small}>{`${i.productName} · ${qtyText(i.quantity, i.unit, i.customUnitName, hi)}${Number(i.receivedQuantity) !== Number(i.quantity) && t.status !== 'DISPATCHED' ? ` (${say('received', 'मिला')} ${qtyText(i.receivedQuantity, i.unit, i.customUnitName, hi)}${i.discrepancyReason ? `, ${i.discrepancyReason}` : ''})` : ''}`}</Text>)}
                {t.direction === 'IN' && (t.status === 'DISPATCHED' || t.status === 'PARTIALLY_RECEIVED') ? <Btn small kind="primary" title={say('Receive', 'लें')} onPress={() => setReceive(t)} style={{ alignSelf: 'flex-start' }} /> : null}
                {t.direction === 'OUT' && t.status === 'DISPATCHED' ? <Btn small title={say('Cancel transfer', 'ट्रांसफ़र रद्द करें')} onPress={() => cancel(t)} style={{ alignSelf: 'flex-start' }} /> : null}
              </View>
            ))}
          </>
        )}
      </Loadable>
      {receive ? <ReceiveSheet salonId={salonId} t={receive} onClose={() => setReceive(null)} onDone={() => { setReceive(null); void data.reload(); }} /> : null}
    </View>
  );
}

function ReceiveSheet({ salonId, t, onClose, onDone }: { salonId: string; t: BranchTransferDto; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const due = t.items.map((i) => ({ i, left: Math.round((Number(i.quantity) - Number(i.receivedQuantity)) * 1000) / 1000 })).filter((x) => x.left > 0);
  const [q, setQ] = useState<Record<string, string>>(() => Object.fromEntries(due.map((x) => [x.i.id, String(x.left)])));
  const [why, setWhy] = useState('');
  const short = due.some((x) => (readNumber(q[x.i.id]) ?? 0) < x.left);
  const submit = (close: boolean) => {
    const lines = due.map((x) => ({ x, n: readNumber(q[x.i.id]) }));
    if (lines.some((l) => l.n === undefined || (l.n ?? 0) > l.x.left)) return save.setError(say('Check the quantities.', 'मात्रा देख लें।'));
    if (close && short && why.trim().length < 3) return save.setError(say('Say why some did not arrive.', 'कुछ क्यों नहीं आया, यह लिखें।'));
    if (!close && !lines.some((l) => l.n)) return save.setError(say('Enter what arrived.', 'क्या आया, यह लिखें।'));
    void save.run((h) => post(invPath(salonId, P.branchTransfers, t.id, P.receive), { lines: lines.map((l) => ({ itemId: l.x.i.id, quantity: l.n ?? 0, discrepancyReason: (l.n ?? 0) < l.x.left && why.trim() ? why.trim() : null })), close }, h), onDone);
  };
  return (
    <DetailSheet visible title={`${say('Receive from', 'यहाँ से आया')} ${t.from.name}`} onClose={onClose} footer={short
      ? <View style={s.gapSmall}><Btn kind="primary" title={say('Rest is still coming', 'बाकी अभी आएगा')} loading={save.busy} onPress={() => submit(false)} /><Btn title={say('Close it, the rest is missing', 'बंद करें, बाकी नहीं मिला')} disabled={save.busy} onPress={() => submit(true)} /></View>
      : <Btn kind="primary" title={say('Add to stock', 'स्टॉक में जोड़ें')} loading={save.busy} onPress={() => submit(true)} />}>
      {due.map((x) => <NumberField key={x.i.id} label={`${x.i.productName} (${unitName(x.i.unit, x.i.customUnitName, hi)})`} hint={`${say('sent', 'भेजा')} ${qtyText(x.left, x.i.unit, x.i.customUnitName, hi)}`} value={q[x.i.id]} onChange={(v) => setQ((o) => ({ ...o, [x.i.id]: v }))} />)}
      {short ? <Field label={say('Why is some missing?', 'कुछ कम क्यों है?')} value={why} onChange={setWhy} max={300} /> : null}
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

export function NewTransferPage({ salonId, productId }: { salonId: string; productId?: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const others = inv.branches.filter((b) => b.id !== salonId);
  const [to, setTo] = useState<string | null>(others.length === 1 ? others[0].id : null);
  const [lines, setLines] = useState<{ r: StockRowDto; quantity: string }[]>([]);
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!productId) return;
    let on = true;
    void apiFetch<{ row: StockRowDto }>(invPath(salonId, 'products', productId, P.detail)).then((d) => { if (on) setLines([{ r: d.row, quantity: '' }]); }).catch(() => undefined);
    return () => { on = false; };
  }, [productId, salonId]);
  const submit = () => {
    const read = lines.map((l) => ({ l, n: readNumber(l.quantity) }));
    if (!to || to === salonId) return save.setError(say('Choose the branch to send to.', 'किस शाखा को भेजना है, चुनें।'));
    if (!read.length || read.some((x) => !x.n)) return save.setError(say('Enter a quantity for every product.', 'हर उत्पाद की मात्रा लिखें।'));
    const short = read.find((x) => x.n! > Number(x.l.r.usableStock));
    if (short) return save.setError(`${short.l.r.name}: ${say('only', 'सिर्फ़')} ${qtyText(short.l.r.usableStock, short.l.r.unit, short.l.r.customUnitName, hi)} ${say('can be sent.', 'भेजा जा सकता है।')}`);
    void save.run((h) => post(invPath(salonId, P.branchTransfers), { toSalonId: to, note: note.trim() || null, lines: read.map((x) => ({ productId: x.l.r.id, quantity: x.n })) }, h), inv.back);
  };
  return (
    <View style={s.gap}>
      {productId ? null : <BranchPicker />}
      <SelectField required label={say('Send to', 'कहाँ भेजना है')} value={to} options={others.map((b) => ({ id: b.id, label: b.name }))} onChange={setTo} />
      {lines.map((l) => (
        <View key={l.r.id} style={s.card}>
          <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{l.r.name}</Text><Btn small icon="trash" title={say('Remove', 'हटाएँ')} label={`${say('Remove', 'हटाएँ')} ${l.r.name}`} onPress={() => setLines((all) => all.filter((x) => x.r.id !== l.r.id))} /></View>
          <NumberField label={`${say('Quantity', 'मात्रा')} (${unitName(l.r.unit, l.r.customUnitName, hi)})`} hint={`${say('can send', 'भेज सकते हैं')} ${qtyText(l.r.usableStock, l.r.unit, l.r.customUnitName, hi)}`} value={l.quantity} onChange={(quantity) => setLines((all) => all.map((x) => (x.r.id === l.r.id ? { ...x, quantity } : x)))} />
        </View>
      ))}
      <Btn icon="plus" title={say('Add a product', 'उत्पाद जोड़ें')} onPress={() => setPicking(true)} />
      <Field label={say('Note', 'नोट')} value={note} onChange={setNote} max={300} />
      <Text style={s.small}>{say('Stock leaves this branch now and joins the other one when they receive it.', 'स्टॉक अभी इस शाखा से निकलेगा और दूसरी शाखा के लेने पर वहाँ जुड़ेगा।')}</Text>
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      <Btn kind="primary" title={say('Send stock', 'स्टॉक भेजें')} loading={save.busy} onPress={submit} testID="transfer-save" />
      <ProductPicker salonId={salonId} visible={picking} title={say('Choose product', 'उत्पाद चुनें')} onClose={() => setPicking(false)} onPick={(r) => { setPicking(false); setLines((all) => (all.some((x) => x.r.id === r.id) ? all : [...all, { r, quantity: '' }])); }} />
    </View>
  );
}
