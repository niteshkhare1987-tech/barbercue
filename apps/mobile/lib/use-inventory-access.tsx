import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useIsFocused, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { ASSISTANT_PATHS, INVENTORY_SUITE_PATHS as P, type AssistantAccessDto, type InventoryBranchDto } from '@barbercue/shared';
import { apiFetch } from './api';
import { useBrandBarActions } from '../components/TopBrandBar';
import { BrandIcon } from '../components/owner/dashboard/parts';

/** The branches this person may manage, straight from the server. */
export function useInventoryBranches() {
  const [branches, setBranches] = useState<InventoryBranchDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    setError(null);
    try { setBranches(await apiFetch<InventoryBranchDto[]>(`${P.all}/${P.branches}`)); } catch (e) { setError(e ?? new Error('unknown')); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { branches, error, reload: load };
}

/** Asked again on every page; this only stops the icon blinking while the answer comes. */
let lastSeen = false;

/** The assistant as one small icon beside the centred logo, in place of the floating button. */
export function useAssistantIcon(navigation: NavigationProp<ParamListBase>, salonId: string | null) {
  const open = useCallback(() => {
    const tabs = navigation.getParent();
    // The same pages are shown to owners and to managers, whose assistant sits in another tab.
    const tab = tabs?.getState()?.routeNames.includes('StaffAccountTab') ? 'StaffAccountTab' : 'OwnerAccountTab';
    tabs?.navigate(tab, { screen: 'Assistant', initial: false, params: { salonId: salonId ?? undefined } } as never);
  }, [navigation, salonId]);
  const focused = useIsFocused();
  const [on, setOn] = useState(lastSeen);
  useEffect(() => {
    let active = true;
    apiFetch<AssistantAccessDto>(`${ASSISTANT_PATHS.assistant}/${ASSISTANT_PATHS.access}`)
      .then((a) => { lastSeen = a?.enabled === true; if (active) setOn(lastSeen); })
      .catch(() => { if (active) setOn(false); });
    return () => { active = false; };
  }, []);
  const action = useMemo(() => (focused && on ? (
    <Pressable testID="assistant-header-button" accessibilityRole="button" accessibilityLabel="Open FastQue Assistant" onPress={open} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <BrandIcon name="sparkle" size={28} />
    </Pressable>
  ) : null), [focused, on, open]);
  useBrandBarActions(action, true);
}
const styles = StyleSheet.create({ button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, pressed: { opacity: 0.7 } });
