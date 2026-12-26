import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, type StockListDto, type StockRowDto } from '@barbercue/shared';
import { allPath, qtyText, useLoaded } from '../../../lib/inventory-suite';
import { DetailSheet } from '../dashboard/parts';
import { Btn, Field, Loadable, Thumb, useInvStyles, useInvText } from './ui';

/** Finds one of the shop's products by name, SKU or barcode. */
export function ProductPicker({ salonId, visible, title, retail = false, onClose, onPick, onNew }: { salonId: string; visible: boolean; title: string; retail?: boolean; onClose: () => void; onPick: (r: StockRowDto) => void; onNew?: (name: string) => void }) {
  return <DetailSheet visible={visible} title={title} onClose={onClose}>{visible ? <List salonId={salonId} retail={retail} onPick={onPick} onNew={onNew} /> : null}</DetailSheet>;
}
function List({ salonId, retail, onPick, onNew }: { salonId: string; retail: boolean; onPick: (r: StockRowDto) => void; onNew?: (name: string) => void }) {
  const s = useInvStyles();
  const { say, hi } = useInvText();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(draft.trim()), 300); return () => clearTimeout(t); }, [draft]);
  const data = useLoaded<StockListDto>(allPath(P.stock, { salonId, q, limit: 50 }));
  return (
    <>
      <Field testID="picker-search" label={say('Name, SKU or barcode', 'नाम, SKU या बारकोड')} value={draft} onChange={setDraft} max={120} />
      {onNew && draft.trim() ? <Btn icon="plus" title={`${say('New product', 'नया उत्पाद')}: ${draft.trim()}`} onPress={() => onNew(draft.trim())} /> : null}
      <Loadable of={data} empty={{ when: (d) => d.items.length === 0, text: say('No product matches.', 'कोई उत्पाद नहीं मिला।') }}>
        {(d) => (
          <View>
            {(retail ? [...d.items].sort((a, b) => Number(b.usage !== 'PROFESSIONAL') - Number(a.usage !== 'PROFESSIONAL')) : d.items).map((r) => (
              <Pressable key={r.id} accessibilityRole="button" onPress={() => onPick(r)} style={({ pressed }) => [s.item, pressed && s.pressed]}>
                <Thumb url={r.imageUrl} name={r.name} size={38} />
                <View style={s.flex}><Text style={s.body}>{r.name}</Text><Text style={s.small}>{[r.brand, qtyText(r.stockOnHand, r.unit, r.customUnitName, hi)].filter(Boolean).join(' · ')}</Text></View>
              </Pressable>
            ))}
            {d.total > d.items.length ? <Text style={s.small}>{say('Type a name to narrow the list.', 'सूची छोटी करने के लिए नाम लिखें।')}</Text> : null}
          </View>
        )}
      </Loadable>
    </>
  );
}
