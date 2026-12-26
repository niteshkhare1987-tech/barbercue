import { useCallback, useMemo, useState } from 'react';
import { StackActions, type NavigationProp, type ParamListBase, type RouteProp } from '@react-navigation/native';
import { AddProductPage, InvoicePage } from '../../components/owner/inventory/AddProduct';
import { ApprovalsPage, CategoriesPage, LossesPage } from '../../components/owner/inventory/Control';
import { CountPage, CountsPage } from '../../components/owner/inventory/Counts';
import { ImportPage } from '../../components/owner/inventory/ImportStock';
import { ProductPage } from '../../components/owner/inventory/ProductDetails';
import { NewPurchasePage, PurchasePage, PurchasesPage } from '../../components/owner/inventory/Purchases';
import { PredictionsPage, ReportsPage } from '../../components/owner/inventory/Reports';
import { SalesPage } from '../../components/owner/inventory/Sales';
import { ScanPage } from '../../components/owner/inventory/Scanner';
import { SettingsPage } from '../../components/owner/inventory/Settings';
import { SupplierPage, SuppliersPage } from '../../components/owner/inventory/Suppliers';
import { NewTransferPage, TransfersPage } from '../../components/owner/inventory/Transfers';
import { BranchPicker, Empty, InvPage, InvProvider, Loading, Notice, useInvText, type Inv } from '../../components/owner/inventory/ui';
import { InventoryAnalyticsPanel, InventoryDashboardPanel } from '../../components/owner/InventoryInsights';
import { ProductUsagePanel, RecipesPanel } from '../../components/owner/InventoryUsagePanels';
import { ScanStockPanel } from '../../components/owner/ScanStockPanel';
import { problemText } from '../../lib/inventory-suite';
import type { Say } from '../../lib/owner-dashboard';
import { useAssistantIcon, useInventoryBranches } from '../../lib/use-inventory-access';
import type { InventoryPageParams } from '../../navigation/inventory-pages';

const titleOf = (p: InventoryPageParams, say: Say): string => ({
  product: say('Product', 'उत्पाद'), add: say('Add product', 'उत्पाद जोड़ें'), scan: say('Scan barcode', 'बारकोड स्कैन'), catalog: say('Catalogue and barcodes', 'सूची और बारकोड'), invoice: say('Bill photo', 'बिल की फ़ोटो'), import: say('Import products', 'उत्पाद एक साथ जोड़ें'),
  purchases: say('Purchases', 'ख़रीद'), purchase: say('Purchase', 'ख़रीद'), 'purchase-new': p.page === 'purchase-new' && p.direct ? say('Stock from a bill', 'बिल से स्टॉक') : say('New order', 'नया ऑर्डर'), suppliers: say('Suppliers', 'सप्लायर'), supplier: say('Supplier', 'सप्लायर'),
  sales: say('Retail sales', 'बिक्री'), counts: say('Stock count', 'स्टॉक गिनती'), count: say('Count stock', 'स्टॉक गिनें'), losses: say('Wastage & returns', 'बर्बादी और वापसी'), transfers: say('Transfers', 'ट्रांसफ़र'), 'transfer-new': say('Send stock', 'स्टॉक भेजें'), approvals: say('Approvals', 'मंज़ूरी'),
  categories: say('Categories', 'श्रेणियाँ'), recipes: say('Service recipes', 'सेवा रेसिपी'), usage: say('Product usage', 'सामान का इस्तेमाल'), predictions: say('Predictions', 'अनुमान'), reports: say('Reports', 'रिपोर्ट'), charts: say('Charts', 'चार्ट'), settings: say('Inventory settings', 'इन्वेंटरी सेटिंग'),
})[p.page];

interface Props { navigation: NavigationProp<ParamListBase>; route: RouteProp<{ OwnerInventoryPage: InventoryPageParams }, 'OwnerInventoryPage'> }
export default function OwnerInventoryPageScreen({ navigation, route }: Props) {
  const p = route.params;
  const { say } = useInvText();
  const { branches, error, reload } = useInventoryBranches();
  const [chosen, setChosen] = useState<string | null>(p.salonId ?? null);
  const back = useCallback(() => { if (navigation.canGoBack()) navigation.goBack(); else navigation.navigate('OwnerInventory'); }, [navigation]);
  const salonId = !branches?.length ? null : branches.find((b) => b.id === chosen)?.id ?? (p.page === 'reports' ? (branches.length === 1 ? branches[0].id : null) : branches[0].id);
  useAssistantIcon(navigation, salonId);
  const inv = useMemo<Inv | null>(() => {
    if (!branches?.length) return null;
    const branch = branches.find((b) => b.id === salonId) ?? branches[0];
    const at = (x: InventoryPageParams) => ({ ...x, salonId: x.salonId ?? salonId ?? undefined }) as InventoryPageParams;
    return { branches, salonId, setSalonId: setChosen, role: branch.role, currency: branch.currency, back, go: (x) => navigation.dispatch(StackActions.push('OwnerInventoryPage', at(x))), swap: (x) => navigation.dispatch(StackActions.replace('OwnerInventoryPage', at(x))) };
  }, [branches, salonId, navigation, back]);
  const body = () => {
    if (!inv) return error ? <Notice tone="critical" text={problemText(error, say)} action={{ title: say('Retry', 'दोबारा'), onPress: () => void reload() }} /> : branches ? <Empty text={say('No shop to manage here yet.', 'यहाँ अभी कोई दुकान नहीं है।')} /> : <Loading />;
    return <InvProvider value={inv}>{/* A shop's page starts afresh when another shop is chosen; a half-filled product stays. */}<Page key={p.page === 'add' ? 'add' : salonId ?? 'all'} p={p} salonId={salonId} asked={p.salonId ?? null} /></InvProvider>;
  };
  return <InvPage title={titleOf(p, say)} backLabel={say('Back', 'वापस')} onBack={back}>{body()}</InvPage>;
}

function Page({ p, salonId, asked }: { p: InventoryPageParams; salonId: string | null; asked: string | null }) {
  const { say } = useInvText();
  if (p.page === 'reports') return <ReportsPage salonId={salonId} />;
  if (!salonId) return <Loading />;
  // Records of one shop cannot be shown for a shop this person no longer manages.
  if (asked && asked !== salonId && ['product', 'purchase', 'supplier'].includes(p.page)) return <Empty text={say('You cannot open this shop’s inventory.', 'आप इस दुकान की इन्वेंटरी नहीं खोल सकते।')} />;
  switch (p.page) {
    case 'product': return <ProductPage salonId={salonId} productId={p.productId} />;
    case 'add': return <AddProductPage salonId={salonId} draft={p.draft} />;
    case 'scan': return <ScanPage salonId={salonId} />;
    case 'catalog': return <><BranchPicker /><ScanStockPanel salonId={salonId} initialCode={p.barcode} /></>;
    case 'invoice': return <InvoicePage salonId={salonId} />;
    case 'import': return <ImportPage salonId={salonId} />;
    case 'purchases': return <PurchasesPage salonId={salonId} filter={p.filter} />;
    case 'purchase': return <PurchasePage salonId={salonId} purchaseId={p.purchaseId} />;
    case 'purchase-new': return <NewPurchasePage salonId={salonId} lines={p.lines} supplierId={p.supplierId} draft={p.draft} direct={p.direct} />;
    case 'suppliers': return <SuppliersPage salonId={salonId} />;
    case 'supplier': return <SupplierPage salonId={salonId} supplierId={p.supplierId} />;
    case 'sales': return <SalesPage salonId={salonId} />;
    case 'counts': return <CountsPage salonId={salonId} />;
    case 'count': return <CountPage salonId={salonId} countId={p.countId} productId={p.productId} />;
    case 'losses': return <LossesPage salonId={salonId} />;
    case 'transfers': return <TransfersPage salonId={salonId} />;
    case 'transfer-new': return <NewTransferPage salonId={salonId} productId={p.productId} />;
    case 'approvals': return <ApprovalsPage salonId={salonId} />;
    case 'categories': return <CategoriesPage salonId={salonId} />;
    case 'recipes': return <><BranchPicker /><RecipesPanel salonId={salonId} /></>;
    case 'usage': return <><BranchPicker /><ProductUsagePanel salonId={salonId} /></>;
    case 'predictions': return <PredictionsPage salonId={salonId} />;
    case 'charts': return <><BranchPicker /><InventoryDashboardPanel salonId={salonId} /><InventoryAnalyticsPanel salonId={salonId} /></>;
    case 'settings': return <SettingsPage />;
  }
}
