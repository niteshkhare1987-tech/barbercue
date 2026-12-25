import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { StyleSheet, Text, View } from 'react-native';
import { DASHBOARD_PATHS, readsHindi, type ChairOptionDto, type DashboardQueueDto } from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { hiText } from '../../lib/hi-text';
import { useLanguage } from '../../lib/language-context';
import { getRealtimeSocket, joinSalonRoom, onReconnect } from '../../lib/realtime';
import { font, fontSize, lineHeightFor, space } from '../../lib/theme';
import { useThemedStyles, type ThemeTokens } from '../../lib/theme-mode';
import { Button, Card, InlineError, Skeleton } from '../ui';
import { ChairModeRow, type ChairOccupancy } from './ChairModeRow';

const salonBase = (salonId: string) => `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}`;

/** "Chair 2" before "Chair 10"; names without a number keep their alphabetical place at the end. */
function byChairNumber(a: ChairOptionDto, b: ChairOptionDto): number {
  const number = (label: string) => Number(/\d+/.exec(label)?.[0] ?? Infinity);
  const [x, y] = [number(a.label), number(b.label)];
  return x === y ? a.label.localeCompare(b.label) : x < y ? -1 : 1;
}

/** Every chair with its ONLINE / OFFLINE switch. The caller owns the chair list and reloads it in `onChanged`. */
export function ChairStatusCard({ salonId, chairs, onChanged }: { salonId: string; chairs: ChairOptionDto[]; onChanged: () => Promise<unknown> }) {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function post(id: string, action: string) {
    setBusyId(id);
    setError(null);
    try {
      await apiFetch(`${salonBase(salonId)}/${DASHBOARD_PATHS.chairOccupancy}/${action}`, { method: 'POST' });
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotCompleteAction);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{hi ? hiText('कुर्सियों की स्थिति') : 'Chair status'}</Text>
        {chairs.some((c) => c.occupancy === 'LOCAL') && (
          <Button title={hi ? hiText('सभी ऑनलाइन') : 'All online'} variant="outline" onPress={() => void post('all-local', DASHBOARD_PATHS.freeAllLocal)} loading={busyId === 'all-local'} />
        )}
      </View>
      {error ? <InlineError message={error} /> : null}
      {chairs.length === 0 ? <Text style={styles.empty}>{hi ? hiText('अभी कोई चालू कुर्सी नहीं।') : 'No active chairs yet.'}</Text> : null}
      {[...chairs].sort(byChairNumber).map((chair) => (
        <ChairModeRow
          key={chair.id}
          label={chair.label}
          occupancy={(chair.occupancy ?? 'FREE') as ChairOccupancy}
          tokenNumber={chair.tokenNumber}
          busy={busyId === chair.id}
          hi={hi}
          onGoOffline={() => void post(chair.id, `${chair.id}/${DASHBOARD_PATHS.occupyLocal}`)}
          onGoOnline={() => void post(chair.id, `${chair.id}/${DASHBOARD_PATHS.freeLocal}`)}
        />
      ))}
    </Card>
  );
}

/** Shop settings: the same card, loading the chairs itself and following live queue changes. */
export function OwnerChairStatus({ salonId }: { salonId: string }) {
  const styles = useThemedStyles(makeStyles);
  const { language } = useLanguage();
  const hi = readsHindi(language);
  const [loaded, setLoaded] = useState<{ salonId: string; chairs: ChairOptionDto[] } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const { chairs } = await apiFetch<DashboardQueueDto>(`${salonBase(salonId)}/${DASHBOARD_PATHS.queue}`);
      setLoaded({ salonId, chairs });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [salonId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    const socket = getRealtimeSocket();
    joinSalonRoom(salonId);
    const onUpdate = (payload: { salonId: string }) => { if (payload.salonId === salonId) void load(); };
    socket.on('queue.updated', onUpdate);
    const unsubscribeReconnect = onReconnect(() => void load());
    return () => {
      socket.off('queue.updated', onUpdate);
      unsubscribeReconnect();
    };
  }, [salonId, load]);

  // Never show one shop's chairs under another; a failed refresh keeps the list already on screen.
  if (loaded?.salonId === salonId) return <ChairStatusCard salonId={salonId} chairs={loaded.chairs} onChanged={load} />;
  if (!failed) return <Skeleton style={styles.skeleton} />;
  return (
    <Card style={styles.card}>
      <InlineError message={hi ? hiText('कुर्सियाँ लोड नहीं हो सकीं।') : 'Could not load the chairs.'} />
      <Button title={hi ? hiText('फिर कोशिश करें') : 'Retry'} variant="outline" onPress={() => void load()} />
    </Card>
  );
}

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  card: { marginBottom: space[3] },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space[2] },
  title: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: color.ink },
  empty: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, color: color.muted },
  skeleton: { height: 160, marginBottom: space[3] },
});
