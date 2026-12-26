import { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, mayApproveStock, type StockCountDto, type StockListDto, type StockRowDto } from '@barbercue/shared';
import { apiFetch } from '../../../lib/api';
import { allPath, dayText, invPath, money, post, problemText, qtyText, readNumber, signedQty, unitName, useLoaded, useSaver } from '../../../lib/inventory-suite';
import { statusTone, statusWord } from './Purchases';
import { BranchPicker, Btn, Empty, Field, Loadable, Notice, NumberField, Tag, useInv, useInvStyles, useInvText } from './ui';

export function CountsPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, locale } = useInvText();
  const data = useLoaded<StockCountDto[]>(invPath(salonId, P.counts));
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Btn kind="primary" icon="count" title={say('Start a count', 'गिनती शुरू करें')} onPress={() => inv.go({ page: 'count', salonId })} testID="count-new" />
      <Text style={s.muted}>{say('Count what is on the shelf. Stock changes only after the count is approved, and every difference keeps its reason.', 'शेल्फ़ पर जो है उसे गिनें। मंज़ूरी के बाद ही स्टॉक बदलता है, और हर फ़र्क की वजह दर्ज रहती है।')}</Text>
      <Loadable of={data} empty={{ when: (d) => !d.length, text: say('No counts yet.', 'अभी कोई गिनती नहीं।') }}>
        {(d) => (
          <>
            {d.map((c) => (
              <Pressable key={c.id} accessibilityRole="button" onPress={() => inv.go({ page: 'count', countId: c.id, salonId })} style={({ pressed }) => [s.card, pressed && s.pressed]}>
                <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{dayText(c.createdAt, locale)}</Text><Tag tone={statusTone(c.status)} text={statusWord(c.status, say)} /></View>
                <Text style={s.small}>{[`${c.items.length} ${say(c.items.length === 1 ? 'product' : 'products', 'उत्पाद')}`, `${c.differences} ${say('differ', 'में फ़र्क')}`, c.createdBy, c.note].filter(Boolean).join(' · ')}</Text>
              </Pressable>
            ))}
          </>
        )}
      </Loadable>
    </View>
  );
}

/** One count: a new one, a saved draft, or a finished one to approve or read. */
export function CountPage({ salonId, countId, productId }: { salonId: string; countId?: string; productId?: string }) {
  const s = useInvStyles();
  const { say } = useInvText();
  const [id, setId] = useState(countId ?? null);
  const data = useLoaded<StockCountDto>(id ? invPath(salonId, P.counts, id) : null);
  if (!id) return <CountForm salonId={salonId} count={null} productId={productId} onSaved={(c) => { setId(c.id); }} />;
  return (
    <Loadable of={data}>
      {(c) => (c.status === 'DRAFT' ? <CountForm key={c.id} salonId={salonId} count={c} onSaved={data.set} /> : <View style={s.gap}><CountResult salonId={salonId} c={c} onChanged={data.set} /><Text style={s.small}>{say('System quantity is what FastQue showed when the count was sent.', 'सिस्टम मात्रा वह है जो गिनती भेजते समय FastQue में थी।')}</Text></View>)}
    </Loadable>
  );
}

function CountForm({ salonId, count, productId, onSaved }: { salonId: string; count: StockCountDto | null; productId?: string; onSaved: (c: StockCountDto) => void }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const [rows, setRows] = useState<StockRowDto[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [f, setF] = useState<Record<string, { counted: string; reason: string }>>(() => Object.fromEntries((count?.items ?? []).map((i) => [i.productId, { counted: String(Number(i.countedQuantity)), reason: i.reason ?? '' }])));
  const [reason, setReason] = useState('');
  const role = inv.branches.find((b) => b.id === salonId)?.role ?? inv.role;
  const load = async () => {
    setFailed(null);
    try {
      const all: StockRowDto[] = [];
      for (let offset = 0; offset < 500; offset += 100) {
        const page = await apiFetch<StockListDto>(allPath(P.stock, { salonId, offset, limit: 100 }));
        all.push(...page.items);
        if (all.length >= page.total) break;
      }
      setRows(all);
    } catch (e) { setFailed(problemText(e, say)); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [salonId]);
  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return (rows ?? []).filter((r) => (productId ? r.id === productId : !t || `${r.name} ${r.brand ?? ''} ${r.sku ?? ''} ${r.barcode ?? ''}`.toLowerCase().includes(t))); }, [rows, q, productId]);
  const lines = Object.entries(f).map(([id, v]) => ({ id, n: readNumber(v.counted), v, r: rows?.find((r) => r.id === id) })).filter((x) => x.v.counted.trim());
  const differs = lines.filter((l) => l.r && l.n !== undefined && l.n !== Number(l.r.stockOnHand)).length;

  const submit = (send: boolean) => {
    if (!lines.length) return save.setError(say('Count at least one product.', 'कम से कम एक उत्पाद गिनें।'));
    if (lines.some((l) => l.n === undefined || l.n === null)) return save.setError(say('Check the quantities: use digits only.', 'मात्रा देखें: सिर्फ़ अंक लिखें।'));
    if (send && lines.some((l) => l.r && l.n !== Number(l.r.stockOnHand) && !l.v.reason.trim() && !reason.trim())) return save.setError(say('Write a reason for each difference.', 'हर फ़र्क की वजह लिखें।'));
    const body = { note: count?.note ?? null, lines: lines.map((l) => ({ productId: l.id, countedQuantity: l.n!, reason: l.v.reason.trim() || (l.r && l.n !== Number(l.r.stockOnHand) ? reason.trim() : '') || null })) };
    void save.run(async (h) => {
      const saved = count ? await post<StockCountDto>(invPath(salonId, P.counts, count.id), body, h, 'PUT') : (await post<{ count: StockCountDto }>(invPath(salonId, P.counts), body, h)).count;
      if (!send) return saved;
      try {
        const sent = await post<StockCountDto>(invPath(salonId, P.counts, saved.id, P.submit), undefined);
        // An owner counting their own shop needs nobody else's approval.
        return mayApproveStock(role) ? await post<StockCountDto>(invPath(salonId, P.counts, saved.id, P.approve), undefined) : sent;
      } catch (e) { onSaved(await apiFetch<StockCountDto>(invPath(salonId, P.counts, saved.id)).catch(() => saved)); throw e; }
    }, (c) => { onSaved(c); if (!send) Alert.alert(say('Saved', 'सेव हुआ'), say('You can finish this count later from Stock count.', 'यह गिनती आप बाद में “स्टॉक गिनती” से पूरी कर सकते हैं।')); });
  };
  return (
    <View style={s.gap}>
      {!count && !productId ? <BranchPicker /> : null}
      {failed ? <Notice tone="critical" text={failed} action={{ title: say('Retry', 'दोबारा'), onPress: () => void load() }} /> : null}
      {!rows && !failed ? <Text style={s.muted}>{say('Loading…', 'लोड हो रहा है…')}</Text> : null}
      {rows && !productId ? <Field label={say('Find a product', 'उत्पाद खोजें')} value={q} onChange={setQ} max={120} /> : null}
      {rows && !shown.length ? <Empty text={say('No product matches.', 'कोई उत्पाद नहीं मिला।')} /> : null}
      {shown.map((r) => {
        const v = f[r.id] ?? { counted: '', reason: '' };
        const n = readNumber(v.counted);
        const diff = typeof n === 'number' ? Math.round((n - Number(r.stockOnHand)) * 1000) / 1000 : 0;
        const set = (patch: Partial<typeof v>) => setF((x) => ({ ...x, [r.id]: { ...v, ...patch } }));
        return (
          <View key={r.id} style={s.card}>
            <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{r.name}</Text><Text style={s.small}>{`${say('System', 'सिस्टम')}: ${qtyText(r.stockOnHand, r.unit, r.customUnitName, hi)}`}</Text></View>
            <NumberField testID={`count-${r.id}`} label={`${say('Counted', 'गिना')} (${unitName(r.unit, r.customUnitName, hi)})`} value={v.counted} onChange={(counted) => set({ counted })} />
            {diff ? <><Text style={s.bodyBold}>{`${say('Difference', 'फ़र्क')}: ${signedQty(String(diff), r.unit, r.customUnitName, hi)}`}</Text><Field testID={`count-reason-${r.id}`} label={say('Reason for the difference', 'फ़र्क की वजह')} value={v.reason} onChange={(x) => set({ reason: x })} max={300} /></> : null}
          </View>
        );
      })}
      {differs > 1 ? <Field label={say('Reason for all differences without their own', 'जिनकी वजह नहीं लिखी, उन सबके लिए वजह')} value={reason} onChange={setReason} max={300} /> : null}
      {rows && rows.length >= 500 ? <Notice text={say('Showing the first 500 products. Use the product page to count others.', 'पहले 500 उत्पाद दिख रहे हैं। बाकी उत्पाद के पेज से गिनें।')} /> : null}
      <Text style={s.muted}>{`${lines.length} ${say('counted', 'गिने')} · ${differs} ${say('differ', 'में फ़र्क')}`}</Text>
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      <Btn kind="primary" testID="count-send" title={mayApproveStock(role) ? say('Finish and update stock', 'पूरा करें और स्टॉक बदलें') : say('Send to the owner', 'मालिक को भेजें')} loading={save.busy} onPress={() => submit(true)} />
      <Btn title={say('Save for later', 'बाद के लिए सेव करें')} disabled={save.busy} onPress={() => submit(false)} />
    </View>
  );
}

function CountResult({ salonId, c, onChanged }: { salonId: string; c: StockCountDto; onChanged: (c: StockCountDto) => void }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const save = useSaver(say);
  const branch = inv.branches.find((b) => b.id === salonId);
  const step = (name: string) => void save.run(() => post<StockCountDto>(invPath(salonId, P.counts, c.id, name), undefined), onChanged);
  return (
    <>
      <View style={s.between}><Text style={[s.h2, s.flex]}>{dayText(c.createdAt, locale)}</Text><Tag tone={statusTone(c.status)} text={statusWord(c.status, say)} /></View>
      <Text style={s.small}>{[c.createdBy, c.reviewedBy ? `${say('approved by', 'मंज़ूरी')} ${c.reviewedBy}` : null].filter(Boolean).join(' · ')}</Text>
      {c.items.map((i) => (
        <View key={i.productId} style={s.item}>
          <View style={s.flex}>
            <Text style={s.body}>{i.productName}</Text>
            <Text style={s.small}>{`${say('System', 'सिस्टम')} ${qtyText(i.systemQuantity, i.unit, i.customUnitName, hi)} · ${say('counted', 'गिना')} ${qtyText(i.countedQuantity, i.unit, i.customUnitName, hi)}`}</Text>
            {i.reason ? <Text style={s.small}>{i.reason}</Text> : null}
          </View>
          <View><Text style={[s.bodyBold, s.right]}>{Number(i.difference) ? signedQty(i.difference, i.unit, i.customUnitName, hi) : say('Same', 'बराबर')}</Text>{i.differenceValue && Number(i.differenceValue) ? <Text style={[s.small, s.right]}>{money(i.differenceValue, branch?.currency)}</Text> : null}</View>
        </View>
      ))}
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      {c.status === 'SUBMITTED' ? mayApproveStock(branch?.role ?? inv.role)
        ? <View style={s.row}><Btn title={say('Reject', 'नामंज़ूर')} onPress={() => step(P.cancel)} disabled={save.busy} style={s.flex} /><Btn kind="primary" title={say('Approve and update stock', 'मंज़ूर करें')} loading={save.busy} onPress={() => step(P.approve)} style={s.flex} /></View>
        : <Notice text={say('Waiting for the owner. Stock has not changed yet.', 'मालिक की मंज़ूरी बाकी है। स्टॉक अभी नहीं बदला।')} /> : null}
    </>
  );
}
