import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { INVENTORY_SUITE_PATHS as P, InventorySuiteErrorCode, InventoryUnit, parseSpokenProduct, stockUnitsFrom, type DuplicateCandidateDto, type InventoryProductDto, type InvoiceDraftDto, type QuickAddProductInput, type VoiceDraft } from '@barbercue/shared';
import { apiFetch, apiUploadImage, ApiError } from '../../../lib/api';
import { invPath, post, problemText, qtyText, readDay, readNumber, unitName, useSaver } from '../../../lib/inventory-suite';
import { createNativeRecognizer, requestVoicePermission, VOICE_LANGS, voiceModulePresent, type VoiceLang } from '../../../lib/native-voice';
import type { RecognizerLike } from '../../../lib/voice-conversation';
import { useInventoryLookups } from '../../../lib/use-inventory-lookups';
import type { AddDraft } from '../../../navigation/inventory-pages';
import { DetailSheet } from '../dashboard/parts';
import { pickProductPhoto } from './ProductDetails';
import { RestockSheet, type StockTarget } from './StockSheets';
import { BranchPicker, Btn, Choices, DateField, Field, Fold, Notice, NumberField, SelectField, Thumb, useInv, useInvStyles, useInvText } from './ui';

type Usage = 'PROFESSIONAL' | 'RETAIL' | 'BOTH';
const UNITS = Object.values(InventoryUnit);
const clean = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '' : String(Number(v)));

function formFrom(d: AddDraft | undefined) {
  const v = d?.voice;
  return {
    name: d?.name ?? v?.name ?? '', quantity: clean(v?.quantity), unit: (v?.unit ?? 'EACH') as InventoryUnit, customUnit: '', cost: clean(v?.unitCost), costUnknown: false, usage: (v?.usage ?? 'PROFESSIONAL') as Usage, price: clean(v?.sellingPrice), imageUrl: d?.imageUrl ?? null as string | null,
    brand: d?.brand ?? '', sku: '', barcode: d?.barcode ?? '', categoryId: null as string | null, categoryName: null as string | null,
    packName: '', perPack: '', packed: false, contentSize: clean(d?.contentSize), contentUnit: (d?.contentUnit ?? '') as InventoryUnit | '',
    min: '', reorder: '', supplierId: null as string | null, supplierName: null as string | null, bought: '', invoice: '',
    batch: '', made: '', expiry: '', life: '', mrp: clean(d?.mrp), gst: clean(d?.gstRatePercent), hsn: d?.hsnCode ?? '', discount: '', place: '',
  };
}

export function AddProductPage({ salonId, draft }: { salonId: string; draft?: AddDraft }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const save = useSaver(say);
  const lookups = useInventoryLookups(salonId);
  const [f, setF] = useState(() => formFrom(draft));
  const [linked, setLinked] = useState(draft?.globalProductId ?? null);
  const [source, setSource] = useState(draft?.source ?? null);
  const [heard, setHeard] = useState(draft?.voice?.heard ?? null);
  const [talking, setTalking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [twins, setTwins] = useState<DuplicateCandidateDto[]>([]);
  const [allow, setAllow] = useState(false);
  const [restock, setRestock] = useState<StockTarget | null>(null);
  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));
  // Categories and suppliers belong to one shop: a change of shop clears them, the rest stays typed.
  const shop = useRef(salonId);
  useEffect(() => { if (shop.current === salonId) return; shop.current = salonId; setTwins([]); setF((v) => ({ ...v, categoryId: null, supplierId: null })); }, [salonId]);
  const unit = f.unit === 'OTHER' && f.customUnit.trim() ? f.customUnit.trim() : unitName(f.unit, null, hi);

  // A product they may already have is shown as soon as the name or barcode is filled in.
  const check = async () => {
    if (f.name.trim().length < 3 && !f.barcode.trim() && !f.sku.trim()) return;
    const q = new URLSearchParams({ ...(f.name.trim() ? { name: f.name.trim() } : {}), ...(f.barcode.trim() ? { barcode: f.barcode.trim() } : {}), ...(f.sku.trim() ? { sku: f.sku.trim() } : {}) });
    try { setTwins(await apiFetch<DuplicateCandidateDto[]>(`${invPath(salonId, P.duplicates)}?${q}`)); } catch { /* the server checks again when saving */ }
  };
  const n = readNumber(f.quantity), perPack = readNumber(f.perPack), cost = readNumber(f.cost, 2);
  const packed = f.packed && !!perPack;
  const units = n ? (packed ? stockUnitsFrom(n, perPack!) : n) : 0;

  const submit = () => {
    const numbers = { price: readNumber(f.price, 2), min: readNumber(f.min), reorder: readNumber(f.reorder), life: readNumber(f.life, 0), mrp: readNumber(f.mrp, 2), gst: readNumber(f.gst, 2), discount: readNumber(f.discount, 2), size: readNumber(f.contentSize) };
    const dates = { bought: readDay(f.bought), made: readDay(f.made), expiry: readDay(f.expiry) };
    if (!f.name.trim()) return save.setError(say('Enter the product name.', 'उत्पाद का नाम लिखें।'));
    if (f.unit === 'OTHER' && !f.customUnit.trim()) return save.setError(say('Name your own unit.', 'अपनी इकाई का नाम लिखें।'));
    if ([n, perPack, cost, ...Object.values(numbers)].includes(undefined)) return save.setError(say('Check the numbers: use digits only.', 'संख्याएँ देखें: सिर्फ़ अंक लिखें।'));
    if (Object.values(dates).includes(undefined)) return save.setError(say('Check the dates.', 'तारीख़ें देख लें।'));
    if (units > 0 && cost === null && !f.costUnknown) return save.setError(say('Enter the purchase cost, or choose “Cost not known”.', 'ख़रीद लागत लिखें, या “लागत पता नहीं” चुनें।'));
    const body: QuickAddProductInput = {
      name: f.name.trim(), unit: f.unit, usage: f.usage, quantity: units, customUnitName: f.unit === 'OTHER' ? f.customUnit.trim() : null,
      unitCost: units > 0 && !f.costUnknown && cost != null ? Math.round((packed ? cost / perPack! : cost) * 10000) / 10000 : null, costUnknown: units > 0 && f.costUnknown,
      sellingPrice: numbers.price, imageUrl: f.imageUrl, brand: f.brand.trim() || null, sku: f.sku.trim() || null, barcode: f.barcode.trim() || null, globalProductId: f.barcode.trim() ? null : linked,
      categoryId: f.categoryId, categoryName: f.categoryName, supplierId: f.supplierId, supplierName: f.supplierName,
      purchaseUnitName: f.packName.trim() || null, unitsPerPurchaseUnit: perPack || null, contentSize: numbers.size && f.contentUnit ? numbers.size : null, contentUnit: numbers.size && f.contentUnit ? f.contentUnit : null,
      reorderThreshold: numbers.min ?? 0, reorderQuantity: numbers.reorder || null, purchasedOn: dates.bought, invoiceNumber: f.invoice.trim() || null, batchNumber: f.batch.trim() || null, manufacturedOn: dates.made, expiryDate: dates.expiry,
      shelfLifeAfterOpeningDays: numbers.life || null, mrp: numbers.mrp, gstRatePercent: numbers.gst, hsnCode: f.hsn.trim() || null, discountPercent: numbers.discount, storageLocation: f.place.trim() || null, allowDuplicate: allow,
    };
    void save.run(
      (h) => post<{ product: InventoryProductDto }>(invPath(salonId, P.quickAdd), body, h),
      (r) => inv.swap({ page: 'product', productId: r.product.id, salonId }),
      (e) => {
        const list = e instanceof ApiError && e.code === InventorySuiteErrorCode.DUPLICATE_PRODUCT ? (e.details as { duplicates?: DuplicateCandidateDto[] } | undefined)?.duplicates : undefined;
        if (list?.length) setTwins(list);
        return false;
      },
    );
  };
  const applyVoice = (v: VoiceDraft) => { setTalking(false); setHeard(v.heard); setSource('voice'); set({ ...(v.name ? { name: v.name } : {}), ...(v.quantity ? { quantity: String(v.quantity) } : {}), ...(v.unit ? { unit: v.unit } : {}), ...(v.unitCost !== null ? { cost: String(v.unitCost), costUnknown: false } : {}), ...(v.sellingPrice !== null ? { price: String(v.sellingPrice) } : {}), ...(v.usage ? { usage: v.usage } : {}) }); };
  const note = source === 'catalog' ? say('Filled in from the FastQue catalogue. Check it, then add quantity and cost.', 'FastQue सूची से भरा गया। जाँचें, फिर मात्रा और लागत लिखें।')
    : source === 'outside' ? say('Filled in from Open Beauty Facts, a public product list. Please check it against the pack.', 'Open Beauty Facts नाम की सार्वजनिक सूची से भरा गया। पैक से मिला लें।')
    : source === 'unknown-barcode' ? say('This barcode is new to FastQue. Fill in the details from the pack.', 'यह बारकोड FastQue में नया है। पैक देखकर विवरण भरें।')
    : source === 'voice' ? `${say('Heard', 'सुना')}: “${heard}”. ${say('Check it before saving.', 'सेव करने से पहले जाँचें।')}` : null;

  return (
    <View style={s.gap}>
      <BranchPicker />
      <View style={s.row}>
        <Btn icon="scan" title={say('Scan', 'स्कैन')} onPress={() => inv.swap({ page: 'scan', salonId })} style={s.flex} />
        <Btn icon="receipt" title={say('Invoice', 'बिल')} onPress={() => inv.swap({ page: 'invoice', salonId })} style={s.flex} />
        <Btn icon="mic" title={say('Voice', 'आवाज़')} onPress={() => setTalking(true)} style={s.flex} />
      </View>
      {note ? <Notice text={note} /> : null}
      <View style={s.row}>
        <Thumb url={f.imageUrl} name={f.name} size={64} />
        <Btn icon="photo" title={f.imageUrl ? say('Change photo', 'फ़ोटो बदलें') : say('Add photo (optional)', 'फ़ोटो जोड़ें (ज़रूरी नहीं)')} loading={uploading} onPress={() => { setUploading(true); void pickProductPhoto(salonId).then((url) => { if (url) set({ imageUrl: url }); }).catch((e) => save.setError(problemText(e, say))).finally(() => setUploading(false)); }} style={s.flex} />
      </View>
      <Field testID="add-name" required label={say('Product name', 'उत्पाद का नाम')} value={f.name} onChange={(name) => { set({ name }); setAllow(false); }} max={120} />
      {f.name.trim().length >= 3 && !twins.length ? <Btn small title={say('Check if I already have it', 'देखें कि पहले से है या नहीं')} onPress={() => void check()} style={{ alignSelf: 'flex-start' }} /> : null}
      {twins.length && !allow ? (
        <View style={s.card}>
          <Text style={s.bodyBold}>{say('You may already have this', 'शायद यह पहले से है')}</Text>
          {twins.map((t) => (
            <View key={t.id} style={s.item}>
              <View style={s.flex}><Text style={s.body}>{t.name}</Text><Text style={s.small}>{[t.brand, qtyText(t.stockOnHand, t.unit, t.customUnitName, hi)].filter(Boolean).join(' · ')}</Text></View>
              <Btn small kind="primary" title={say('Add stock', 'स्टॉक जोड़ें')} onPress={() => setRestock({ id: t.id, salonId, name: t.name, unit: t.unit, customUnitName: t.customUnitName, stockOnHand: t.stockOnHand })} />
            </View>
          ))}
          {twins.every((t) => t.match === 'NAME' || t.match === 'SIMILAR') ? <Btn small title={say('It is different, add it', 'यह अलग है, जोड़ें')} onPress={() => { setAllow(true); save.setError(null); }} /> : null}
        </View>
      ) : null}
      <View style={[s.row, { alignItems: 'flex-start' }]}>
        <View style={s.flex}><NumberField testID="add-quantity" label={`${say('Quantity now', 'अभी मात्रा')}${packed ? ` (${f.packName || say('packs', 'पैक')})` : ''}`} value={f.quantity} onChange={(quantity) => set({ quantity })} hint={packed && units ? `= ${units} ${unit}` : undefined} /></View>
        <View style={s.flex}><SelectField label={say('Unit', 'इकाई')} value={f.unit} options={UNITS.map((u) => ({ id: u, label: u === 'OTHER' ? say('My own unit', 'अपनी इकाई') : unitName(u, null, hi) }))} onChange={(u) => u && set({ unit: u as InventoryUnit })} /></View>
      </View>
      {f.unit === 'OTHER' ? <Field required label={say('Name of your unit', 'अपनी इकाई का नाम')} value={f.customUnit} onChange={(customUnit) => set({ customUnit })} max={30} /> : null}
      {f.costUnknown ? null : <NumberField testID="add-cost" label={`${say('Purchase cost of one', 'एक की ख़रीद लागत')} (${packed ? f.packName || say('pack', 'पैक') : unit})`} value={f.cost} onChange={(v) => set({ cost: v })} />}
      <Btn small title={f.costUnknown ? say('Enter the cost instead', 'लागत लिखें') : say('Cost not known', 'लागत पता नहीं')} onPress={() => set({ costUnknown: !f.costUnknown, cost: '' })} style={{ alignSelf: 'flex-start' }} />
      {f.costUnknown ? <Text style={s.small}>{say('It will be left out of the stock value until you add the cost.', 'लागत लिखने तक यह स्टॉक मूल्य में नहीं गिना जाएगा।')}</Text> : null}
      <Choices label={say('Used for', 'किसके लिए')} value={f.usage} onChange={(usage) => set({ usage })} items={[{ id: 'PROFESSIONAL', label: say('Salon use', 'सैलून') }, { id: 'RETAIL', label: say('Retail', 'बिक्री') }, { id: 'BOTH', label: say('Both', 'दोनों') }]} />
      {f.usage !== 'PROFESSIONAL' ? <NumberField label={`${say('Selling price of one', 'एक का बिक्री मूल्य')} (${unit})`} value={f.price} onChange={(price) => set({ price })} /> : null}

      <Fold title={say('Brand, SKU, barcode, category', 'ब्रांड, SKU, बारकोड, श्रेणी')} note={[f.brand, f.barcode, f.categoryName].filter(Boolean).join(' · ')} open={!!f.barcode}>
        <Field label={say('Brand', 'ब्रांड')} value={f.brand} onChange={(brand) => set({ brand })} max={120} />
        <Field label="SKU" value={f.sku} onChange={(sku) => set({ sku })} max={80} />
        <Field testID="add-barcode" label={say('Barcode', 'बारकोड')} value={f.barcode} onChange={(barcode) => { set({ barcode }); setLinked(null); }} keyboard="number-pad" max={60} />
        <SelectField label={say('Category', 'श्रेणी')} value={f.categoryId ?? f.categoryName} none={say('No category', 'श्रेणी नहीं')} options={lookups.categories.map((c) => ({ id: c.id, label: c.name }))} onChange={(categoryId) => set({ categoryId, categoryName: null })} create={(categoryName) => set({ categoryName, categoryId: null })} />
      </Fold>
      <Fold title={say('Buying in boxes or packs', 'डिब्बे या पैक में ख़रीद')} note={perPack ? `1 ${f.packName || say('pack', 'पैक')} = ${perPack} ${unit}` : undefined}>
        <Field label={say('Bought in (box, carton…)', 'किसमें आता है (डिब्बा, कार्टन…)')} value={f.packName} onChange={(packName) => set({ packName })} max={30} />
        <NumberField testID="add-per-pack" label={say('How many in one', 'एक में कितने')} value={f.perPack} onChange={(v) => set({ perPack: v, packed: f.packed || (!f.perPack && !!v) })} suffix={unit} />
        {perPack ? <Choices label={say('The quantity and cost above are for', 'ऊपर की मात्रा और लागत किसकी है')} value={f.packed ? 'pack' : 'unit'} onChange={(v) => set({ packed: v === 'pack' })} items={[{ id: 'pack', label: f.packName || say('Packs', 'पैक') }, { id: 'unit', label: unit }]} /> : null}
        <View style={[s.row, { alignItems: 'flex-start' }]}>
          <View style={s.flex}><NumberField label={say('One unit contains', 'एक इकाई में')} value={f.contentSize} onChange={(contentSize) => set({ contentSize })} hint={say('e.g. 500 ml in a bottle', 'जैसे बोतल में 500 मिली')} /></View>
          <View style={s.flex}><SelectField label={say('of', 'का')} value={f.contentUnit || null} none="—" options={(['MILLILITER', 'LITER', 'GRAM', 'KILOGRAM', 'EACH'] as const).map((u) => ({ id: u, label: unitName(u, null, hi) }))} onChange={(u) => set({ contentUnit: (u ?? '') as InventoryUnit | '' })} /></View>
        </View>
      </Fold>
      <Fold title={say('Minimum stock and reorder', 'न्यूनतम स्टॉक और दोबारा मँगाना')} note={f.min ? `${f.min} ${unit}` : undefined}>
        <NumberField label={say('Warn me at', 'इतने पर बताएँ')} value={f.min} onChange={(min) => set({ min })} suffix={unit} />
        <NumberField label={say('Usual order quantity', 'आम ऑर्डर मात्रा')} value={f.reorder} onChange={(reorder) => set({ reorder })} suffix={unit} />
        <Field label={say('Where it is kept', 'कहाँ रखा है')} value={f.place} onChange={(place) => set({ place })} max={80} />
      </Fold>
      <Fold title={say('Supplier and invoice', 'सप्लायर और बिल')} note={[f.supplierName, f.invoice].filter(Boolean).join(' · ')}>
        <SelectField label={say('Supplier', 'सप्लायर')} value={f.supplierId ?? f.supplierName} none={say('No supplier', 'सप्लायर नहीं')} options={lookups.suppliers.map((x) => ({ id: x.id, label: x.name }))} onChange={(supplierId) => set({ supplierId, supplierName: null })} create={(supplierName) => set({ supplierName, supplierId: null })} />
        <DateField label={say('Bought on', 'कब ख़रीदा')} value={f.bought} onChange={(bought) => set({ bought })} />
        <Field label={say('Invoice number', 'बिल नंबर')} value={f.invoice} onChange={(invoice) => set({ invoice })} max={60} />
      </Fold>
      <Fold title={say('Batch, expiry, MRP and GST', 'बैच, एक्सपायरी, MRP और GST')} note={[f.batch, f.expiry].filter(Boolean).join(' · ')}>
        <Field label={say('Batch number', 'बैच नंबर')} value={f.batch} onChange={(batch) => set({ batch })} max={60} />
        <DateField label={say('Manufactured on', 'बनने की तारीख़')} value={f.made} onChange={(made) => set({ made })} />
        <DateField label={say('Expiry date', 'एक्सपायरी तारीख़')} value={f.expiry} onChange={(expiry) => set({ expiry })} />
        <NumberField label={say('Good for days after opening', 'खोलने के बाद कितने दिन चलता है')} value={f.life} onChange={(life) => set({ life })} />
        <NumberField label="MRP" value={f.mrp} onChange={(mrp) => set({ mrp })} />
        <NumberField label="GST %" value={f.gst} onChange={(gst) => set({ gst })} />
        <Field label="HSN" value={f.hsn} onChange={(hsn) => set({ hsn })} max={8} keyboard="number-pad" />
        <NumberField label={say('Discount %', 'छूट %')} value={f.discount} onChange={(discount) => set({ discount })} />
      </Fold>
      {save.error ? <Notice tone="critical" text={save.error} /> : null}
      <Btn kind="primary" testID="add-save" title={say('Save product', 'उत्पाद सेव करें')} loading={save.busy} onPress={submit} />
      <VoiceSheet visible={talking} onClose={() => setTalking(false)} onUse={applyVoice} />
      <RestockSheet target={restock} onClose={() => setRestock(null)} onDone={() => { const id = restock!.id; setRestock(null); inv.swap({ page: 'product', productId: id, salonId }); }} />
    </View>
  );
}

/** Speech becomes text on the phone; what was understood is shown and nothing is saved from here. */
export function VoiceSheet({ visible, onClose, onUse }: { visible: boolean; onClose: () => void; onUse: (v: VoiceDraft) => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const [lang, setLang] = useState<VoiceLang>(hi ? 'hi-IN' : 'en-IN');
  const [text, setText] = useState('');
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mic = useRef<RecognizerLike | null>(null);
  const stop = () => { mic.current?.abort(); mic.current = null; setOn(false); };
  const start = async () => {
    setError(null);
    if (!voiceModulePresent()) return setError(say('This app version cannot listen yet. Update FastQue, or type the sentence below.', 'यह ऐप वर्शन अभी सुन नहीं सकता। FastQue अपडेट करें, या नीचे वाक्य लिखें।'));
    if ((await requestVoicePermission()) !== 'granted') return setError(say('The microphone is not allowed for FastQue. Allow it in the phone settings, or type below.', 'FastQue को माइक की इजाज़त नहीं है। फ़ोन की सेटिंग में दें, या नीचे लिखें।'));
    const r = createNativeRecognizer();
    mic.current = r;
    r.lang = lang;
    r.continuous = false;
    r.onresult = (e) => setText(Array.from(e.results, (x) => x[0]?.transcript ?? '').join(' ').trim());
    r.onerror = (e) => { if (e.error !== 'aborted') setError(e.error === 'no-speech' ? say('Nothing was heard. Try again.', 'कुछ सुनाई नहीं दिया। फिर कोशिश करें।') : say('Listening did not work. Try again or type below.', 'सुन नहीं पाया। फिर कोशिश करें या नीचे लिखें।')); };
    r.onend = () => setOn(false);
    setText(''); setOn(true);
    r.start();
  };
  const v = text.trim() ? parseSpokenProduct(text) : null;
  return (
    <DetailSheet visible={visible} title={say('Say the product', 'उत्पाद बोलें')} onClose={() => { stop(); onClose(); }} footer={<Btn kind="primary" title={say('Use this', 'यही इस्तेमाल करें')} disabled={!v?.name || on} onPress={() => { stop(); onUse(v!); setText(''); }} />}>
      <Choices value={lang} onChange={setLang} items={VOICE_LANGS} />
      <Text style={s.muted}>{lang === 'hi-IN' ? 'जैसे: “बारह गोल्ड फेशियल किट, 500 रुपये का एक, सैलून के लिए”' : 'For example: “Add twelve gold facial kits at 500 rupees each for salon”'}</Text>
      <Btn kind={on ? 'outline' : 'primary'} icon="mic" title={on ? say('Listening… tap to stop', 'सुन रहा है… रोकने के लिए दबाएँ') : say('Start speaking', 'बोलना शुरू करें')} onPress={() => (on ? mic.current?.stop() : void start())} />
      <Field testID="voice-text" label={say('What was heard (you can correct it)', 'क्या सुना (आप सुधार सकते हैं)')} value={text} onChange={setText} multiline max={500} />
      {error ? <Notice tone="warning" text={error} /> : null}
      {v ? <View style={s.card}>{([[say('Name', 'नाम'), v.name], [say('Quantity', 'मात्रा'), v.quantity === null ? null : `${v.quantity} ${unitName(v.unit ?? 'EACH', null, hi)}`], [say('Cost of one', 'एक की लागत'), v.unitCost], [say('Selling price', 'बिक्री मूल्य'), v.sellingPrice]] as const).map(([k, x]) => <Text key={k} style={s.body}>{`${k}: ${x || x === 0 ? x : say('not said', 'नहीं बोला')}`}</Text>)}</View> : null}
    </DetailSheet>
  );
}

/** Photo of a supplier bill → a list to check. It is read on FastQue's own server and not kept. */
export function InvoicePage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say } = useInvText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const read = async () => {
    setError(null);
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const a = picked.canceled ? null : picked.assets[0];
    if (!a) return;
    setBusy(true);
    try {
      const draft = await apiUploadImage<InvoiceDraftDto>(invPath(salonId, P.invoiceDraft), { uri: a.uri, name: a.fileName ?? 'invoice.jpg', type: a.mimeType ?? 'image/jpeg' }, {}, 'file');
      inv.swap({ page: 'purchase-new', salonId, draft, direct: true });
    } catch (e) { setError(problemText(e, say)); } finally { setBusy(false); }
  };
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Text style={s.body}>{say('Take a straight, sharp photo of the bill with your phone camera, then choose it here. FastQue fills in the list and you check every line before anything is saved.', 'फ़ोन कैमरे से बिल की सीधी, साफ़ फ़ोटो लें, फिर यहाँ चुनें। FastQue सूची भरेगा और सेव होने से पहले आप हर लाइन जाँचेंगे।')}</Text>
      <Btn kind="primary" icon="photo" title={busy ? say('Reading the bill…', 'बिल पढ़ा जा रहा है…') : say('Choose bill photo', 'बिल की फ़ोटो चुनें')} loading={busy} onPress={() => void read()} testID="invoice-pick" />
      <Text style={s.small}>{say('Works with printed bills in English. Handwriting and Hindi print cannot be read yet. The photo is not kept.', 'अंग्रेज़ी में छपे बिल पढ़ता है। हाथ से लिखा या हिंदी में छपा बिल अभी नहीं पढ़ सकता। फ़ोटो रखी नहीं जाती।')}</Text>
      {error ? <Notice tone="critical" text={error} /> : null}
      <Btn icon="edit" title={say('Enter the bill by hand', 'बिल हाथ से भरें')} onPress={() => inv.swap({ page: 'purchase-new', salonId, direct: true })} />
    </View>
  );
}
