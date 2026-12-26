import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { INVENTORY_PATHS, INVENTORY_SUITE_PATHS as P, type StockListDto, type StockListQuery, type StockRowDto, type StockStatusFilter } from '@barbercue/shared';
import { allPath, dayText, invPath, post, problemText, qtyText, useLoaded } from '../../../lib/inventory-suite';
import { useThemeTokens } from '../../../lib/theme-mode';
import { DetailSheet, OwnerIcon } from '../dashboard/parts';
import { RestockSheet, StockOutSheet, type StockTarget } from './StockSheets';
import { Btn, Choices, Empty, FilterChips, IconButton, LevelTag, Loadable, Notice, SelectField, Tag, Thumb, useInv, useInvStyles, useInvText } from './ui';

type Sort = StockListQuery['sort'];
const PAGE = 40;
interface Filters { categoryId: string | null; brand: string | null; supplierId: string | null; usage: '' | 'PROFESSIONAL' | 'RETAIL' | 'BOTH'; archived: boolean; sort: Sort }
const NO_FILTERS: Filters = { categoryId: null, brand: null, supplierId: null, usage: '', archived: false, sort: 'name' };

export const targetOf = (r: StockRowDto): StockTarget => ({ id: r.id, salonId: r.salonId, name: r.name, unit: r.unit, customUnitName: r.customUnitName, stockOnHand: r.stockOnHand, costUnknown: r.costUnknown });

export function ProductsTab({ status, setStatus }: { status: StockStatusFilter; setStatus: (s: StockStatusFilter) => void }) {
  const inv = useInv();
  const s = useInvStyles();
  const { fastQue } = useThemeTokens();
  const { say } = useInvText();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [restock, setRestock] = useState<StockRowDto | null>(null);
  const [out, setOut] = useState<StockRowDto | null>(null);
  const [menu, setMenu] = useState<StockRowDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // Search as they type, once they pause.
  useEffect(() => { const t = setTimeout(() => setQ(draft.trim()), 350); return () => clearTimeout(t); }, [draft]);
  useEffect(() => setLimit(PAGE), [q, status, filters, inv.salonId]);
  const query = { salonId: inv.salonId, q, status, categoryId: filters.categoryId, brand: filters.brand, supplierId: filters.supplierId, usage: filters.usage, archived: filters.archived || undefined, sort: filters.sort };
  const data = useLoaded<StockListDto>(allPath(P.stock, { ...query, limit: Math.min(limit, 100) }));
  // Loading more keeps the rows on screen while the longer list arrives.
  const last = useRef<StockListDto | null>(null);
  if (data.data) last.current = data.data;
  const active = [filters.categoryId, filters.brand, filters.supplierId, filters.usage, filters.archived, filters.sort !== 'name'].filter(Boolean).length;
  const counts = (data.data ?? last.current)?.counts;
  const chip = (id: StockStatusFilter, label: string) => ({ id, label: counts ? `${label} ${counts[id]}` : label });
  const many = !inv.salonId && inv.branches.length > 1;
  const done = (text: string) => { setRestock(null); setOut(null); setMessage(text); void data.reload(); };
  const archive = async (r: StockRowDto) => {
    try {
      await post(invPath(r.salonId, INVENTORY_PATHS.products, r.id), { isActive: !r.isActive }, {}, 'PATCH');
      setMessage(r.isActive ? say('Archived. Its history is kept.', 'आर्काइव हुआ। इतिहास बना रहेगा।') : say('Back in your products.', 'उत्पादों में वापस आ गया।'));
      void data.reload();
    } catch (e) { setMessage(problemText(e, say)); }
  };
  const askArchive = (r: StockRowDto) => {
    setMenu(null);
    if (!r.isActive) return void archive(r);
    Alert.alert(say('Archive this product?', 'यह उत्पाद आर्काइव करें?'), say('It leaves your lists. Stock and history stay saved and you can bring it back.', 'यह सूची से हट जाएगा। स्टॉक और इतिहास सुरक्षित रहेंगे और आप इसे वापस ला सकते हैं।'), [{ text: say('Cancel', 'रद्द करें'), style: 'cancel' }, { text: say('Archive', 'आर्काइव करें'), onPress: () => void archive(r) }]);
  };

  return (
    <View style={s.gap}>
      <View style={s.row}>
        <View style={[s.inputBox, s.flex]}>
          <View style={{ paddingLeft: 12 }}><OwnerIcon name="search" size={18} color={fastQue.textMuted} /></View>
          <TextInput testID="inventory-search" accessibilityLabel={say('Name, SKU or barcode', 'नाम, SKU या बारकोड')} placeholder={say('Name, SKU or barcode', 'नाम, SKU या बारकोड')} placeholderTextColor={fastQue.textMuted} value={draft} onChangeText={setDraft} returnKeyType="search" onSubmitEditing={() => setQ(draft.trim())} maxLength={120} style={s.input} />
        </View>
        <IconButton icon="scan" label={say('Scan barcode', 'बारकोड स्कैन')} onPress={() => inv.go({ page: 'scan' })} />
        <IconButton icon="filter" label={say('Filters and sorting', 'फ़िल्टर और क्रम')} badge={active || undefined} onPress={() => setFiltering(true)} />
      </View>
      <FilterChips value={status} onChange={setStatus} items={[chip('ALL', say('All', 'सभी')), chip('LOW', say('Low', 'कम')), chip('OUT', say('Out', 'ख़त्म')), chip('EXPIRING', say('Expiring', 'एक्सपायर होंगे')), ...(counts?.EXPIRED || status === 'EXPIRED' ? [chip('EXPIRED', say('Expired', 'एक्सपायर'))] : [])]} />
      {message ? <Notice tone="good" text={message} action={{ title: 'OK', onPress: () => setMessage(null) }} /> : null}
      <View style={s.between}>
        <Btn small icon="plus" title={say('Add product', 'उत्पाद जोड़ें')} onPress={() => inv.go({ page: 'add' })} />
        <Btn small icon="receipt" title={say('Import Excel / CSV', 'Excel / CSV से जोड़ें')} onPress={() => inv.go({ page: 'import' })} />
      </View>
      <Loadable of={last.current && !data.data && !data.error ? { ...data, data: last.current } : data}>
        {(d) => d.items.length === 0
          ? <Empty text={q || status !== 'ALL' || active ? say('No product matches.', 'कोई उत्पाद नहीं मिला।') : say('No products yet. Scan a barcode or add your first one.', 'अभी कोई उत्पाद नहीं। बारकोड स्कैन करें या पहला जोड़ें।')} action={q || status !== 'ALL' || active ? undefined : { title: say('Add product', 'उत्पाद जोड़ें'), onPress: () => inv.go({ page: 'add' }) }} />
          : <View>
              {d.items.map((r) => <ProductRow key={r.id} r={r} branch={many} onOpen={() => inv.go({ page: 'product', productId: r.id, salonId: r.salonId })} onRestock={() => setRestock(r)} onMenu={() => setMenu(r)} />)}
              <Text style={[s.small, s.center, { paddingTop: 10 }]}>{`${d.items.length} / ${d.total}`}</Text>
              {d.items.length < d.total && limit < 100 ? <Btn title={say('Show more', 'और दिखाएँ')} loading={data.loading || data.refreshing} onPress={() => setLimit((n) => n + PAGE)} /> : null}
              {d.items.length < d.total && limit >= 100 ? <Text style={[s.small, s.center]}>{say('Search or filter to find the rest.', 'बाकी के लिए खोजें या फ़िल्टर करें।')}</Text> : null}
            </View>}
      </Loadable>

      <DetailSheet visible={filtering} title={say('Filters and sorting', 'फ़िल्टर और क्रम')} onClose={() => setFiltering(false)} footer={<View style={s.row}><Btn title={say('Clear', 'हटाएँ')} onPress={() => setFilters(NO_FILTERS)} style={s.flex} /><Btn kind="primary" title={say('Show', 'दिखाएँ')} onPress={() => setFiltering(false)} style={s.flex} /></View>}>
        <Choices label={say('Sort by', 'क्रम')} value={filters.sort} onChange={(sort) => setFilters((f) => ({ ...f, sort }))} items={[{ id: 'name', label: say('Name', 'नाम') }, { id: 'stock', label: say('Least stock', 'सबसे कम स्टॉक') }, { id: 'value', label: say('Highest value', 'सबसे ज़्यादा मूल्य') }, { id: 'expiry', label: say('Nearest expiry', 'पहले एक्सपायरी') }]} />
        <SelectField label={say('Category', 'श्रेणी')} value={filters.categoryId} none={say('All categories', 'सभी श्रेणियाँ')} options={(d => d?.categories ?? [])(data.data ?? last.current).map((c) => ({ id: c.id, label: c.name }))} onChange={(categoryId) => setFilters((f) => ({ ...f, categoryId }))} />
        <SelectField label={say('Brand', 'ब्रांड')} value={filters.brand} none={say('All brands', 'सभी ब्रांड')} options={(d => d?.brands ?? [])(data.data ?? last.current).map((b) => ({ id: b, label: b }))} onChange={(brand) => setFilters((f) => ({ ...f, brand }))} />
        <SelectField label={say('Supplier', 'सप्लायर')} value={filters.supplierId} none={say('All suppliers', 'सभी सप्लायर')} options={(d => d?.suppliers ?? [])(data.data ?? last.current).map((x) => ({ id: x.id, label: x.name }))} onChange={(supplierId) => setFilters((f) => ({ ...f, supplierId }))} />
        <Choices label={say('Used for', 'किसके लिए')} value={filters.usage} onChange={(usage) => setFilters((f) => ({ ...f, usage }))} items={[{ id: '', label: say('Any', 'कोई भी') }, { id: 'PROFESSIONAL', label: say('Salon use', 'सैलून') }, { id: 'RETAIL', label: say('Retail', 'बिक्री') }, { id: 'BOTH', label: say('Both', 'दोनों') }]} />
        <Choices label={say('Show', 'दिखाएँ')} value={filters.archived ? 'old' : 'now'} onChange={(v) => setFilters((f) => ({ ...f, archived: v === 'old' }))} items={[{ id: 'now', label: say('Current products', 'मौजूदा उत्पाद') }, { id: 'old', label: say('Archived', 'आर्काइव') }]} />
      </DetailSheet>
      <DetailSheet visible={!!menu} title={menu?.name ?? ''} onClose={() => setMenu(null)}>
        {menu ? (
          <>
            <Btn icon="info" title={say('Details', 'विवरण')} onPress={() => { const r = menu; setMenu(null); inv.go({ page: 'product', productId: r.id, salonId: r.salonId }); }} />
            <Btn icon="plus" title={say('Stock in', 'स्टॉक जोड़ें')} onPress={() => { setRestock(menu); setMenu(null); }} />
            <Btn icon="trash" title={say('Stock out', 'स्टॉक घटाएँ')} onPress={() => { setOut(menu); setMenu(null); }} />
            <Btn icon="count" title={say('Count stock', 'स्टॉक गिनें')} onPress={() => { const r = menu; setMenu(null); inv.go({ page: 'count', productId: r.id, salonId: r.salonId }); }} />
            <Btn icon="box" title={menu.isActive ? say('Archive', 'आर्काइव करें') : say('Bring back', 'वापस लाएँ')} onPress={() => askArchive(menu)} />
          </>
        ) : null}
      </DetailSheet>
      <RestockSheet target={restock ? targetOf(restock) : null} onClose={() => setRestock(null)} onDone={done} />
      <StockOutSheet target={out ? targetOf(out) : null} role={inv.branches.find((b) => b.id === out?.salonId)?.role ?? inv.role} onClose={() => setOut(null)} onDone={done} onSell={out && out.usage !== 'PROFESSIONAL' ? () => { const r = out; setOut(null); inv.go({ page: 'sales', salonId: r.salonId }); } : undefined} />
    </View>
  );
}

function ProductRow({ r, branch, onOpen, onRestock, onMenu }: { r: StockRowDto; branch: boolean; onOpen: () => void; onRestock: () => void; onMenu: () => void }) {
  const s = useInvStyles();
  const { say, hi, locale } = useInvText();
  const { fastQue } = useThemeTokens();
  const sub = useMemo(() => [r.brand, r.sku, branch ? r.salonName : null].filter(Boolean).join(' · '), [r, branch]);
  const stock = qtyText(r.stockOnHand, r.unit, r.customUnitName, hi);
  return (
    <View style={s.item}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${r.name}, ${stock}`} onPress={onOpen} style={({ pressed }) => [s.row, s.flex, pressed && s.pressed]}>
        <Thumb url={r.imageUrl} name={r.name} />
        <View style={s.flex}>
          <Text style={s.body} numberOfLines={2}>{r.name}</Text>
          {sub ? <Text style={s.small} numberOfLines={1}>{sub}</Text> : null}
          <View style={[s.wrap, { gap: 6, marginTop: 2, alignItems: 'center' }]}>
            <Text style={s.bodyBold}>{stock}</Text>
            <LevelTag level={r.level} />
            {Number(r.expiredStock) > 0 ? <Tag tone="critical" text={`${qtyText(r.expiredStock, r.unit, r.customUnitName, hi)} ${say('expired', 'एक्सपायर')}`} /> : r.expiringSoon && r.nextExpiry ? <Tag tone="warning" text={`${say('Exp', 'एक्स.')} ${dayText(r.nextExpiry, locale)}`} /> : null}
          </View>
        </View>
      </Pressable>
      <Btn small title={say('Restock', 'भरें')} label={`${say('Restock', 'भरें')} ${r.name}`} onPress={onRestock} />
      <Pressable accessibilityRole="button" accessibilityLabel={`${say('More for', 'और विकल्प')} ${r.name}`} onPress={onMenu} hitSlop={8} style={{ width: 28, height: 44, alignItems: 'center', justifyContent: 'center' }}><OwnerIcon name="dots" size={20} color={fastQue.text} /></Pressable>
    </View>
  );
}
