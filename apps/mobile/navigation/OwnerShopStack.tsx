import { createNativeStackNavigator } from '@react-navigation/native-stack';
import OwnerShopScreen from '../screens/owner/OwnerShopScreen';
import OwnerCustomersScreen from '../screens/owner/OwnerCustomersScreen';
import OwnerCustomerDetailScreen from '../screens/owner/OwnerCustomerDetailScreen';
import OwnerInventoryScreen from '../screens/owner/OwnerInventoryScreen';
import OwnerInventoryPageScreen from '../screens/owner/OwnerInventoryPageScreen';
import type { InventoryPageParams, OwnerInventoryParams } from './inventory-pages';
import OwnerBusinessScreen from '../screens/owner/OwnerBusinessScreen';
import OwnerSettingsScreen from '../screens/owner/OwnerSettingsScreen';
import OwnerQrPosterScreen from '../screens/owner/OwnerQrPosterScreen';
import OwnerPackagesScreen from '../screens/owner/OwnerPackagesScreen';
import OwnerPhotosVideosScreen from '../screens/owner/OwnerPhotosVideosScreen';
import OwnerConnectScreen from '../screens/owner/OwnerConnectScreen';
import OwnerConnectChatScreen from '../screens/owner/OwnerConnectChatScreen';
import OwnerHireStaffScreen from '../screens/owner/OwnerHireStaffScreen';
import { useLanguage } from '../lib/language-context';
import { useThemeTokens } from '../lib/theme-mode';
import { hiText } from '../lib/hi-text';
import { readsHindi } from '@barbercue/shared';

export type OwnerShopSection = 'services' | 'chairs' | 'staff' | 'hours' | 'payment-qr';

export type OwnerShopStackParamList = {
  /** openLocation: opened from the Dashboard location nudge, so show the location panel. */
  /** section: show one part of the shop page on its own, like the website's separate pages. */
  OwnerShop: { openLocation?: boolean; section?: OwnerShopSection } | undefined;
  OwnerCustomers: undefined;
  OwnerCustomerDetail: { customerId: string };
  /** lowStock: opened from the Dashboard's low-stock alert, so list only those products. */
  OwnerInventory: OwnerInventoryParams;
  /** Everything behind the inventory's three tabs. */
  OwnerInventoryPage: InventoryPageParams;
  OwnerBusiness: { initialPanel?: 'analytics' | 'insights' | 'report' | 'sources' | 'team' | 'schedule' | 'subscription' | 'contacts' | 'demo' | 'cancellations' | 'invoices' | 'payments' | 'reviews' | 'offers' | 'verification'; openInvoiceId?: string } | undefined;
  OwnerSettings: undefined;
  OwnerQrPoster: undefined;
  OwnerPhotosVideos: undefined;
  OwnerPackages: undefined;
  OwnerConnect: undefined;
  OwnerConnectChat: { conversationId: string; title?: string };
  OwnerHireStaff: undefined;
};

const Stack = createNativeStackNavigator<OwnerShopStackParamList>();

// Issue 1 (Manage Shop parity, mobile launch mission) — OwnerShopTab was a single flat screen;
// the owner customer CRM/ledger surface needs a real list -> detail flow, so this tab becomes a
// small native stack instead, same shape as DashboardAccountStack. Services/Chairs/Staff/Hours/
// Photos all stay on the root screen (they're forms/lists, not a drill-down flow).
export default function OwnerShopStack() {
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const { color, surface } = useThemeTokens();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, headerStyle: { backgroundColor: surface.card }, headerTintColor: color.ink, contentStyle: { backgroundColor: color.surface } }}>
      <Stack.Screen name="OwnerShop" component={OwnerShopScreen} />
      <Stack.Screen name="OwnerInventory" component={OwnerInventoryScreen} />
      <Stack.Screen name="OwnerInventoryPage" component={OwnerInventoryPageScreen} />
      <Stack.Screen name="OwnerBusiness" component={OwnerBusinessScreen} options={{ headerShown: true, title: 'Business center' }} />
      <Stack.Screen name="OwnerSettings" component={OwnerSettingsScreen} options={{ headerShown: true, title: 'Shop settings' }} />
      <Stack.Screen name="OwnerQrPoster" component={OwnerQrPosterScreen} options={{ headerShown: true, title: 'Shop QR poster' }} />
      <Stack.Screen name="OwnerPhotosVideos" component={OwnerPhotosVideosScreen} options={{ headerShown: true, title: hi ? hiText('फ़ोटो और वीडियो') : 'Photos & Videos' }} />
      <Stack.Screen name="OwnerPackages" component={OwnerPackagesScreen} options={{ headerShown: true, title: hi ? hiText('पैकेज') : 'Packages' }} />
      <Stack.Screen name="OwnerConnect" component={OwnerConnectScreen} options={{ headerShown: true, title: 'FastQue Connect' }} />
      <Stack.Screen name="OwnerConnectChat" component={OwnerConnectChatScreen} options={({ route }) => ({ headerShown: true, title: route.params.title ?? 'Chat' })} />
      <Stack.Screen name="OwnerHireStaff" component={OwnerHireStaffScreen} options={{ headerShown: true, title: hi ? hiText('स्टाफ़ भर्ती') : 'Hire Staff' }} />
      <Stack.Screen name="OwnerCustomers" component={OwnerCustomersScreen} options={{ headerShown: true, title: t.customersLabel }} />
      <Stack.Screen
        name="OwnerCustomerDetail"
        component={OwnerCustomerDetailScreen}
        options={{ headerShown: true, title: t.customerLabel }}
      />
    </Stack.Navigator>
  );
}
