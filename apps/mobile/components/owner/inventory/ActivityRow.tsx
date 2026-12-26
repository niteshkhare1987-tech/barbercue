import { Text, View } from 'react-native';
import { type ActivityDto } from '@barbercue/shared';
import { money, qtyText, signedQty, timeText, wordFor } from '../../../lib/inventory-suite';
import { toneColor } from '../dashboard/parts';
import { useThemeTokens } from '../../../lib/theme-mode';
import { useInvStyles, useInvText } from './ui';

/** One stock change: what, how much, when, who, why and at what cost. */
export function ActivityRow({ a, currency, branch = false, product = true, full = false }: { a: ActivityDto; currency: string | null; branch?: boolean; product?: boolean; full?: boolean }) {
  const s = useInvStyles();
  const tokens = useThemeTokens();
  const { say, locale, hi } = useInvText();
  const up = Number(a.quantityDelta) > 0;
  const kind = wordFor(a.kind, hi);
  const amount = signedQty(a.quantityDelta, a.unit, a.customUnitName, hi);
  const meta = [product ? kind : null, timeText(a.recordedAt, locale), a.actorName, branch ? a.salonName : null].filter(Boolean).join(' · ');
  const more = full ? [
    `${say('Left', 'बचा')}: ${qtyText(a.stockAfter, a.unit, a.customUnitName, hi)}`,
    a.costUnknown ? say('Cost not known', 'लागत पता नहीं') : a.value ? `${say('Cost', 'लागत')}: ${money(a.value.replace('-', ''), currency)}` : null,
    a.batchNumber ? `${say('Batch', 'बैच')} ${a.batchNumber}` : null, a.supplier?.name ?? null,
    a.reference && !a.reference.startsWith('service-usage:') ? a.reference : null,
  ].filter(Boolean).join(' · ') : '';
  return (
    <View accessible accessibilityLabel={[a.productName, kind, amount, meta, a.reason, more].filter(Boolean).join(', ')} style={s.item}>
      <View style={s.flex}>
        <Text style={s.body} numberOfLines={2}>{product ? a.productName : kind}</Text>
        <Text style={s.small}>{meta}</Text>
        {a.reason ? <Text style={s.small} numberOfLines={full ? undefined : 1}>{a.reason}</Text> : null}
        {more ? <Text style={s.small}>{more}</Text> : null}
      </View>
      <Text style={[s.bodyBold, { color: toneColor(tokens, up ? 'good' : 'warning') }]}>{amount}</Text>
    </View>
  );
}
