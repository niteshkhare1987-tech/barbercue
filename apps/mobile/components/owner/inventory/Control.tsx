import { useState } from 'react';
import { Text, View } from 'react-native';
import { INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, mayApproveStock, type InventoryCategoryDto, type StockApprovalDto, type StockRowDto } from '@barbercue/shared';
import { invPath, post, signedQty, timeText, useLoaded, useSaver, wordFor } from '../../../lib/inventory-suite';
import { useCursorList } from '../../../lib/use-cursor-list';
import { ActivityTab } from './Activity';
import { ProductPicker } from './ProductPicker';
import { targetOf } from './Products';
import { StockOutSheet } from './StockSheets';
import { BranchPicker, Btn, Empty, Field, Loadable, Notice, Tag, useInv, useInvStyles, useInvText } from './ui';

/** Damaged, expired, wasted, lost, and everything that goes back to a supplier or comes back from a customer. */
export function LossesPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say } = useInvText();
  const [picking, setPicking] = useState(false);
  const [target, setTarget] = useState<StockRowDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Btn kind="primary" icon="trash" title={say('Record damage, expiry or loss', 'टूट-फूट, एक्सपायरी या नुकसान लिखें')} onPress={() => setPicking(true)} testID="loss-new" />
      <View style={s.row}>
        <Btn icon="returning" title={say('Return to supplier', 'सप्लायर को लौटाएँ')} onPress={() => inv.go({ page: 'purchases', salonId })} style={s.flex} />
        <Btn icon="cart" title={say('Customer return', 'ग्राहक की वापसी')} onPress={() => inv.go({ page: 'sales', salonId })} style={s.flex} />
      </View>
      <Text style={s.small}>{say('For a supplier return, open the purchase and choose “Return items”.', 'सप्लायर को लौटाने के लिए ख़रीद खोलें और “सामान लौटाएँ” चुनें।')}</Text>
      {message ? <Notice tone="good" text={message} /> : null}
      <ActivityTab key={version} salonId={salonId} first="LOSS" />
      <ProductPicker salonId={salonId} visible={picking} title={say('Choose product', 'उत्पाद चुनें')} onClose={() => setPicking(false)} onPick={(r) => { setPicking(false); setTarget(r); }} />
      <StockOutSheet target={target ? targetOf(target) : null} first="DAMAGE" role={inv.branches.find((b) => b.id === salonId)?.role ?? inv.role} onClose={() => setTarget(null)} onDone={(t) => { setTarget(null); setMessage(t); setVersion((v) => v + 1); }} />
    </View>
  );
}

export function ApprovalsPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const data = useLoaded<StockApprovalDto[]>(invPath(salonId, P.approvals));
  const save = useSaver(say);
  const may = mayApproveStock(inv.branches.find((b) => b.id === salonId)?.role ?? inv.role);
  const decide = (id: string, approve: boolean) => void save.run((h) => post(invPath(salonId, P.approvals, id, P.decision), { approve }, h), () => void data.reload());
  const words = { PENDING: say('Waiting', 'इंतज़ार में'), APPROVED: say('Approved', 'मंज़ूर'), REJECTED: say('Rejected', 'नामंज़ूर') };
  return (
    <View style={s.gap}>
      <BranchPicker />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      <Loadable of={data} empty={{ when: (d) => !d.length, text: say('Nothing to approve.', 'मंज़ूर करने को कुछ नहीं।') }}>
        {(d) => (
          <>
            {d.map((a) => (
              <View key={a.id} style={s.card}>
                <View style={s.between}><Text style={[s.bodyBold, s.flex]}>{a.productName}</Text><Text style={s.bodyBold}>{signedQty(a.quantityDelta, a.unit, a.customUnitName, hi)}</Text></View>
                <Text style={s.body}>{`${wordFor(a.kind, hi)}: ${a.reason}`}</Text>
                <Text style={s.small}>{[a.requestedBy, timeText(a.createdAt, locale), a.reviewedBy ? `${words[a.status]}: ${a.reviewedBy}` : null].filter(Boolean).join(' · ')}</Text>
                {a.status !== 'PENDING' || !may ? <Tag tone={a.status === 'APPROVED' ? 'good' : a.status === 'REJECTED' ? 'critical' : 'warning'} text={words[a.status]} /> : (
                  <View style={s.row}><Btn title={say('Reject', 'नामंज़ूर')} label={`${say('Reject', 'नामंज़ूर')} ${a.productName}`} disabled={save.busy} onPress={() => decide(a.id, false)} style={s.flex} /><Btn kind="primary" title={say('Approve', 'मंज़ूर')} label={`${say('Approve', 'मंज़ूर')} ${a.productName}`} disabled={save.busy} onPress={() => decide(a.id, true)} style={s.flex} /></View>
                )}
              </View>
            ))}
          </>
        )}
      </Loadable>
      <Btn icon="count" title={say('Stock counts to approve', 'मंज़ूरी के लिए गिनती')} onPress={() => inv.go({ page: 'counts', salonId })} />
    </View>
  );
}

export function CategoriesPage({ salonId }: { salonId: string }) {
  const s = useInvStyles();
  const { say } = useInvText();
  const path = invPath(salonId, INVENTORY_PATHS.categories);
  const list = useCursorList<InventoryCategoryDto>(path, {});
  const save = useSaver(say);
  const [name, setName] = useState('');
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Field testID="category-name" label={say('New category', 'नई श्रेणी')} placeholder={say('e.g. Hair colour', 'जैसे हेयर कलर')} value={name} onChange={setName} max={80} />
      <Btn kind="primary" icon="plus" title={say('Add category', 'श्रेणी जोड़ें')} loading={save.busy} disabled={!name.trim()} onPress={() => void save.run(() => post(path, { name: name.trim() }), () => { setName(''); list.reload(); })} />
      {save.error ?? list.error ? <Notice tone="critical" text={(save.error ?? list.error)!} /> : null}
      {list.loading ? <Text style={s.muted}>{say('Loading…', 'लोड हो रहा है…')}</Text> : !list.items.length && !list.error ? <Empty text={say('No categories yet.', 'अभी कोई श्रेणी नहीं।')} /> : null}
      <View>{list.items.map((c) => <View key={c.id} style={s.item}><Text style={[s.body, s.flex]}>{c.name}</Text></View>)}</View>
      {list.hasMore ? <Btn title={say('Show more', 'और दिखाएँ')} loading={list.loadingMore} onPress={() => list.loadMore()} /> : null}
    </View>
  );
}
