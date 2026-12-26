import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, type ActivityGroup, type ActivityPageDto } from '@barbercue/shared';
import { allPath, readDay, useLoaded } from '../../../lib/inventory-suite';
import { DetailSheet } from '../dashboard/parts';
import { ActivityRow } from './ActivityRow';
import { Btn, DateField, Empty, Field, FilterChips, IconButton, Loadable, SelectField, useInv, useInvStyles, useInvText } from './ui';

const STEP = 30;
/** The whole stock ledger: searchable, and filtered by type, person and dates. Entries can never be edited or deleted. */
export function ActivityTab({ productId, salonId, first = 'ANY' }: { productId?: string; salonId?: string; first?: ActivityGroup | 'ANY' }) {
  const inv = useInv();
  const s = useInvStyles();
  const { say } = useInvText();
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState<ActivityGroup | 'ANY'>(first);
  const [actor, setActor] = useState<string | null>(null);
  const [dates, setDates] = useState({ from: '', to: '' });
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setTimeout(() => setQ(draft.trim()), 350); return () => clearTimeout(t); }, [draft]);
  const from = readDay(dates.from) ?? null, to = readDay(dates.to) ?? null;
  const branch = salonId ?? inv.salonId;
  useEffect(() => setOffset(0), [q, group, actor, from, to, branch, productId]);
  const data = useLoaded<ActivityPageDto>(allPath(P.activity, { salonId: branch, productId, q, group: group === 'ANY' ? null : group, actorUserId: actor, from, to, offset, limit: STEP }));
  const active = [actor, from, to].filter(Boolean).length;
  const currency = inv.branches.find((b) => b.id === branch)?.currency ?? inv.currency;
  return (
    <View style={s.gap}>
      {productId ? null : (
        <View style={s.row}>
          <View style={s.flex}><Field label={say('Search', 'खोजें')} value={draft} onChange={setDraft} placeholder={say('Product, reason or bill number', 'उत्पाद, वजह या बिल नंबर')} max={120} /></View>
        </View>
      )}
      <View style={s.row}>
        <View style={s.flex}><FilterChips value={group} onChange={setGroup} items={[{ id: 'ANY', label: say('All', 'सभी') }, { id: 'IN', label: say('Added', 'जोड़ा') }, { id: 'USED', label: say('Used', 'इस्तेमाल') }, { id: 'SOLD', label: say('Sold', 'बिका') }, { id: 'LOSS', label: say('Losses', 'नुकसान') }, { id: 'ADJUSTED', label: say('Corrections', 'सुधार') }, { id: 'RETURNED', label: say('Returned', 'वापस') }, { id: 'MOVED', label: say('Moved', 'ट्रांसफ़र') }]} /></View>
        <IconButton icon="filter" label={say('Dates and people', 'तारीख़ और लोग')} badge={active || undefined} onPress={() => setOpen(true)} />
      </View>
      <Loadable of={data}>
        {(d) => (
          <View>
            {d.items.length === 0 ? <Empty text={say('No stock changes match.', 'ऐसा कोई बदलाव नहीं मिला।')} /> : d.items.map((a) => <ActivityRow key={a.id} a={a} currency={currency} product={!productId} branch={!branch && inv.branches.length > 1} full />)}
            {offset > 0 || d.hasMore ? (
              <View style={[s.row, { marginTop: 12 }]}>
                <Btn title={say('Newer', 'नए')} disabled={offset === 0} onPress={() => setOffset(Math.max(0, offset - STEP))} style={s.flex} />
                <Btn title={say('Older', 'पुराने')} disabled={!d.hasMore} onPress={() => setOffset(offset + STEP)} style={s.flex} />
              </View>
            ) : null}
          </View>
        )}
      </Loadable>
      <DetailSheet visible={open} title={say('Dates and people', 'तारीख़ और लोग')} onClose={() => setOpen(false)} footer={<View style={s.row}><Btn title={say('Clear', 'हटाएँ')} style={s.flex} onPress={() => { setActor(null); setDates({ from: '', to: '' }); }} /><Btn kind="primary" title={say('Show', 'दिखाएँ')} style={s.flex} onPress={() => setOpen(false)} /></View>}>
        <DateField label={say('From', 'कब से')} value={dates.from} onChange={(v) => setDates((d) => ({ ...d, from: v }))} />
        <DateField label={say('To', 'कब तक')} value={dates.to} onChange={(v) => setDates((d) => ({ ...d, to: v }))} />
        <SelectField label={say('Done by', 'किसने किया')} value={actor} none={say('Anyone', 'कोई भी')} options={(data.data?.actors ?? []).map((a) => ({ id: a.id, label: a.name }))} onChange={setActor} />
        <Text style={s.small}>{say('Entries cannot be changed or deleted. A mistake is corrected with a new entry.', 'एंट्री बदली या मिटाई नहीं जा सकती। गलती नई एंट्री से सुधारी जाती है।')}</Text>
      </DetailSheet>
    </View>
  );
}
