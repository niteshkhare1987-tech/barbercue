import { useRef, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused } from '@react-navigation/native';
import { CATALOG_PATHS, INVENTORY_PATHS, normalizeBarcode, type CatalogLookupResultDto, type InventoryProductDto } from '@barbercue/shared';
import { apiFetch } from '../../../lib/api';
import { invPath, problemText, qtyText } from '../../../lib/inventory-suite';
import type { AddDraft } from '../../../navigation/inventory-pages';
import { DashCard } from '../dashboard/parts';
import { RestockSheet, type StockTarget } from './StockSheets';
import { BranchPicker, Btn, Choices, Field, Notice, useInv, useInvStyles, useInvText } from './ui';

/** What the Add product page may fill in: only what the catalog or an outside database really knows. */
export function draftFrom(r: CatalogLookupResultDto): AddDraft {
  if (r.product) return { barcode: r.barcode.display, globalProductId: r.product.id, name: r.product.name, brand: r.product.brand, imageUrl: r.product.imageUrls[0] ?? null, mrp: r.product.mrp, hsnCode: r.product.hsnCode, gstRatePercent: r.product.gstRatePercent, contentSize: r.product.packSize, contentUnit: r.product.packUnit, source: 'catalog' };
  if (r.suggestion) return { barcode: r.barcode.display, name: r.suggestion.name ?? undefined, brand: r.suggestion.brand, imageUrl: r.suggestion.imageUrl, source: 'outside' };
  return { barcode: r.barcode.display, source: 'unknown-barcode' };
}

/**
 * Scan one product, or keep scanning a delivery. A product already in stock opens Stock in; a known
 * one opens Add product filled in; an unknown one opens Add product with only its barcode.
 */
export function ScanPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const focused = useIsFocused();
  const [permission, request] = useCameraPermissions();
  const [mode, setMode] = useState<'one' | 'many'>('one');
  const [camera, setCamera] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<CatalogLookupResultDto | null>(null);
  const [restock, setRestock] = useState<StockTarget | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const locked = useRef(false);

  const open = async () => {
    setError(null);
    const p = permission?.granted ? permission : await request();
    if (!p.granted) return setError(say('The camera is not allowed for FastQue. Type the barcode instead, or allow the camera in the phone settings.', 'FastQue को कैमरे की इजाज़त नहीं है। बारकोड लिखें, या फ़ोन की सेटिंग में इजाज़त दें।'));
    locked.current = false;
    setCamera(true);
  };
  const find = async (raw: string, hint?: 'UPC_E') => {
    const ok = normalizeBarcode(raw, hint);
    if (!ok.ok) { locked.current = false; return setError(ok.reason); }
    setBusy(true); setError(null); setFound(null);
    try {
      const q = new URLSearchParams({ barcode: raw.replace(/[\s-]/g, ''), ...(hint ? { hint } : {}) });
      const r = await apiFetch<CatalogLookupResultDto>(`${invPath(salonId, CATALOG_PATHS.catalog, CATALOG_PATHS.lookup)}?${q}`);
      setCamera(false);
      if (r.salonStock.length) {
        const mine = await apiFetch<InventoryProductDto>(invPath(salonId, INVENTORY_PATHS.products, r.salonStock[0].inventoryProductId));
        setRestock({ id: mine.id, salonId, name: mine.name, unit: mine.unit, customUnitName: mine.customUnitName ?? null, stockOnHand: mine.stockOnHand, purchaseUnitName: mine.purchaseUnitName, unitsPerPurchaseUnit: mine.unitsPerPurchaseUnit, supplierId: mine.supplier?.id ?? null });
      } else if (r.linkCandidates.some((c) => c.likelyMatch)) setFound(r);
      else add(r);
    } catch (e) {
      setCamera(false);
      setCode(raw);
      setError(problemText(e, say));
    } finally { setBusy(false); }
  };
  // While scanning a delivery, Back from the new product returns to the scanner.
  const add = (r: CatalogLookupResultDto) => (mode === 'many' ? inv.go : inv.swap)({ page: 'add', salonId, draft: draftFrom(r) });
  const finished = (text: string) => { setRestock(null); setCode(''); setDone((d) => [text, ...d].slice(0, 20)); if (mode === 'many') void open(); };
  const likely = found?.linkCandidates.filter((c) => c.likelyMatch) ?? [];

  return (
    <View style={s.gap}>
      <BranchPicker />
      <Choices value={mode} onChange={setMode} items={[{ id: 'one', label: say('One product', 'एक उत्पाद') }, { id: 'many', label: say('Keep scanning', 'लगातार स्कैन') }]} />
      {camera && focused ? (
        <View style={look.frame}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'itf14'] }}
            onBarcodeScanned={(r) => { if (locked.current || busy) return; locked.current = true; setCode(r.data); void find(r.data, r.type === 'upc_e' ? 'UPC_E' : undefined); }}
          />
          <View pointerEvents="none" style={look.guide} />
        </View>
      ) : null}
      {camera
        ? <><Text style={[s.muted, s.center]}>{busy ? say('Looking it up…', 'खोजा जा रहा है…') : say('Point the camera at the barcode. No photo is saved.', 'कैमरा बारकोड पर रखें। कोई फ़ोटो सेव नहीं होती।')}</Text><Btn title={say('Close camera', 'कैमरा बंद करें')} onPress={() => setCamera(false)} /></>
        : <Btn kind="primary" icon="scan" title={say('Scan with camera', 'कैमरे से स्कैन करें')} onPress={() => void open()} disabled={busy} testID="scan-open" />}
      <Field testID="scan-code" label={say('Or type the barcode', 'या बारकोड लिखें')} value={code} onChange={setCode} keyboard="number-pad" max={60} hint={say('A Bluetooth scanner can type it here too.', 'ब्लूटूथ स्कैनर भी यहाँ लिख सकता है।')} />
      <Btn icon="search" title={say('Look up', 'खोजें')} loading={busy} disabled={!code.trim()} onPress={() => void find(code)} testID="scan-find" />
      {error ? <Notice tone="critical" text={error} action={permission && !permission.granted && !permission.canAskAgain ? { title: say('Settings', 'सेटिंग'), onPress: () => void Linking.openSettings() } : undefined} /> : null}
      {found ? (
        <DashCard>
          <Text style={s.h2}>{say('Is this one of your products?', 'क्या यह आपका यही उत्पाद है?')}</Text>
          <Text style={s.muted}>{likely.map((c) => `${c.name} (${qtyText(c.stockOnHand, c.unit, null, hi)})`).join(', ')}</Text>
          <View style={[s.gapSmall, { marginTop: 8 }]}>
            <Btn kind="primary" title={say('Yes, link the barcode', 'हाँ, बारकोड जोड़ें')} onPress={() => inv.go({ page: 'catalog', salonId, barcode: found.barcode.display })} />
            <Btn title={say('No, add a new product', 'नहीं, नया उत्पाद जोड़ें')} onPress={() => { const r = found; setFound(null); add(r); }} />
          </View>
        </DashCard>
      ) : null}
      {done.map((t, i) => <Notice key={`${done.length - i}`} tone="good" text={t} />)}
      <Btn icon="layers" title={say('Product catalogue and barcode linking', 'उत्पाद सूची और बारकोड जोड़ना')} onPress={() => inv.go({ page: 'catalog', salonId })} />
      <RestockSheet target={restock} onClose={() => setRestock(null)} onDone={finished} />
    </View>
  );
}
const look = StyleSheet.create({
  frame: { height: 300, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  guide: { width: '78%', height: 130, borderRadius: 14, borderWidth: 2, borderColor: '#fbd050' },
});
