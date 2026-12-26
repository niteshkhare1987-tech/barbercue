import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { NavigationProp, ParamListBase, RouteProp } from '@react-navigation/native';
import type { StockStatusFilter } from '@barbercue/shared';
import { ActivityTab } from '../../components/owner/inventory/Activity';
import { OverviewTab } from '../../components/owner/inventory/Overview';
import { ProductsTab } from '../../components/owner/inventory/Products';
import { BranchPicker, Empty, IconButton, InvPage, InvProvider, Loading, Notice, useInvText, type Inv } from '../../components/owner/inventory/ui';
import { Segments } from '../../components/owner/dashboard/parts';
import { problemText } from '../../lib/inventory-suite';
import { useAssistantIcon, useInventoryBranches } from '../../lib/use-inventory-access';
import { useSalon } from '../../lib/salon-context';
import type { InventoryPageParams, OwnerInventoryParams } from '../../navigation/inventory-pages';

type Tab = 'overview' | 'products' | 'activity';
interface Props { navigation: NavigationProp<ParamListBase>; route?: RouteProp<{ OwnerInventory: OwnerInventoryParams }, 'OwnerInventory'> }

/** Inventory: overview, products and activity. Everything else opens as its own page behind these three. */
export default function OwnerInventoryScreen({ navigation, route }: Props) {
  const { say } = useInvText();
  const { selectedSalonId } = useSalon();
  const { branches, error, reload } = useInventoryBranches();
  const params = route?.params;
  const [tab, setTab] = useState<Tab>(params?.lowStock ? 'products' : params?.tab ?? 'overview');
  const [status, setStatus] = useState<StockStatusFilter>(params?.lowStock ? 'LOW' : params?.status ?? 'ALL');
  const [chosen, setChosen] = useState<string | null | undefined>(params?.salonId);
  const [turn, setTurn] = useState(0);

  // Opened again from a low-stock alert while this page is already in the stack.
  const low = params?.lowStock === true;
  useEffect(() => {
    if (!low) return;
    setTab('products');
    setStatus('LOW');
    navigation.setParams({ lowStock: undefined } as never);
  }, [low, navigation]);

  const go = useCallback((p: InventoryPageParams) => navigation.navigate({ name: 'OwnerInventoryPage', params: p, merge: false } as never), [navigation]);
  const shop = params?.staff ? null : say('Back to Shop', 'दुकान पर वापस');
  const back = useCallback(() => { if (navigation.canGoBack()) navigation.goBack(); else navigation.navigate('OwnerShop'); }, [navigation]);
  useAssistantIcon(useCallback(() => {
    navigation.getParent()?.navigate(params?.staff ? 'StaffAccountTab' : 'OwnerAccountTab', { screen: 'Assistant', initial: false, params: { salonId: selectedSalonId ?? undefined } } as never);
  }, [navigation, params?.staff, selectedSalonId]));

  // One shop: that one. Several: the shop chosen on the dashboard, or all of them together.
  const salonId = !branches?.length ? null : branches.length === 1 ? branches[0].id : chosen !== undefined && (chosen === null || branches.some((b) => b.id === chosen)) ? chosen : branches.find((b) => b.id === selectedSalonId)?.id ?? null;
  const inv = useMemo<Inv | null>(() => {
    if (!branches?.length) return null;
    const branch = branches.find((b) => b.id === salonId);
    // Pages for one shop need one: with "all branches" chosen they open on the first and offer the choice.
    const open = (p: InventoryPageParams) => go({ ...p, salonId: p.salonId ?? (p.page === 'reports' ? undefined : salonId ?? branches[0].id) } as InventoryPageParams);
    return { branches, salonId, setSalonId: setChosen, role: branch?.role ?? branches[0].role, currency: branch?.currency ?? (new Set(branches.map((b) => b.currency)).size === 1 ? branches[0].currency : null), go: open, swap: open, back };
  }, [branches, salonId, go, back]);

  const page = (children: React.ReactNode) => (
    <InvPage title={say('Inventory', 'इन्वेंटरी')} backLabel={shop ?? ''} onBack={back} hideBack={!shop} right={inv ? <IconButton icon="gear" label={say('Inventory settings', 'इन्वेंटरी सेटिंग')} onPress={() => inv.go({ page: 'settings' })} testID="inventory-settings" /> : undefined} refresh={{ on: false, run: () => { setTurn((n) => n + 1); if (!branches) void reload(); } }}>
      {children}
    </InvPage>
  );
  if (!inv) return page(error ? <Notice tone="critical" text={problemText(error, say)} action={{ title: say('Retry', 'दोबारा'), onPress: () => void reload() }} /> : branches ? <Empty text={say('No shop to manage here yet.', 'यहाँ अभी कोई दुकान नहीं है।')} /> : <Loading />);
  return (
    <InvProvider value={inv}>
      {page(
        <>
          <Segments value={tab} onChange={setTab} items={[{ id: 'overview', label: say('Overview', 'सारांश') }, { id: 'products', label: say('Products', 'उत्पाद') }, { id: 'activity', label: say('Activity', 'गतिविधि') }]} />
          <BranchPicker all />
          <View key={turn}>
            {tab === 'overview' ? <OverviewTab openProducts={(s) => { setStatus(s); setTab('products'); }} openActivity={() => setTab('activity')} /> : tab === 'products' ? <ProductsTab status={status} setStatus={setStatus} /> : <ActivityTab />}
          </View>
        </>,
      )}
    </InvProvider>
  );
}
