import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { CATALOG_PATHS, INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, mayApproveStock, type InventoryBatchDto, type InventoryProductDetailDto, type InventoryProductDto } from '@barbercue/shared';
import { apiUploadImage } from '../../../lib/api';
import { dayText, invPath, money, post, problemText, qtyText, readDay, readNumber, unitName, useLoaded, useSaver } from '../../../lib/inventory-suite';
import { useInventoryLookups } from '../../../lib/use-inventory-lookups';
import { CardTitle, DashCard, DetailSheet, LinkRow } from '../dashboard/parts';
import { ActivityRow } from './ActivityRow';
import { ActivityTab } from './Activity';
import { RestockSheet, StockOutSheet, type StockTarget } from './StockSheets';
import { Btn, Choices, DateField, Field, LevelTag, Line, Loadable, Notice, NumberField, SelectField, Tag, Thumb, useInv, useInvStyles, useInvText } from './ui';

export function ProductPage({ salonId, productId }: { salonId: string; productId: string }) {
  const data = useLoaded<InventoryProductDetailDto>(invPath(salonId, INVENTORY_PATHS.products, productId, P.detail));
  return <Loadable of={data}>{(d) => <Details d={d} reload={data.reload} />}</Loadable>;
}

function Details({ d, reload }: { d: InventoryProductDetailDto; reload: () => Promise<void> }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const p = d.product;
  const currency = inv.branches.find((b) => b.id === p.salonId)?.currency ?? null;
  const [sheet, setSheet] = useState<'in' | 'out' | 'expired' | 'edit' | 'history' | 'cost' | null>(null);
  const [batch, setBatch] = useState<InventoryBatchDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const q = (v: string) => qtyText(v, p.unit, p.customUnitName, hi);
  const target: StockTarget = { id: p.id, salonId: p.salonId, name: p.name, unit: p.unit, customUnitName: p.customUnitName ?? null, stockOnHand: p.stockOnHand, purchaseUnitName: p.purchaseUnitName, unitsPerPurchaseUnit: p.unitsPerPurchaseUnit, supplierId: p.supplier?.id ?? null, costUnknown: p.costUnknown };
  const done = (text: string) => { setSheet(null); setMessage(text); void reload(); };
  const noCost = p.costUnknown && Number(p.averageUnitCost) === 0;
  const archive = () => Alert.alert(p.isActive ? say('Archive this product?', 'यह उत्पाद आर्काइव करें?') : say('Bring it back?', 'वापस लाएँ?'), say('Stock and history stay saved.', 'स्टॉक और इतिहास सुरक्षित रहेंगे।'), [
    { text: say('Cancel', 'रद्द करें'), style: 'cancel' },
    { text: p.isActive ? say('Archive', 'आर्काइव करें') : say('Bring back', 'वापस लाएँ'), onPress: () => void post(invPath(p.salonId, INVENTORY_PATHS.products, p.id), { isActive: !p.isActive }, {}, 'PATCH').then(() => { setMessage(p.isActive ? say('Archived.', 'आर्काइव हुआ।') : say('Back in your products.', 'वापस आ गया।')); return reload(); }).catch((e) => setMessage(problemText(e, say))) },
  ]);
  const purchase = d.lastPurchase;
  return (
    <View style={s.gap}>
      <View style={s.row}>
        <Thumb url={p.imageUrl ?? null} name={p.name} size={84} />
        <View style={s.flex}>
          <Text accessibilityRole="header" style={s.h2}>{p.name}</Text>
          <Text style={s.small}>{[p.brand, p.category?.name].filter(Boolean).join(' · ') || say('No category', 'श्रेणी नहीं')}</Text>
          <Text style={s.small}>{[p.sku ? `SKU ${p.sku}` : null, p.barcode ? `${say('Barcode', 'बारकोड')} ${p.barcode}` : null].filter(Boolean).join(' · ')}</Text>
          <View style={[s.wrap, { marginTop: 4 }]}><LevelTag level={d.row.level} />{!p.isActive ? <Tag tone="warning" text={say('Archived', 'आर्काइव')} /> : null}</View>
        </View>
      </View>
      {message ? <Notice tone="good" text={message} action={{ title: 'OK', onPress: () => setMessage(null) }} /> : null}
      {d.pendingApprovals ? <Notice tone="warning" text={`${d.pendingApprovals} ${say(d.pendingApprovals === 1 ? 'change waits for the owner’s approval.' : 'changes wait for the owner’s approval.', 'बदलाव मालिक की मंज़ूरी के इंतज़ार में हैं।')}`} action={{ title: say('Open', 'खोलें'), onPress: () => inv.go({ page: 'approvals', salonId: p.salonId }) }} /> : null}
      <DashCard>
        <View style={s.between}>
          <View style={s.flex}><Text style={s.muted}>{say('In stock', 'स्टॉक में')}</Text><Text style={s.big} numberOfLines={1} adjustsFontSizeToFit>{q(p.stockOnHand)}</Text></View>
          <View><Text style={[s.muted, s.right]}>{say('Reorder at', 'इतने पर मँगाएँ')}</Text><Text style={[s.bodyBold, s.right]}>{q(p.reorderThreshold)}</Text></View>
        </View>
        {Number(d.row.expiredStock) > 0 ? <Notice tone="critical" text={`${q(d.row.expiredStock)} ${say('expired. Usable:', 'एक्सपायर। इस्तेमाल लायक़:')} ${q(d.row.usableStock)}`} action={{ title: say('Write off', 'हटाएँ'), onPress: () => setSheet('expired') }} /> : null}
        {Number(d.onOrder) > 0 ? <Text style={s.small}>{`${q(d.onOrder)} ${say('on order', 'ऑर्डर पर')}`}</Text> : null}
      </DashCard>
      <DashCard>
        <View style={s.grid}>
          <Figure label={say('Cost', 'लागत')} value={noCost ? say('Not known', 'पता नहीं') : money(p.averageUnitCost, currency)} />
          <Figure label={say('Selling price', 'बिक्री मूल्य')} value={p.sellingPrice ? money(p.sellingPrice, currency) : '—'} />
          <Figure label={say('Stock value', 'स्टॉक मूल्य')} value={noCost ? '—' : money(d.row.value, currency)} />
          <Figure label={say('Gross profit', 'कुल मुनाफ़ा')} value={d.grossProfit ? `${money(d.grossProfit.amount, currency)} · ${d.grossProfit.percent}%` : '—'} />
        </View>
        {p.costUnknown && mayApproveStock(d.role) ? <Btn small title={say('Add the cost', 'लागत लिखें')} onPress={() => setSheet('cost')} /> : null}
        <Text style={s.small}>{say('Cost is the average of what you paid. Profit is per unit sold.', 'लागत आपकी ख़रीद का औसत है। मुनाफ़ा हर इकाई पर है।')}</Text>
      </DashCard>
      <View style={s.row}>
        <Btn kind="primary" icon="plus" title={say('Stock in', 'स्टॉक जोड़ें')} onPress={() => setSheet('in')} style={s.flex} testID="stock-in" />
        <Btn title={say('Stock out', 'स्टॉक घटाएँ')} onPress={() => setSheet('out')} style={s.flex} testID="stock-out" />
        <Btn title={say('Count', 'गिनें')} onPress={() => inv.go({ page: 'count', productId: p.id, salonId: p.salonId })} style={s.flex} label={say('Count stock', 'स्टॉक गिनें')} />
      </View>
      {p.usage && p.usage !== 'PROFESSIONAL' ? <Btn icon="cart" title={say('Sell to a customer', 'ग्राहक को बेचें')} onPress={() => inv.go({ page: 'sales', salonId: p.salonId })} /> : null}
      <DashCard>
        <CardTitle icon="returning" title={say('Recent movement', 'हाल के बदलाव')} more={{ label: say('Full history', 'पूरा इतिहास'), onPress: () => setSheet('history') }} />
        {d.recent.length ? d.recent.map((a) => <ActivityRow key={a.id} a={a} currency={currency} product={false} />) : <Text style={s.muted}>{say('No stock changes yet.', 'अभी कोई बदलाव नहीं।')}</Text>}
      </DashCard>
      <DashCard>
        <CardTitle icon="calendar" title={say('Batches and expiry', 'बैच और एक्सपायरी')} />
        {d.batches.length === 0 ? <Text style={s.muted}>{say('No stock to show.', 'दिखाने को स्टॉक नहीं।')}</Text> : null}
        {d.batches.map((b) => (
          <View key={b.id} style={s.item}>
            <View style={s.flex}>
              <Text style={s.body}>{b.batchNumber ? `${say('Batch', 'बैच')} ${b.batchNumber}` : say('No batch number', 'बैच नंबर नहीं')}</Text>
              <Text style={s.small}>{[b.useBy ? `${say('Use by', 'कब तक')} ${dayText(b.useBy, locale)}` : say('No expiry date', 'एक्सपायरी नहीं लिखी'), b.openedOn ? `${say('opened', 'खोला')} ${dayText(b.openedOn, locale)}` : null, b.unitCost ? money(b.unitCost, currency) : null].filter(Boolean).join(' · ')}</Text>
              {b.expired ? <Tag tone="critical" text={say('Expired, do not use', 'एक्सपायर, इस्तेमाल न करें')} /> : null}
            </View>
            <Text style={s.bodyBold}>{q(b.remaining)}</Text>
            <Btn small title={say('Edit', 'बदलें')} label={`${say('Edit batch', 'बैच बदलें')} ${b.batchNumber ?? ''}`} onPress={() => setBatch(b)} />
          </View>
        ))}
        {d.batches.length > 1 ? <Text style={s.small}>{say('The earliest expiry is used first.', 'जो पहले एक्सपायर हो, वह पहले निकलता है।')}</Text> : null}
      </DashCard>
      <DashCard>
        <LinkRow icon="receipt" title={purchase?.supplierName ?? p.supplier?.name ?? say('No supplier yet', 'अभी सप्लायर नहीं')} note={purchase ? [purchase.invoiceNumber ? `${say('Invoice', 'बिल')} ${purchase.invoiceNumber}` : null, dayText(purchase.on, locale), purchase.unitCost ? money(purchase.unitCost, currency) : null].filter(Boolean).join(' · ') : say('Not bought through FastQue yet', 'अभी FastQue में ख़रीद दर्ज नहीं')} onPress={() => (purchase?.purchaseId ? inv.go({ page: 'purchase', purchaseId: purchase.purchaseId, salonId: p.salonId }) : p.supplier ? inv.go({ page: 'supplier', supplierId: p.supplier.id, salonId: p.salonId }) : setSheet('edit'))} />
        <LinkRow icon="scissors" title={say('Service recipes', 'सेवा रेसिपी')} value={String(d.recipes.length)} note={d.recipes.map((r) => `${r.serviceName}: ${qtyText(r.quantity, r.unit, null, hi)}${r.autoDeduct ? ` (${say('automatic', 'अपने आप')})` : ''}`).join(', ') || say('Not linked to a service', 'किसी सेवा से जुड़ा नहीं')} onPress={() => inv.go({ page: 'recipes', salonId: p.salonId })} />
        {d.branchStock.map((b) => <LinkRow key={b.productId} icon="shop" title={b.salonName} value={q(b.stockOnHand)} onPress={() => inv.go({ page: 'product', productId: b.productId, salonId: b.salonId })} />)}
        {inv.branches.length > 1 ? <LinkRow icon="transfer" title={say('Transfer to another branch', 'दूसरी शाखा में भेजें')} onPress={() => inv.go({ page: 'transfer-new', productId: p.id, salonId: p.salonId })} /> : null}
        <LinkRow icon="edit" title={say('Edit details', 'विवरण बदलें')} onPress={() => setSheet('edit')} />
        <LinkRow icon="box" title={p.isActive ? say('Archive product', 'उत्पाद आर्काइव करें') : say('Bring back', 'वापस लाएँ')} onPress={archive} last />
      </DashCard>

      <RestockSheet target={sheet === 'in' ? target : null} onClose={() => setSheet(null)} onDone={done} />
      <StockOutSheet target={sheet === 'out' || sheet === 'expired' ? target : null} first={sheet === 'expired' ? 'EXPIRY' : 'CONSUMPTION'} role={d.role} batches={d.batches.map((b) => ({ id: b.id, expired: b.expired, remaining: b.remaining, label: [b.batchNumber ?? say('No number', 'नंबर नहीं'), b.useBy ? dayText(b.useBy, locale) : null, b.expired ? say('expired', 'एक्सपायर') : null].filter(Boolean).join(' · ') }))} onClose={() => setSheet(null)} onDone={done} onSell={p.usage && p.usage !== 'PROFESSIONAL' ? () => { setSheet(null); inv.go({ page: 'sales', salonId: p.salonId }); } : undefined} />
      <DetailSheet visible={sheet === 'history'} title={`${say('History', 'इतिहास')} · ${p.name}`} onClose={() => setSheet(null)}>{sheet === 'history' ? <ActivityTab productId={p.id} salonId={p.salonId} /> : null}</DetailSheet>
      {sheet === 'edit' ? <EditSheet p={p} onClose={() => setSheet(null)} onDone={() => done(say('Details saved.', 'विवरण सेव हुआ।'))} /> : null}
      {sheet === 'cost' ? <CostSheet p={p} onClose={() => setSheet(null)} onDone={() => done(say('Cost saved.', 'लागत सेव हुई।'))} /> : null}
      {batch ? <BatchSheet p={p} batch={batch} onClose={() => setBatch(null)} onDone={() => { setBatch(null); done(say('Batch saved.', 'बैच सेव हुआ।')); }} /> : null}
    </View>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  const s = useInvStyles();
  return <View accessible accessibilityLabel={`${label}: ${value}`} style={s.half}><Text style={s.muted}>{label}</Text><Text style={s.bodyBold} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{value}</Text></View>;
}

function CostSheet({ p, onClose, onDone }: { p: InventoryProductDto; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const [text, setText] = useState('');
  const n = readNumber(text, 2);
  return (
    <DetailSheet visible title={say('Add the cost', 'लागत लिखें')} onClose={onClose} footer={<Btn kind="primary" title={say('Save cost', 'लागत सेव करें')} loading={save.busy} onPress={() => (n === null || n === undefined ? save.setError(say('Enter an amount.', 'रकम लिखें।')) : void save.run((h) => post(invPath(p.salonId, INVENTORY_PATHS.products, p.id, P.cost), { unitCost: n }, h, 'PUT'), onDone))} />}>
      <Text style={s.muted}>{say('This can be set once. After that the cost changes only with new purchases, so your reports stay true.', 'यह एक बार लिखा जा सकता है। इसके बाद लागत सिर्फ़ नई ख़रीद से बदलती है, ताकि रिपोर्ट सही रहे।')}</Text>
      <NumberField label={`${say('Cost of one', 'एक की लागत')} (${unitName(p.unit, p.customUnitName, hi)})`} value={text} onChange={setText} />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

const show = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('/') : '');
function BatchSheet({ p, batch: b, onClose, onDone }: { p: InventoryProductDto; batch: InventoryBatchDto; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const [f, setF] = useState({ number: b.batchNumber ?? '', made: show(b.manufacturedOn), expiry: show(b.expiryDate), opened: show(b.openedOn), part: '' });
  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  const submit = () => {
    const [made, expiry, opened, part] = [readDay(f.made), readDay(f.expiry), readDay(f.opened), readNumber(f.part)];
    if (made === undefined || expiry === undefined || opened === undefined) return save.setError(say('Check the dates.', 'तारीख़ें देख लें।'));
    if (part === undefined) return save.setError(say('Check how much was opened.', 'कितना खोला, यह देख लें।'));
    void save.run((h) => post(invPath(p.salonId, P.batches, b.id), { batchNumber: f.number.trim() || null, manufacturedOn: made, expiryDate: expiry, openedOn: opened, ...(opened && part ? { openedQuantity: part } : {}) }, h, 'PATCH'), onDone);
  };
  return (
    <DetailSheet visible title={say('Batch', 'बैच')} onClose={onClose} footer={<Btn kind="primary" title={say('Save', 'सेव करें')} loading={save.busy} onPress={submit} />}>
      <Text style={s.muted}>{`${qtyText(b.remaining, p.unit, p.customUnitName, hi)} ${say('left in this batch', 'इस बैच में बचा')}`}</Text>
      <Field label={say('Batch number', 'बैच नंबर')} value={f.number} onChange={(number) => set({ number })} max={60} />
      <DateField label={say('Manufactured on', 'बनने की तारीख़')} value={f.made} onChange={(made) => set({ made })} />
      <DateField label={say('Expiry date', 'एक्सपायरी तारीख़')} value={f.expiry} onChange={(expiry) => set({ expiry })} />
      <DateField label={say('Opened on', 'कब खोला')} value={f.opened} onChange={(opened) => set({ opened })} hint={p.shelfLifeAfterOpeningDays ? `${say('Good for', 'चलेगा')} ${p.shelfLifeAfterOpeningDays} ${say('days after opening', 'दिन, खोलने के बाद')}` : say('Set “days after opening” in the details to track this.', 'इसके लिए विवरण में “खोलने के बाद दिन” भरें।')} />
      {f.opened && !b.openedOn ? <NumberField label={say('How much was opened', 'कितना खोला')} value={f.part} onChange={(part) => set({ part })} hint={say('The rest stays sealed. Leave empty if all of it was opened.', 'बाकी बंद रहेगा। सब खोला है तो ख़ाली छोड़ें।')} /> : null}
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}

/** Picks a photo from the phone and stores it with the shop's product pictures. */
export async function pickProductPhoto(salonId: string): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  const { url } = await apiUploadImage<{ url: string }>(invPath(salonId, CATALOG_PATHS.catalog, CATALOG_PATHS.images), { uri: asset.uri, name: asset.fileName ?? 'product.jpg', type: asset.mimeType ?? 'image/jpeg' });
  return url;
}

function EditSheet({ p, onClose, onDone }: { p: InventoryProductDto; onClose: () => void; onDone: () => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const lookups = useInventoryLookups(p.salonId);
  const n = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)));
  const [f, setF] = useState({ name: p.name, brand: p.brand ?? '', sku: p.sku ?? '', categoryId: p.category?.id ?? null, supplierId: p.supplier?.id ?? null, usage: p.usage ?? 'PROFESSIONAL', price: n(p.sellingPrice), min: n(p.reorderThreshold), reorder: n(p.reorderQuantity), packName: p.purchaseUnitName ?? '', perPack: n(p.unitsPerPurchaseUnit), life: n(p.shelfLifeAfterOpeningDays), mrp: n(p.mrp), gst: n(p.gstRatePercent), hsn: p.hsnCode ?? '', discount: n(p.discountPercent), place: p.storageLocation ?? '', imageUrl: p.imageUrl ?? null });
  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  const [uploading, setUploading] = useState(false);
  const submit = () => {
    const nums = { sellingPrice: readNumber(f.price, 2), reorderThreshold: readNumber(f.min), reorderQuantity: readNumber(f.reorder), unitsPerPurchaseUnit: readNumber(f.perPack), shelfLifeAfterOpeningDays: readNumber(f.life, 0), mrp: readNumber(f.mrp, 2), gstRatePercent: readNumber(f.gst, 2), discountPercent: readNumber(f.discount, 2) };
    if (!f.name.trim()) return save.setError(say('Enter the product name.', 'उत्पाद का नाम लिखें।'));
    if (Object.values(nums).includes(undefined)) return save.setError(say('Check the numbers: use digits only.', 'संख्याएँ देखें: सिर्फ़ अंक लिखें।'));
    void save.run(async (h) => {
      if (f.name.trim() !== p.name) await post(invPath(p.salonId, INVENTORY_PATHS.products, p.id), { name: f.name.trim() }, h, 'PATCH');
      await post(invPath(p.salonId, INVENTORY_PATHS.products, p.id, P.detail), { ...nums, reorderThreshold: nums.reorderThreshold ?? 0, reorderQuantity: nums.reorderQuantity || null, unitsPerPurchaseUnit: nums.unitsPerPurchaseUnit || null, shelfLifeAfterOpeningDays: nums.shelfLifeAfterOpeningDays || null, brand: f.brand.trim() || null, sku: f.sku.trim() || null, categoryId: f.categoryId, supplierId: f.supplierId, usage: f.usage, purchaseUnitName: f.packName.trim() || null, hsnCode: f.hsn.trim() || null, storageLocation: f.place.trim() || null, ...(f.imageUrl !== (p.imageUrl ?? null) ? { imageUrl: f.imageUrl } : {}) }, h, 'PATCH');
    }, onDone);
  };
  return (
    <DetailSheet visible title={say('Edit details', 'विवरण बदलें')} onClose={onClose} footer={<Btn kind="primary" title={say('Save details', 'विवरण सेव करें')} loading={save.busy} onPress={submit} />}>
      <Text style={s.muted}>{say('Stock is not changed here. Use Stock in, Stock out or Count.', 'यहाँ स्टॉक नहीं बदलता। उसके लिए स्टॉक जोड़ें, घटाएँ या गिनें।')}</Text>
      <View style={s.row}><Thumb url={f.imageUrl} name={f.name} size={64} /><Btn icon="photo" title={say('Choose photo', 'फ़ोटो चुनें')} loading={uploading} onPress={() => { setUploading(true); void pickProductPhoto(p.salonId).then((url) => { if (url) set({ imageUrl: url }); }).catch((e) => save.setError(problemText(e, say))).finally(() => setUploading(false)); }} /></View>
      <Field required label={say('Product name', 'उत्पाद का नाम')} value={f.name} onChange={(name) => set({ name })} max={120} />
      <Field label={say('Brand', 'ब्रांड')} value={f.brand} onChange={(brand) => set({ brand })} max={120} />
      <Field label="SKU" value={f.sku} onChange={(sku) => set({ sku })} max={80} />
      <SelectField label={say('Category', 'श्रेणी')} value={f.categoryId} none={say('No category', 'श्रेणी नहीं')} options={lookups.categories.map((c) => ({ id: c.id, label: c.name }))} onChange={(categoryId) => set({ categoryId })} />
      <SelectField label={say('Usual supplier', 'आम सप्लायर')} value={f.supplierId} none={say('No supplier', 'सप्लायर नहीं')} options={lookups.suppliers.map((x) => ({ id: x.id, label: x.name }))} onChange={(supplierId) => set({ supplierId })} />
      <Choices label={say('Used for', 'किसके लिए')} value={f.usage} onChange={(usage) => set({ usage })} items={[{ id: 'PROFESSIONAL', label: say('Salon use', 'सैलून') }, { id: 'RETAIL', label: say('Retail', 'बिक्री') }, { id: 'BOTH', label: say('Both', 'दोनों') }]} />
      <NumberField label={say('Selling price', 'बिक्री मूल्य')} value={f.price} onChange={(price) => set({ price })} />
      <NumberField label={say('Minimum stock', 'न्यूनतम स्टॉक')} value={f.min} onChange={(min) => set({ min })} suffix={unitName(p.unit, p.customUnitName, hi)} />
      <NumberField label={say('Usual order quantity', 'आम ऑर्डर मात्रा')} value={f.reorder} onChange={(reorder) => set({ reorder })} suffix={unitName(p.unit, p.customUnitName, hi)} />
      <Field label={say('Bought in (box, carton…)', 'किसमें आता है (डिब्बा, कार्टन…)')} value={f.packName} onChange={(packName) => set({ packName })} max={30} />
      <NumberField label={say('How many in one', 'एक में कितने')} value={f.perPack} onChange={(perPack) => set({ perPack })} suffix={unitName(p.unit, p.customUnitName, hi)} />
      <NumberField label={say('Good for days after opening', 'खोलने के बाद कितने दिन चलता है')} value={f.life} onChange={(life) => set({ life })} />
      <NumberField label="MRP" value={f.mrp} onChange={(mrp) => set({ mrp })} />
      <NumberField label="GST %" value={f.gst} onChange={(gst) => set({ gst })} />
      <Field label="HSN" value={f.hsn} onChange={(hsn) => set({ hsn })} max={8} keyboard="number-pad" />
      <NumberField label={say('Discount %', 'छूट %')} value={f.discount} onChange={(discount) => set({ discount })} />
      <Field label={say('Where it is kept', 'कहाँ रखा है')} value={f.place} onChange={(place) => set({ place })} max={80} />
      <Line label={say('Counted in', 'गिनती')} value={unitName(p.unit, p.customUnitName, hi)} />
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
    </DetailSheet>
  );
}
