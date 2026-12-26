import { useState } from 'react';
import { Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, STOCK_IMPORT_HEADERS, type StockImportPreviewDto, type StockImportResultDto } from '@barbercue/shared';
import { apiUploadImage } from '../../../lib/api';
import { canPickPdf as canPickFiles, pickSpreadsheet } from '../../../lib/document-picker';
import { invPath, problemText, qtyText } from '../../../lib/inventory-suite';
import { BranchPicker, Btn, Notice, Tag, useInv, useInvStyles, useInvText } from './ui';

/** Excel or CSV: checked line by line first, then saved in one tap. Products already there are left alone. */
export function ImportPage({ salonId }: { salonId: string }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const [file, setFile] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [preview, setPreview] = useState<StockImportPreviewDto | null>(null);
  const [result, setResult] = useState<StockImportResultDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const work = async (job: () => Promise<void>) => { setBusy(true); setError(null); try { await job(); } catch (e) { setError(problemText(e, say)); } finally { setBusy(false); } };
  const choose = () => work(async () => {
    const f = await pickSpreadsheet();
    if (!f) return;
    setResult(null); setPreview(null); setFile(f);
    setPreview(await apiUploadImage<StockImportPreviewDto>(invPath(salonId, P.importPreview), f, {}, 'file'));
  });
  const commit = () => work(async () => { setResult(await apiUploadImage<StockImportResultDto>(invPath(salonId, P.importCommit), file!, { fileHash: preview!.fileHash }, 'file')); setPreview(null); });
  return (
    <View style={s.gap}>
      <BranchPicker />
      <Text style={s.body}>{say('The first row needs column names. Only “Name” is a must.', 'पहली पंक्ति में कॉलम के नाम हों। सिर्फ़ “Name” ज़रूरी है।')}</Text>
      <Text selectable style={s.small}>{STOCK_IMPORT_HEADERS.join(', ')}</Text>
      {canPickFiles() ? <Btn kind={preview ? 'outline' : 'primary'} icon="receipt" title={say('Choose Excel or CSV file', 'Excel या CSV फ़ाइल चुनें')} loading={busy && !preview} onPress={() => void choose()} testID="import-pick" /> : <Notice tone="warning" text={say('This app version cannot open files. Update FastQue from the store.', 'यह ऐप वर्शन फ़ाइल नहीं खोल सकता। स्टोर से FastQue अपडेट करें।')} />}
      {error ? <Notice tone="critical" text={error} /> : null}
      {result ? <Notice tone="good" text={`${result.created} ${say(result.created === 1 ? 'product added' : 'products added', 'उत्पाद जोड़े गए')}${result.failed.length ? `. ${result.failed.length} ${say('not saved', 'सेव नहीं हुए')}: ${result.failed.slice(0, 5).map((x) => `${x.name} (${x.message})`).join('; ')}` : ''}`} action={{ title: say('Open products', 'उत्पाद खोलें'), onPress: inv.back }} /> : null}
      {preview ? (
        <>
          <View style={s.wrap}><Tag tone="good" text={`${preview.totals.create} ${say('new', 'नए')}`} /><Tag tone="warning" text={`${preview.totals.exists} ${say('already there, skipped', 'पहले से हैं, छोड़े जाएँगे')}`} /><Tag tone="critical" text={`${preview.totals.error} ${say('with errors, skipped', 'में गलती, छोड़े जाएँगे')}`} /></View>
          {preview.ignoredColumns.length ? <Text style={s.small}>{`${say('Columns not used', 'ये कॉलम नहीं लिए गए')}: ${preview.ignoredColumns.join(', ')}`}</Text> : null}
          {preview.rows.slice(0, 200).map((r) => (
            <View key={r.line} style={s.item}>
              <View style={s.flex}>
                <Text style={s.body}>{r.name || `${say('Line', 'लाइन')} ${r.line}`}</Text>
                <Text style={r.errors.length ? s.bad : s.small}>{[...r.errors, ...(r.matchName ? [`${say('Same as', 'वही जो')} ${r.matchName}`] : []), ...r.warnings].join(' · ') || `${say('Line', 'लाइन')} ${r.line}`}</Text>
              </View>
              {r.unit ? <Text style={s.body}>{qtyText(r.quantity, r.unit, null, hi)}</Text> : null}
            </View>
          ))}
          <Btn kind="primary" title={`${say('Add products', 'उत्पाद जोड़ें')} (${preview.totals.create})`} disabled={!preview.totals.create} loading={busy} onPress={() => void commit()} testID="import-save" />
        </>
      ) : null}
    </View>
  );
}
