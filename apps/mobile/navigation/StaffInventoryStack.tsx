import { createNativeStackNavigator } from '@react-navigation/native-stack';
import OwnerInventoryScreen from '../screens/owner/OwnerInventoryScreen';
import OwnerInventoryPageScreen from '../screens/owner/OwnerInventoryPageScreen';
import { useThemeTokens } from '../lib/theme-mode';
import type { InventoryPageParams, OwnerInventoryParams } from './inventory-pages';

export type StaffInventoryParamList = { OwnerInventory: OwnerInventoryParams; OwnerInventoryPage: InventoryPageParams };
const Stack = createNativeStackNavigator<StaffInventoryParamList>();

/** The same inventory the owner has, for a shop manager. The server limits them to the shops they manage. */
export default function StaffInventoryStack() {
  const { color } = useThemeTokens();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.surface } }}>
      <Stack.Screen name="OwnerInventory" component={OwnerInventoryScreen} initialParams={{ staff: true }} />
      <Stack.Screen name="OwnerInventoryPage" component={OwnerInventoryPageScreen} />
    </Stack.Navigator>
  );
}
