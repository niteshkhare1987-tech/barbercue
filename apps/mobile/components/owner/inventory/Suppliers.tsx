import { useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, type InventorySupplierDto, type SupplierSummaryDto } from '@barbercue/shared';
import { dayText, invPath, money, post, readNumber, useLoaded, useSaver } from '../../../lib/inventory-suite';
import { useCursorList } from '../../../lib/use-cursor-list';
import { whatsappLink } from '../../../lib/whatsapp';
import { CardTitle, DashCard, DetailSheet, OwnerIcon } from '../dashboard/parts';
import { BranchPicker, Btn, Empty, Field, Line, Loadable, Notice, NumberField, useInv, useInvStyles, useInvText } from './ui';

export function SuppliersPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say } = useInvText();
  const list = useCursorList<InventorySupplierDto>(invPath(salonId, INVENTORY_PATHS.suppliers), {});
  const [adding, setAdding] = useState(false);
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Btn kind="primary" icon="plus" title={say('Add supplier', 'सप्लायर जोड़ें')} onPress={() => setAdding(true)} testID="supplier-add" />
      {list.error ? <Notice tone="critical" text={list.error} action={{ title: say('Retry', 'दोबारा'), onPress: list.reload }} /> : null}
      {list.loading ? <Text style={s.muted}>{say('Loading…', 'लोड हो रहा है…')}</Text> : null}
      {!list.loading && !list.error && !list.items.length ? <Empty text={say('No suppliers yet.', 'अभी कोई सप्लायर नहीं।')} /> : null}
      {list.items.map((x) => (
        <Pressable key={x.id} accessibilityRole="button" onPress={() => inv.go({ page: 'supplier', supplierId: x.id, salonId })} style={({ pressed }) => [s.item, pressed && s.pressed]}>
          <View style={s.flex}><Text style={s.body}>{x.name}</Text><Text style={s.small}>{[x.contactName, x.phone].filter(Boolean).join(' · ') || say('No contact yet', 'संपर्क नहीं लिखा')}</Text></View>
          <OwnerIcon name="next" size={16} />
        </Pressable>
      ))}
      {list.hasMore ? <Btn title={say('Show more', 'और दिखाएँ')} loading={list.loadingMore} onPress={() => list.loadMore()} /> : null}
      {adding ? <SupplierSheet salonId={salonId} supplier={null} onClose={() => setAdding(false)} onDone={() => { setAdding(false); list.reload(); }} /> : null}
    </View>
  );
}

export function SupplierPage({ salonId, supplierId }: { salonId: string; supplierId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, locale } = useInvText();
  const data = useLoaded<SupplierSummaryDto>(invPath(salonId, INVENTORY_PATHS.suppliers, supplierId, P.summary));
  const [edit, setEdit] = useState(false);
  const currency = inv.branches.find((b) => b.id === salonId)?.currency ?? null;
  return (
    <Loadable of={data}>
      {(d) => (
        <View style={s.gap}>
          <DashCard>
            <Text style={s.h2}>{d.supplier.name}</Text>
            <Text style={s.muted}>{[d.supplier.contactName, d.supplier.phone, d.supplier.email, d.supplier.address, d.supplier.gstin ? `GSTIN ${d.supplier.gstin}` : null, d.supplier.notes].filter(Boolean).join('\n') || say('No contact details yet', 'संपर्क नहीं लिखा')}</Text>
            <View style={s.wrap}>
              {d.supplier.phone ? <><Btn small title={say('Call', 'कॉल करें')} onPress={() => void Linking.openURL(`tel:${d.supplier.phone!.replace(/[^\d+]/g, '')}`).catch(() => undefined)} /><Btn small title="WhatsApp" onPress={() => void Linking.openURL(whatsappLink('', d.supplier.phone)).catch(() => undefined)} /></> : null}
              <Btn small icon="edit" title={say('Edit', 'बदलें')} onPress={() => setEdit(true)} />
            </View>
          </DashCard>
          <DashCard>
            <Line strong label={say('Still to pay', 'बाकी')} value={money(d.outstanding, currency)} />
            <Line label={say('Bought so far', 'अब तक ख़रीदा')} value={`${money(d.spent, currency)} (${d.purchases})`} />
            <Line label={say('Usual delivery', 'आम डिलीवरी')} value={d.averageDeliveryDays === null ? say('Not enough data', 'जानकारी कम है') : `${d.averageDeliveryDays} ${say('days', 'दिन')}`} />
            <Line label={say('On time', 'समय पर')} value={d.onTimePercent === null ? say('Not enough data', 'जानकारी कम है') : `${d.onTimePercent}%`} />
          </DashCard>
          <Btn icon="receipt" title={say('New order', 'नया ऑर्डर')} onPress={() => inv.go({ page: 'purchase-new', supplierId, salonId })} />
          <DashCard>
            <CardTitle icon="chart" title={say('Price history', 'दाम का इतिहास')} />
            {d.priceHistory.length ? d.priceHistory.map((h, i) => <Line key={`${h.purchaseId}-${i}`} label={`${h.productName} · ${dayText(h.on, locale)}`} value={money(h.unitCost, currency)} />) : <Text style={s.muted}>{say('No purchases from them yet.', 'इनसे अभी कोई ख़रीद नहीं।')}</Text>}
          </DashCard>
          {edit ? <SupplierSheet salonId={salonId} supplier={d.supplier} onClose={() => setEdit(false)} onDone={() => { setEdit(false); void data.reload(); }} /> : null}
        </View>
      )}
    </Loadable>
  );
}

function SupplierSheet({ salonId, supplier: x, onClose, onDone }: { salonId: string; supplier: SupplierSummaryDto['supplier'] | null; onClose: () => void; onDone: () => void }) {
  const { say } = useInvText();
  const save = useSaver(say);
  // Kept so that a second try after a wrong GSTIN does not add the supplier twice.
  const added = useRef<string | null>(x?.id ?? null);
  const [f, setF] = useState({ name: x?.name ?? '', contact: x?.contactName ?? '', phone: x?.phone ?? '', email: x?.email ?? '', address: x?.address ?? '', gstin: x?.gstin ?? '', days: x?.leadTimeDays == null ? '' : String(x.leadTimeDays), notes: x?.notes ?? '' });
  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  const submit = () => {
    const days = readNumber(f.days, 0);
    if (!f.name.trim()) return save.setError(say('Enter the supplier’s name.', 'सप्लायर का नाम लिखें।'));
    if (days === undefined) return save.setError(say('Delivery days must be a whole number.', 'डिलीवरी के दिन पूरे अंक में लिखें।'));
    void save.run(async () => {
      const base = { name: f.name.trim(), contactName: f.contact.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, notes: f.notes.trim() || null };
      const id = added.current ??= (await post<{ id: string }>(invPath(salonId, INVENTORY_PATHS.suppliers), Object.fromEntries(Object.entries(base).filter(([, v]) => v !== null)))).id;
      if (x || save.error || days !== null || f.address.trim() || f.gstin.trim()) await post(invPath(salonId, INVENTORY_PATHS.suppliers, id), { ...base, address: f.address.trim() || null, gstin: f.gstin.trim() || null, leadTimeDays: days }, {}, 'PATCH');
    }, onDone);
  };
  return (
    <DetailSheet visible title={x ? say('Edit supplier', 'सप्लायर बदलें') : say('Add supplier', 'सप्लायर जोड़ें')} onClose={onClose} footer={<Btn kind="primary" title={say('Save supplier', 'सप्लायर सेव करें')} loading={save.busy} onPress={submit} testID="supplier-save" />}>
      <Field required testID="supplier-name" label={say('Name', 'नाम')} value={f.name} onChange={(name) => set({ name })} max={120} />
      <Field label={say('Contact person', 'संपर्क व्यक्ति')} value={f.contact} onChange={(contact) => set({ contact })} max={120} />
      <Field label={say('Phone', 'फ़ोन')} value={f.phone} onChange={(phone) => set({ phone })} max={40} keyboard="phone-pad" />
      <Field label={say('Email', 'ईमेल')} value={f.email} onChange={(email) => set({ email })} max={254} keyboard="email-address" />
      <Field label={say('Address', 'पता')} value={f.address} onChange={(address) => set({ address })} max={300} />
      <Field label="GSTIN" value={f.gstin} onChange={(gstin) => set({ gstin: gstin.toUpperCase() })} max={15} />
      <NumberField label={say('Delivery takes (days)', 'डिलीवरी में दिन')} value={f.days} onChange={(days) => set({ days })} />
      <Field label={say('Note', 'नोट')} value={f.notes} onChange={(notes) => set({ notes })} max={500} multiline />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}
