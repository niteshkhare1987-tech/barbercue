import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { NavigatorScreenParams } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { INVENTORY_SUITE_PATHS, readsHindi, type InventoryBranchDto } from '@barbercue/shared';
import StaffTodayScreen from '../screens/staff/StaffTodayScreen';
import StaffInventoryStack from './StaffInventoryStack';
import { apiFetch } from '../lib/api';
import { hiText } from '../lib/hi-text';
import DashboardAccountStack, { type DashboardAccountStackParamList } from './DashboardAccountStack';
import { SalonProvider } from '../lib/salon-context';
import { AssistantFab } from '../components/assistant/AssistantFab';
import { ThemeFab } from '../components/ThemeFab';
import { navigationRef } from './navigation-ref';
import { useUnreadNotificationCount } from '../lib/notifications';
import { useLanguage } from '../lib/language-context';
import { fastQue, font } from '../lib/theme';
import { TabIcon, type TabIconName } from '../components/ui/TabIcon';
import { useThemeTokens } from '../lib/theme-mode';

export type StaffTabParamList = {
  StaffTodayTab: undefined;
  /** Only for someone who manages a shop's inventory. */
  StaffInventoryTab: undefined;
  StaffAccountTab: NavigatorScreenParams<DashboardAccountStackParamList> | undefined;
};

const Tab = createBottomTabNavigator<StaffTabParamList>();

// Mounted only for an authenticated user whose roles include SALON_STAFF but not SALON_OWNER
// (see App.tsx) — deliberately just two tabs. Staff has no shop-management surface (that stays
// on OwnerNavigator's Dashboard/Shop tabs only). A shop manager also gets Inventory, when the
// server says they may manage one; every request is checked again there.
export default function StaffNavigator() {
  const { fastQue } = useThemeTokens();
  const unreadCount = useUnreadNotificationCount();
  const { t, language } = useLanguage();
  const manages = useManagesInventory();
  const insets = useSafeAreaInsets();
  return (
    <SalonProvider>
      <Tab.Navigator
        screenOptions={{
          headerShown: false,
        tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: fastQue.pink,
          tabBarInactiveTintColor: fastQue.textMuted,
          tabBarStyle: { backgroundColor: fastQue.glassStrong, borderTopColor: fastQue.border, borderTopWidth: 1, height: 60 + insets.bottom, paddingBottom: 8 + insets.bottom, paddingTop: 8 },
          tabBarLabelStyle: { fontFamily: font.bodySemiBold, fontSize: 11 },
          tabBarIconStyle: { marginTop: 2 },
        }}
      >
        <Tab.Screen name="StaffTodayTab" component={StaffTodayScreen} options={tabOptions(t.tabToday, 'today')} />
        {manages ? <Tab.Screen name="StaffInventoryTab" component={StaffInventoryStack} options={tabOptions(readsHindi(language) ? hiText('स्टॉक') : 'Inventory', 'shop')} /> : null}
        <Tab.Screen
          name="StaffAccountTab"
          component={DashboardAccountStack}
          options={{
            ...tabOptions(t.tabAccount, 'account'),
            tabBarBadge: unreadCount > 0 ? (unreadCount > 9 ? '9+' : unreadCount) : undefined,
            // See the matching comment in RootNavigator.tsx — resets the nested Account stack
            // (which the notification bell navigates into via {screen: 'Notifications'}) back to
            // its root the moment this tab loses focus, so Account never silently reopens on
            // Notifications.
            popToTopOnBlur: true,
          }}
        />
      </Tab.Navigator>
      <ThemeFab tabBarHeight={60 + insets.bottom} includeBottomInset />
      <AssistantFab tabBarHeight={60 + insets.bottom} includeBottomInset onOpen={() => navigationRef.navigate('StaffAccountTab', { screen: 'Assistant', initial: false })} />
    </SalonProvider>
  );
}

function useManagesInventory(): boolean {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    let on = true;
    apiFetch<InventoryBranchDto[]>(`${INVENTORY_SUITE_PATHS.all}/${INVENTORY_SUITE_PATHS.branches}`)
      .then((b) => { if (on) setYes(Array.isArray(b) && b.length > 0); })
      .catch(() => undefined);
    return () => { on = false; };
  }, []);
  return yes;
}

function tabOptions(label: string, icon: TabIconName) {
  return {
    tabBarLabel: label,
    tabBarAccessibilityLabel: label,
    tabBarIcon: ({ color, size }: { color: string; size: number }) => <TabIcon name={icon} color={color} size={size} />,
  };
}
