import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { INVENTORY_SUITE_PATHS as P, orderMessage, type AttentionDto, type InventoryOverviewDto, type PurchaseSuggestionDto, type StockStatusFilter } from '@barbercue/shared';
import { allPath, money, qtyText, unitName, useLoaded } from '../../../lib/inventory-suite';
import { whatsappLink } from '../../../lib/whatsapp';
import { useThemeTokens } from '../../../lib/theme-mode';
import { CardTitle, DashCard, LinkRow, OwnerIcon, StatTile, TextLink, toneColor, type OwnerIconName } from '../dashboard/parts';
import { ActivityRow } from './ActivityRow';
import { Btn, Loadable, Notice, useInv, useInvStyles, useInvText } from './ui';

export function OverviewTab({ openProducts, openActivity }: { openProducts: (status: StockStatusFilter) => void; openActivity: () => void }) {
  const inv = useInv();
  const { say } = useInvText();
  const s = useInvStyles();
  const data = useLoaded<InventoryOverviewDto>(allPath(P.overview, { salonId: inv.salonId }));
  return (
    <View style={s.gap}>
      <View style={s.row}>
        <Btn kind="primary" icon="scan" title={say('Scan barcode', 'बारकोड स्कैन')} onPress={() => inv.go({ page: 'scan' })} style={s.flex} testID="inventory-scan" />
        <Btn icon="plus" title={say('Add product', 'उत्पाद जोड़ें')} onPress={() => inv.go({ page: 'add' })} style={s.flex} testID="inventory-add" />
      </View>
      <Loadable of={data}>{(o) => <Body o={o} openProducts={openProducts} openActivity={openActivity} />}</Loadable>
      <Shortcuts />
    </View>
  );
}

function Body({ o, openProducts, openActivity }: { o: InventoryOverviewDto; openProducts: (status: StockStatusFilter) => void; openActivity: () => void }) {
  const inv = useInv();
  const { say } = useInvText();
  const s = useInvStyles();
  const many = !inv.salonId && inv.branches.length > 1;
  const mixed = !o.currency && many;
  return (
    <>
      <DashCard onPress={() => inv.go({ page: 'reports' })} label={`${say('Stock value', 'स्टॉक का मूल्य')}: ${money(o.stockValue, o.currency)}. ${say('Opens reports', 'रिपोर्ट खोलता है')}`}>
        <View style={s.between}>
          <View style={s.flex}>
            <Text style={s.muted}>{say('Stock value at purchase cost', 'ख़रीद लागत पर स्टॉक का मूल्य')}</Text>
            <Text style={s.big} numberOfLines={1} adjustsFontSizeToFit>{mixed ? '—' : money(o.stockValue, o.currency)}</Text>
          </View>
          <OwnerIcon name="layers" size={34} />
        </View>
        {mixed ? <Text style={s.small}>{say('Branches use different currencies. Choose one branch.', 'शाखाओं की मुद्रा अलग है। एक शाखा चुनें।')}</Text> : null}
        {o.unknownCostProducts ? <Text style={s.small}>{`${o.unknownCostProducts} ${say(o.unknownCostProducts === 1 ? 'product has no known cost and is not fully counted here.' : 'products have no known cost and are not fully counted here.', o.unknownCostProducts === 1 ? 'उत्पाद की लागत पता नहीं, वह यहाँ पूरा नहीं गिना गया।' : 'उत्पादों की लागत पता नहीं, वे यहाँ पूरे नहीं गिने गए।')}`}</Text> : null}
      </DashCard>
      <View style={s.grid}>
        <StatTile style={s.half} icon="box" label={say('Products', 'उत्पाद')} value={String(o.totals.products)} onPress={() => openProducts('ALL')} />
        <StatTile style={s.half} icon="alert" label={say('Low stock', 'कम स्टॉक')} value={String(o.totals.low)} onPress={() => openProducts('LOW')} />
        <StatTile style={s.half} icon="cancel" label={say('Out of stock', 'स्टॉक ख़त्म')} value={String(o.totals.out)} onPress={() => openProducts('OUT')} />
        <StatTile style={s.half} icon="clock" label={say('Expiring', 'एक्सपायरी')} value={String(o.totals.expiring)} onPress={() => openProducts('EXPIRING')} />
      </View>
      <Attention items={o.attention} currency={o.currency} openProducts={openProducts} />
      <SmartList items={o.purchaseList} currency={o.currency} />
      <DashCard>
        <CardTitle icon="returning" title={say('Recent activity', 'हाल की गतिविधि')} more={{ label: say('All activity', 'पूरी गतिविधि'), onPress: openActivity }} />
        {o.recent.length ? o.recent.map((a) => <ActivityRow key={a.id} a={a} currency={o.currency} branch={many} />) : <Text style={s.muted}>{say('No stock changes yet.', 'अभी स्टॉक में कोई बदलाव नहीं।')}</Text>}
      </DashCard>
    </>
  );
}

function Attention({ items, currency, openProducts }: { items: AttentionDto[]; currency: string | null; openProducts: (status: StockStatusFilter) => void }) {
  const inv = useInv();
  const { say } = useInvText();
  const s = useInvStyles();
  const tokens = useThemeTokens();
  const names = (a: AttentionDto) => (a.names.length ? `${a.names.slice(0, 3).join(', ')}${a.count > a.names.slice(0, 3).length ? '…' : ''}` : undefined);
  const rows: Record<AttentionDto['kind'], { icon: OwnerIconName; tone: 'critical' | 'warning'; title: (a: AttentionDto) => string; open: () => void }> = {
    OUT: { icon: 'cancel', tone: 'critical', title: () => say('out of stock', 'ख़त्म'), open: () => openProducts('OUT') },
    LOW: { icon: 'alert', tone: 'warning', title: () => say('running low', 'कम बचे'), open: () => openProducts('LOW') },
    EXPIRED: { icon: 'missed', tone: 'critical', title: () => say('expired, do not use', 'एक्सपायर, इस्तेमाल न करें'), open: () => openProducts('EXPIRED') },
    EXPIRING: { icon: 'clock', tone: 'warning', title: () => say('expiring soon', 'जल्द एक्सपायर होंगे'), open: () => openProducts('EXPIRING') },
    PAYMENT: { icon: 'rupee', tone: 'warning', title: (a) => `${say(a.count === 1 ? 'supplier payment due' : 'supplier payments due', 'सप्लायर का भुगतान बाकी')}${a.amount ? ` · ${money(a.amount, currency)}` : ''}`, open: () => inv.go({ page: 'purchases', filter: 'UNPAID' }) },
    APPROVAL: { icon: 'person', tone: 'warning', title: () => say('waiting for approval', 'मंज़ूरी के इंतज़ार में'), open: () => inv.go({ page: 'approvals' }) },
    TRANSFER: { icon: 'transfer', tone: 'warning', title: (a) => say(a.count === 1 ? 'transfer to receive' : 'transfers to receive', 'ट्रांसफ़र लेने हैं'), open: () => inv.go({ page: 'transfers' }) },
    MISSING_USAGE: { icon: 'scissors', tone: 'warning', title: (a) => say(a.count === 1 ? 'service without product use recorded' : 'services without product use recorded', 'सेवाओं में सामान दर्ज नहीं'), open: () => inv.go({ page: 'usage' }) },
    UNKNOWN_COST: { icon: 'info', tone: 'warning', title: (a) => say(a.count === 1 ? 'product without a cost' : 'products without a cost', a.count === 1 ? 'उत्पाद की लागत नहीं है' : 'उत्पादों की लागत नहीं है'), open: () => openProducts('ALL') },
  };
  return (
    <DashCard>
      <CardTitle icon="alert" title={say('Needs attention', 'ध्यान दें')} />
      {items.length ? items.map((a, i) => { const r = rows[a.kind]; return <LinkRow key={a.kind} icon={r.icon} iconColor={toneColor(tokens, r.tone)} lead={String(a.count)} title={r.title(a)} note={names(a)} onPress={r.open} last={i === items.length - 1} />; }) : <Text style={s.muted}>{say('Nothing needs you right now.', 'अभी कुछ करने की ज़रूरत नहीं।')}</Text>}
    </DashCard>
  );
}

export function SmartList({ items, currency, limit = 5 }: { items: PurchaseSuggestionDto[]; currency: string | null; limit?: number }) {
  const inv = useInv();
  const { say, hi } = useInvText();
  const s = useInvStyles();
  const [failed, setFailed] = useState(false);
  const known = items.filter((i) => i.quantity !== null);
  const salons = new Set(known.map((i) => i.salonId));
  const salonId = salons.size === 1 ? [...salons][0] : null;
  const suppliers = new Set(known.map((i) => i.supplierPhone).filter(Boolean));
  const why = (i: PurchaseSuggestionDto) => i.basis === 'FORECAST' ? (i.daysLeft !== null ? `${say('about', 'लगभग')} ${i.daysLeft} ${say('days left', 'दिन बचे')}` : say('from recent use', 'हाल के इस्तेमाल से')) : i.basis === 'REORDER_QUANTITY' ? say('your reorder quantity', 'आपकी तय मात्रा') : i.basis === 'MINIMUM' ? say('to refill your minimum', 'न्यूनतम भरने के लिए') : say('not enough history to suggest a quantity', 'मात्रा बताने लायक़ जानकारी नहीं');
  const share = () => {
    const shop = salonId ? inv.branches.find((b) => b.id === salonId)?.name ?? '' : '';
    setFailed(false);
    Linking.openURL(whatsappLink(orderMessage(shop, known.map((i) => ({ name: i.name, quantity: String(Number(i.quantity)), unit: unitName(i.unit, i.customUnitName, false) }))), suppliers.size === 1 ? [...suppliers][0] : null)).catch(() => setFailed(true));
  };
  return (
    <DashCard>
      <CardTitle icon="cart" title={say('Smart purchase list', 'ख़रीद की सूची')} more={{ label: say('Predictions', 'अनुमान'), onPress: () => inv.go({ page: 'predictions' }) }} />
      {items.length === 0 ? <Text style={s.muted}>{say('Nothing to buy right now.', 'अभी कुछ ख़रीदने की ज़रूरत नहीं।')}</Text> : null}
      {items.slice(0, limit).map((i) => (
        <Pressable key={i.productId} accessibilityRole="button" onPress={() => inv.go({ page: 'product', productId: i.productId, salonId: i.salonId })} style={({ pressed }) => [s.item, pressed && s.pressed]}>
          <View style={s.flex}>
            <Text style={s.body} numberOfLines={2}>{i.name}</Text>
            <Text style={s.small}>{[why(i), Number(i.onOrder) > 0 ? `${qtyText(i.onOrder, i.unit, i.customUnitName, hi)} ${say('on order', 'ऑर्डर पर')}` : null, inv.salonId ? null : i.salonName].filter(Boolean).join(' · ')}</Text>
          </View>
          <View><Text style={[s.bodyBold, s.right]}>{i.quantity ? qtyText(i.quantity, i.unit, i.customUnitName, hi) : '—'}</Text>{i.estimatedCost ? <Text style={[s.small, s.right]}>{`~ ${money(i.estimatedCost, currency)}`}</Text> : null}</View>
        </Pressable>
      ))}
      {items.length > limit ? <TextLink title={`${say('See all', 'सभी देखें')} (${items.length})`} onPress={() => inv.go({ page: 'predictions' })} /> : null}
      {known.length ? (
        <View style={[s.row, { marginTop: 6 }]}>
          <Btn small icon="receipt" disabled={!salonId} title={say('Create order', 'ऑर्डर बनाएँ')} onPress={() => salonId && inv.go({ page: 'purchase-new', salonId, lines: known.map((i) => ({ productId: i.productId, quantity: i.quantity! })), supplierId: known.every((i) => i.supplierId === known[0].supplierId) ? known[0].supplierId : null })} />
          <Btn small icon="open" title="WhatsApp" onPress={share} />
        </View>
      ) : null}
      {!salonId && known.length ? <Text style={s.small}>{say('Choose one branch to create an order.', 'ऑर्डर के लिए एक शाखा चुनें।')}</Text> : null}
      {failed ? <Notice tone="warning" text={say('WhatsApp could not be opened.', 'WhatsApp नहीं खुला।')} /> : null}
    </DashCard>
  );
}

function Shortcuts() {
  const inv = useInv();
  const { say } = useInvText();
  const s = useInvStyles();
  const items: { icon: OwnerIconName; title: string; page: Parameters<typeof inv.go>[0] }[] = [
    { icon: 'receipt', title: say('Purchases', 'ख़रीद'), page: { page: 'purchases' } },
    { icon: 'cart', title: say('Retail sales', 'बिक्री'), page: { page: 'sales' } },
    { icon: 'count', title: say('Stock count', 'स्टॉक गिनती'), page: { page: 'counts' } },
    { icon: 'layers', title: say('Categories', 'श्रेणियाँ'), page: { page: 'categories' } },
    { icon: 'group', title: say('Suppliers', 'सप्लायर'), page: { page: 'suppliers' } },
    { icon: 'scissors', title: say('Service recipes', 'सेवा रेसिपी'), page: { page: 'recipes' } },
    { icon: 'chair', title: say('Product usage', 'सामान का इस्तेमाल'), page: { page: 'usage' } },
    { icon: 'bulb', title: say('Predictions', 'अनुमान'), page: { page: 'predictions' } },
    { icon: 'chart', title: say('Reports', 'रिपोर्ट'), page: { page: 'reports' } },
    ...(inv.branches.length > 1 ? [{ icon: 'transfer' as const, title: say('Transfers', 'ट्रांसफ़र'), page: { page: 'transfers' as const } }] : []),
    { icon: 'trash', title: say('Wastage & returns', 'बर्बादी और वापसी'), page: { page: 'losses' } },
  ];
  return (
    <View style={s.gapSmall}>
      <Text accessibilityRole="header" style={s.h2}>{say('Manage', 'प्रबंधन')}</Text>
      <View style={s.grid}>{items.map((i) => <Btn key={i.page.page} icon={i.icon} title={i.title} onPress={() => inv.go(i.page)} style={[s.half, { justifyContent: 'flex-start' }]} />)}</View>
    </View>
  );
}
