import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Alert, Linking, Modal, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import {
  DASHBOARD_PATHS,
  Language,
  SERVICE_BUFFER_CHOICES,
  formatMoney,
  telHrefFor,
  type ChairOptionDto,
  type ServiceOptionDto,
  type DashboardQueueDto,
  type QueueEntryDetailDto,
  type StaffStatusDto,
  readsHindi,
} from '@barbercue/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { newIdempotencyKey } from '../../lib/idempotency';
import { queueTurnWhatsAppText, whatsappLink, whatsappNumber } from '../../lib/whatsapp';
import { getRealtimeSocket, joinSalonRoom, onReconnect } from '../../lib/realtime';
import { friendlyQueueActionError, liveQueuePaths, type LiveQueueAction } from '../../lib/live-queue-actions';
import { useLanguage } from '../../lib/language-context';
import { color, font, fontSize, lineHeightFor, radius, space } from '../../lib/theme';
import { Card, Button, EmptyState, Skeleton, InlineError } from '../ui';
import { VisitFeedback } from '../owner/VisitFeedback';
import { CreateInvoiceButton } from '../owner/InvoiceTools';
import { openOwnerInvoice } from '../../lib/owner-invoice-link';
import { ServiceUsageSheet } from '../owner/ServiceUsageSheet';
import type { CompleteServiceInput, ServiceSessionBillDto, UiStrings } from '@barbercue/shared';
import { ChairStatusCard } from './ChairStatusCard';
import { AddOnServicesRow, visitServiceLabel } from './AddOnServicesRow';
import { useThemedStyles, useThemeTokens, type ThemeTokens } from '../../lib/theme-mode';
import { hiDateLocale, hiText } from '../../lib/hi-text';

// Shift a YYYY-MM-DD by whole days (pure calendar maths, no time zone involved).
function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const moved = new Date(Date.UTC(y, m - 1, d + days));
  return moved.toISOString().slice(0, 10);
}

function dashboardBase(salonId: string): string {
  return `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}/${DASHBOARD_PATHS.queue}`;
}

function statusLabel(t: UiStrings, status: string): string {
  const labels: Record<string, string> = {
    WAITING: t.waiting,
    CALLED: t.statusCalledShort,
    IN_SERVICE: t.inService,
    COMPLETED: t.statusCompleted,
    NO_SHOW: t.statusNoShow,
    CANCELLED: t.statusCancelled,
  };
  return labels[status] ?? status;
}

// Booking/queue resource-reservation mission (Part 19) — the same derived, non-PII operational
// availability the web dashboard shows (Part 18), so this chip list stops presenting every
// ACTIVE-status barber as equally assignable. The assign POST remains the authority regardless —
// this is presentation only, matching the backend's own StaffStatusDto.availabilityState.
function staffAvailabilityLabel(s: StaffStatusDto, language: Language): string | null {
  if (s.availabilityState === 'RESERVED' && s.busyUntil) {
    return `Booked · ${new Date(s.busyUntil).toLocaleTimeString(readsHindi(language) ? hiDateLocale() : 'en-IN', { hour: 'numeric', minute: '2-digit' })}`;
  }
  if (s.availabilityState === 'IN_SERVICE') return 'In service';
  if (s.availabilityState === 'RESERVED') return 'Booked';
  return null;
}

function EntryRow({
  entry,
  chairs,
  activeStaff,
  services,
  onAction,
  noShowEnabled = true,
}: {
  noShowEnabled?: boolean;
  entry: QueueEntryDetailDto;
  chairs: ChairOptionDto[];
  activeStaff: StaffStatusDto[];
  services: ServiceOptionDto[];
  onAction: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const [assigning, setAssigning] = useState(false);
  // Part 7 — an appointment booked with a specific barber locks normal assignment to that barber
  // server-side (QueueErrorCode.APPOINTMENT_STAFF_LOCKED); pre-selecting it here means the common
  // case never even shows a choice that would just be rejected.
  const [staffId, setStaffId] = useState<string | null>(entry.preferredStaffId);
  const [chairId, setChairId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Website parity: "which products did you use?" before completing (skipped when no recipe applies).
  const [usageOpen, setUsageOpen] = useState(false);
  // Completing asks whether the customer paid in full; a discount amount is typed here.
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountText, setDiscountText] = useState('');
  const [discountUnit, setDiscountUnit] = useState<'amount' | 'percent'>('amount');
  const discountRef = useRef<CompleteServiceInput>({});
  const staffOptions = entry.preferredStaffId
    ? activeStaff.filter((s) => s.id === entry.preferredStaffId)
    : activeStaff;

  const arrived = entry.arrivedAt !== null && entry.arrivedAt !== undefined;
  const telHref = telHrefFor(entry.customerPhone);

  async function run(action: LiveQueueAction, request: () => Promise<unknown>) {
    setSubmitting(action);
    setError(null);
    try {
      await request();
      setAssigning(false);
      onAction();
    } catch (err) {
      setError(friendlyQueueActionError(err, t, action));
      // A conflict means the list is stale (another operator acted first) - refresh to current truth.
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) onAction();
    } finally {
      setSubmitting(null);
    }
  }

  // Cancel / no-show / complete are final, so they always ask first.
  function confirmThen(title: string, body: string, actionLabel: string, proceed: () => void) {
    Alert.alert(title, body, [
      { text: t.keepEntryAction, style: 'cancel' },
      { text: actionLabel, style: 'destructive', onPress: proceed },
    ]);
  }

  function call() {
    return run('call', () => apiFetch(liveQueuePaths.call(entry.id), { method: 'POST' }));
  }
  function markArrived() {
    return run('arrive', () => apiFetch(liveQueuePaths.arrive(entry.id), { method: 'POST' }));
  }
  function noShow() {
    return run('noShow', () => apiFetch(liveQueuePaths.noShow(entry.id), { method: 'POST' }));
  }
  function cancel() {
    return run('cancel', () => apiFetch(liveQueuePaths.cancel(entry.id), { method: 'POST' }));
  }
  function confirmAssign() {
    if (!staffId || !chairId) return;
    return run('assign', () =>
      apiFetch(liveQueuePaths.assign(entry.id), {
        method: 'POST',
        headers: { 'Idempotency-Key': newIdempotencyKey() },
        body: JSON.stringify({ staffId, chairId, ...(entry.serviceId ? { serviceId: entry.serviceId } : {}) }),
      }),
    );
  }
  function complete() {
    const sessionId = entry.activeServiceSessionId;
    if (!sessionId) return;
    const discount = discountRef.current;
    return run('complete', () =>
      apiFetch(liveQueuePaths.complete(sessionId), {
        method: 'POST',
        ...(discount.discountAmount || discount.discountPercent ? { body: JSON.stringify(discount) } : {}),
      }),
    );
  }
  async function confirmPayment() {
    const hi = readsHindi(language);
    // The bill only helps the shop collect the right amount; completing works without it.
    const bill = entry.activeServiceSessionId
      ? await apiFetch<ServiceSessionBillDto>(liveQueuePaths.bill(entry.activeServiceSessionId)).catch(() => null)
      : null;
    const money = (amount: number) => formatMoney(amount, bill?.currency ?? null);
    const billLine = !bill
      ? ''
      : bill.offer
        ? `${hi ? hiText('बिल') : 'Bill'}: ${money(bill.subtotal)} − ${money(bill.offer.saving)} (${bill.offer.title}) = ${money(bill.total)}\n\n`
        : `${hi ? hiText('बिल') : 'Bill'}: ${money(bill.total)}\n\n`;
    Alert.alert(t.confirmCompleteServiceTitle, billLine + t.confirmCompleteServiceBody, [
      { text: t.keepEntryAction, style: 'cancel' },
      { text: hi ? hiText('पूरा पैसा मिला') : 'Paid in full', onPress: () => { discountRef.current = {}; setUsageOpen(true); } },
      { text: hi ? hiText('छूट दी') : 'Gave discount', onPress: () => { setDiscountText(''); setDiscountOpen(true); } },
    ]);
  }
  const discountValid = Number(discountText) > 0 && (discountUnit === 'amount' || Number(discountText) <= 100);
  function applyDiscount() {
    const value = Math.round(Number(discountText) * 100) / 100;
    if (!discountValid) return;
    discountRef.current = discountUnit === 'amount' ? { discountAmount: value } : { discountPercent: value };
    setDiscountOpen(false);
    setUsageOpen(true);
  }
  // A separate, explicit telephone action - deliberately NOT the queue-state "Call" above.
  async function phoneCustomer() {
    if (!telHref) return;
    setError(null);
    try {
      await Linking.openURL(telHref);
    } catch {
      setError(t.couldNotCompleteAction);
    }
  }

  const active = entry.status === 'WAITING' || entry.status === 'CALLED';

  return (
    <Card style={styles.entryCard}>
      <View style={styles.entryHeaderRow}>
        <Text style={styles.token}>#{entry.tokenNumber}</Text>
        <Text style={styles.statusBadge}>{statusLabel(t, entry.status)}</Text>
      </View>

      <Text style={[styles.customerName, !entry.customerName && styles.customerMissing]}>
        {entry.customerName ?? t.customerNameMissing}
      </Text>
      <View style={styles.phoneRow}>
        <Text style={[styles.phoneText, !entry.customerPhone && styles.customerMissing]}>
          {entry.customerPhone ?? t.customerPhoneMissing}
        </Text>
        {telHref && (
          <Button title={t.phoneCustomerAction} variant="outline" onPress={() => void phoneCustomer()} style={styles.phoneButton} />
        )}
        {active && whatsappNumber(entry.customerPhone) && (
          <Button
            title="WhatsApp"
            variant="outline"
            onPress={() =>
              void Linking.openURL(
                whatsappLink(queueTurnWhatsAppText({ customerName: entry.customerName, tokenNumber: entry.tokenNumber, position: entry.position }), entry.customerPhone),
              ).catch(() => setError(t.couldNotCompleteAction))
            }
            style={styles.phoneButton}
          />
        )}
      </View>

      {entry.customerEmail ? <Text selectable style={styles.meta}>{entry.customerEmail}</Text> : null}
      {visitServiceLabel(entry) && <Text style={styles.meta}>{visitServiceLabel(entry)}</Text>}
      <Text style={[styles.arrivalState, arrived ? styles.arrivalYes : styles.arrivalNo]}>
        {arrived ? t.arrivedStatus : t.notYetArrivedStatus}
      </Text>
      {entry.assignedStaffName && (
        <Text style={styles.meta}>
          {entry.assignedStaffName}
          {entry.assignedChairLabel ? ` - ${entry.assignedChairLabel}` : ''}
        </Text>
      )}
      {error && <InlineError message={error} />}

      {(entry.status === 'WAITING' || entry.status === 'CALLED' || entry.status === 'IN_SERVICE') && (
        <AddOnServicesRow entry={entry} services={services} onChanged={onAction} />
      )}

      {active && !arrived && (
        <Button title={t.markArrivedAction} onPress={() => void markArrived()} loading={submitting === 'arrive'} style={styles.fullButton} />
      )}

      {entry.status === 'WAITING' && (
        <View style={styles.actionRow}>
          <Button title={t.callAction} variant={arrived ? 'primary' : 'outline'} onPress={() => void call()} loading={submitting === 'call'} style={styles.actionButton} />
          <Button
            title={t.cancelAction}
            variant="outline"
            onPress={() => confirmThen(t.confirmCancelEntryTitle, t.confirmCancelEntryBody, t.cancelAction, () => void cancel())}
            loading={submitting === 'cancel'}
            style={styles.actionButton}
          />
        </View>
      )}

      {entry.status === 'CALLED' && !assigning && (
        <View style={styles.actionRow}>
          {arrived && <Button title={t.assignAction} onPress={() => setAssigning(true)} style={styles.actionButton} />}
          {noShowEnabled && (
            <Button
              title={t.noShowAction}
              variant="outline"
              onPress={() => confirmThen(t.confirmNoShowEntryTitle, t.confirmNoShowEntryBody, t.noShowAction, () => void noShow())}
              loading={submitting === 'noShow'}
              style={styles.actionButton}
            />
          )}
          <Button
            title={t.cancelAction}
            variant="outline"
            onPress={() => confirmThen(t.confirmCancelEntryTitle, t.confirmCancelEntryBody, t.cancelAction, () => void cancel())}
            loading={submitting === 'cancel'}
            style={styles.actionButton}
          />
        </View>
      )}

      {entry.status === 'CALLED' && assigning && (
        <View style={styles.assignPanel}>
          <Text style={styles.assignLabel}>{t.barberLabel}</Text>
          {entry.preferredStaffId && (
            <Text style={styles.meta}>
              Booked with {entry.preferredStaffName ?? 'a specific barber'}. Use Reassign after check-in to change it.
            </Text>
          )}
          <View style={styles.chipRow}>
            {staffOptions.map((s) => {
              const busy = s.availabilityState === 'RESERVED' || s.availabilityState === 'IN_SERVICE';
              const label = staffAvailabilityLabel(s, language);
              return (
                <Pressable
                  key={s.id}
                  disabled={busy}
                  style={[styles.chip, staffId === s.id && styles.chipActive, busy && styles.chipDisabled]}
                  onPress={() => setStaffId(s.id)}
                >
                  <Text style={[styles.chipText, staffId === s.id && styles.chipTextActive]}>
                    {s.displayName}
                    {label ? ` · ${label}` : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.assignLabel}>{t.chairLabel}</Text>
          <View style={styles.chipRow}>
            {chairs.filter((c) => (c.occupancy ?? 'FREE') === 'FREE').map((c) => (
              <Pressable key={c.id} style={[styles.chip, chairId === c.id && styles.chipActive]} onPress={() => setChairId(c.id)}>
                <Text style={[styles.chipText, chairId === c.id && styles.chipTextActive]}>{c.label}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.actionRow}>
            <Button
              title={t.confirmAssignmentAction}
              onPress={() => void confirmAssign()}
              loading={submitting === 'assign'}
              disabled={!staffId || !chairId}
              style={styles.actionButton}
            />
            <Button title={t.cancelAction} variant="outline" onPress={() => setAssigning(false)} style={styles.actionButton} />
          </View>
        </View>
      )}

      {entry.status === 'IN_SERVICE' && (
        <Button
          title={t.completeAction}
          onPress={() => void confirmPayment()}
          loading={submitting === 'complete'}
          style={styles.fullButton}
        />
      )}
      <Modal transparent animationType="fade" visible={discountOpen} onRequestClose={() => setDiscountOpen(false)}>
        <View style={styles.discountBackdrop}>
          <View style={styles.discountBox}>
            <Text style={styles.discountTitle}>{readsHindi(language) ? hiText('कितनी छूट दी?') : 'Discount given'}</Text>
            <View style={styles.discountUnits}>
              <Button title="₹" variant={discountUnit === 'amount' ? undefined : 'outline'} onPress={() => setDiscountUnit('amount')} />
              <Button title="%" variant={discountUnit === 'percent' ? undefined : 'outline'} onPress={() => setDiscountUnit('percent')} />
            </View>
            <TextInput accessibilityLabel="Discount amount" value={discountText} onChangeText={setDiscountText} keyboardType="decimal-pad" autoFocus style={styles.discountInput} />
            <Button title={t.completeAction} onPress={applyDiscount} disabled={!discountValid} />
            <Button title={t.keepEntryAction} variant="outline" onPress={() => setDiscountOpen(false)} />
          </View>
        </View>
      </Modal>
      {usageOpen && <ServiceUsageSheet queueEntryId={entry.id} mode="complete" onClose={() => setUsageOpen(false)} onComplete={() => complete()} />}
    </Card>
  );
}

export interface LiveQueuePanelHandle {
  /** Issue 4 (mobile stabilization mission) — lets an ancestor's pull-to-refresh (a plain
   * <Screen refreshing/onRefresh>, which this panel does not render itself) trigger the same
   * refetch as focus/realtime already do, without duplicating this panel's own load logic. */
  refresh: () => Promise<void>;
}

/**
 * The live-queue list + operational actions (call/assign/no-show/complete), shared by Owner's
 * Queue tab and Staff's Today tab — the backend permits both roles identically
 * (@Roles(SALON_STAFF, SALON_OWNER) on DashboardQueueController), so there is no authorization
 * reason to give them different queue UIs. What differs between the two roles is which *other*
 * tabs exist around this one (Owner also gets Dashboard/Shop; Staff does not) — enforced by each
 * navigator's own tab set, not by anything in this component.
 */
export const LiveQueuePanel = forwardRef<LiveQueuePanelHandle, { salonId: string; ownerTools?: boolean }>(function LiveQueuePanel(
  { salonId, ownerTools = false },
  ref,
) {
  const { color, resolved, surface } = useThemeTokens();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useLanguage();
  const hi = readsHindi(language);
  const [data, setData] = useState<DashboardQueueDto | null>(null);
  const [view, setView] = useState<QueueView>('active');
  // Date picker for the finished / cancelled views ('' = today in the shop's own time zone).
  const [pickedDate, setPickedDate] = useState('');
  const todayRef = useRef('');
  const [autoBusy, setAutoBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [arrivalSnoozes, setArrivalSnoozes] = useState<Record<string, number>>({});
  const [arrivalClock, setArrivalClock] = useState(Date.now());
  const [arrivalBusy, setArrivalBusy] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setArrivalClock(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  const hasDataRef = useRef(false);

  // `silent` refreshes (after an operator action, on a realtime event, after a reconnect) keep the
  // list mounted. A non-silent load swaps the whole panel for skeletons, which remounts every card
  // and would wipe an in-progress assignment or the error message the owner is reading.
  const load = useCallback(
    (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      return apiFetch<DashboardQueueDto>(`${dashboardBase(salonId)}${pickedDate ? `?date=${pickedDate}` : ''}`)
        .then((next) => {
          hasDataRef.current = true;
          if (!pickedDate && next.selectedDate) todayRef.current = next.selectedDate;
          setData(next);
          setError(null);
        })
        .catch((err: unknown) => {
          // A failed background refresh must not replace a list the owner is already looking at.
          if (silent && hasDataRef.current) return;
          setError(err instanceof ApiError ? err.message : t.couldNotLoadQueue);
        })
        .finally(() => {
          if (!silent) setLoading(false);
        });
    },
    [salonId, t, pickedDate],
  );

  useImperativeHandle(ref, () => ({ refresh: () => load() }), [load]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useEffect(() => {
    const socket = getRealtimeSocket();
    joinSalonRoom(salonId);
    function onUpdate(payload: { salonId: string }) {
      if (payload.salonId === salonId) void load(true);
    }
    socket.on('queue.updated', onUpdate);
    socket.on('queue.entry.called', onUpdate);
    const unsubscribeReconnect = onReconnect(() => void load(true)); // Phase 15: resync after reconnect
    return () => {
      socket.off('queue.updated', onUpdate);
      socket.off('queue.entry.called', onUpdate);
      unsubscribeReconnect();
    };
  }, [salonId, load]);

  if (loading) {
    return (
      <>
        <Skeleton style={styles.skeleton} />
        <Skeleton style={styles.skeleton} />
      </>
    );
  }
  if (error || !data) {
    return <InlineError message={error ?? t.couldNotLoadQueue} />;
  }

  const activeStaff = data.staffRoster.filter((s) => s.status === 'ACTIVE');
  const activeEntries = data.entries.filter((e) => e.status !== 'COMPLETED' && e.status !== 'CANCELLED' && e.status !== 'NO_SHOW');
  const arrivalEntry = activeEntries.find((entry) =>
    Boolean(entry.arrivalPromptSentAt) && !entry.arrivedAt &&
    (arrivalSnoozes[entry.id] ?? 0) < arrivalClock
  );
  function confirmArrivalAtShop() {
    if (!arrivalEntry || arrivalBusy) return;
    Alert.alert(
      'Confirm physical arrival',
      'Did you personally verify this Live Queue customer is physically at your shop?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, confirmed', onPress: async () => {
          setArrivalBusy(true);
          try {
            await apiFetch(liveQueuePaths.arrive(arrivalEntry.id), { method: 'POST' });
            await load(true);
          } catch (err) {
            Alert.alert('Could not confirm arrival', err instanceof ApiError ? err.message : 'Please retry.');
          } finally {
            setArrivalBusy(false);
          }
        } },
      ],
    );
  }

  // Owners have this card in Shop settings; staff have no settings page, so it stays here for them.
  const chairStatus = ownerTools ? null : <ChairStatusCard salonId={salonId} chairs={data.chairs} onChanged={() => load(true)} />;

  // Website parity (LiveQueueConsole): Completed today / No-show / History views from the server's
  // own sections, an invoice on every completed visit, and the automatic-assignment switch.
  const completed = data.sections?.completedToday ?? [];
  const historyToday = data.sections?.historyToday ?? [];
  const noShows = historyToday.filter((e) => e.status === 'NO_SHOW');
  const history = historyToday.filter((e) => e.status !== 'NO_SHOW');
  const base = `${DASHBOARD_PATHS.dashboard}/${DASHBOARD_PATHS.salons}/${salonId}`;

  async function toggleAutoAssign(next: boolean) {
    setAutoBusy(true);
    setError(null);
    try {
      await apiFetch(`${base}/queue/settings`, { method: 'PATCH', body: JSON.stringify({ autoAssignEnabled: next }) });
      await load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotCompleteAction);
    } finally {
      setAutoBusy(false);
    }
  }

  const shownDate = pickedDate || data.selectedDate || '';
  const dateRow = shownDate ? (
    <View style={styles.tabRow}>
      <Pressable accessibilityRole="button" onPress={() => setPickedDate(shiftDate(shownDate, -1))} style={styles.chip}>
        <Text style={styles.chipText}>{'◀'}</Text>
      </Pressable>
      <Text style={styles.chipText}>{`${hi ? hiText('तारीख') : 'Date'}: ${shownDate}`}</Text>
      <Pressable accessibilityRole="button" disabled={!pickedDate} onPress={() => {
        const next = shiftDate(pickedDate, 1);
        setPickedDate(todayRef.current && next >= todayRef.current ? '' : next);
      }} style={[styles.chip, !pickedDate && { opacity: 0.4 }]}>
        <Text style={styles.chipText}>{'▶'}</Text>
      </Pressable>
      {pickedDate ? (
        <Pressable accessibilityRole="button" onPress={() => setPickedDate('')} style={styles.chip}>
          <Text style={styles.chipText}>{hi ? hiText('आज') : 'Today'}</Text>
        </Pressable>
      ) : null}
    </View>
  ) : null;

  const tabs = (
    <View>
    {dateRow}
    <View style={styles.tabRow}>
      {([
        ['active', hi ? hiText('कतार') : 'Queue', activeEntries.length],
        ['completed', pickedDate ? (hi ? hiText('पूरे') : 'Completed') : (hi ? hiText('आज पूरे') : 'Completed today'), completed.length],
        ['noShow', hi ? hiText('नहीं आए') : 'No-show', noShows.length],
        ['history', hi ? hiText('इतिहास') : 'History', history.length],
      ] as const).map(([id, label, count]) => (
        <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: view === id }} onPress={() => setView(id)} style={[styles.chip, view === id && styles.chipActive]}>
          <Text style={[styles.chipText, view === id && styles.chipTextActive]}>{`${label} (${count})`}</Text>
        </Pressable>
      ))}
    </View>
    </View>
  );

  async function setBuffer(minutes: number) {
    if (minutes === data?.serviceBufferMinutes) return;
    setAutoBusy(true);
    setError(null);
    try {
      await apiFetch(`${base}/${DASHBOARD_PATHS.serviceBuffer}`, { method: 'PATCH', body: JSON.stringify({ serviceBufferMinutes: minutes }) });
      await load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.couldNotCompleteAction);
    } finally {
      setAutoBusy(false);
    }
  }

  const bufferRow = !ownerTools || typeof data.serviceBufferMinutes !== 'number' ? null : (
    <View style={styles.bufferBox}>
      <Text style={styles.autoLabel}>{hi ? hiText('हर सेवा के बाद बफ़र') : 'Buffer after each service'}</Text>
      <View style={styles.chipRow}>
        {SERVICE_BUFFER_CHOICES.map((minutes) => {
          const selected = data.serviceBufferMinutes === minutes;
          return (
            <Pressable
              key={minutes}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: autoBusy }}
              accessibilityLabel={minutes === 0 ? (hi ? hiText('कोई बफ़र नहीं') : 'No buffer') : `${minutes} min`}
              disabled={autoBusy}
              onPress={() => void setBuffer(minutes)}
              style={[styles.chip, selected && styles.chipActive]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                {minutes === 0 ? (hi ? hiText('कोई नहीं') : 'None') : `${minutes} min`}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  const autoAssign = !ownerTools || data.autoAssignEnabled === undefined ? null : (
    <>
      <View style={styles.autoRow}>
        <Text style={styles.autoLabel} numberOfLines={1}>{hi ? hiText('स्वचालित असाइनमेंट') : 'Automatic assignment'}</Text>
        <Switch accessibilityLabel={hi ? hiText('स्वचालित असाइनमेंट') : 'Automatic assignment'} value={data.autoAssignEnabled === true} disabled={autoBusy} onValueChange={(next) => void toggleAutoAssign(next)} />
      </View>
      {bufferRow}
    </>
  );

  if (view !== 'active') {
    const list = view === 'completed' ? completed : view === 'noShow' ? noShows : history;
    return (
      <>
        {tabs}
        {list.length === 0 ? <EmptyState title={view === 'completed' ? (hi ? hiText('आज अभी कुछ पूरा नहीं हुआ') : 'Nothing completed yet today') : (hi ? hiText('कुछ नहीं') : 'Nothing here yet today')} /> : list.map((entry) => (
          <Card key={entry.id} style={styles.entryCard}>
            <View style={styles.entryHeaderRow}>
              <Text style={styles.token}>#{entry.tokenNumber}</Text>
              <Text style={styles.statusBadge}>{statusLabel(t, entry.status)}</Text>
            </View>
            <Text style={styles.customerName}>{entry.customerName?.trim() || `${hi ? hiText('ग्राहक') : 'Customer'} #${entry.tokenNumber}`}</Text>
            <Text style={styles.meta}>{[visitServiceLabel(entry), entry.assignedStaffName].filter(Boolean).join(' · ')}</Text>
            <VisitFeedback feedback={entry.feedback} phone={entry.customerPhone} customerName={entry.customerName} language={language} />
            {ownerTools && entry.status === 'COMPLETED' && (
              <View style={styles.fullButton}>
                <CreateInvoiceButton
                  base={base}
                  bookingId={entry.bookingId ?? null}
                  queueEntryId={entry.bookingId ? null : entry.id}
                  language={language}
                  onOpen={(invoice) => openOwnerInvoice(invoice.id)}
                />
              </View>
            )}
          </Card>
        ))}
      </>
    );
  }

  if (activeEntries.length === 0) {
    return <>{tabs}{autoAssign}{chairStatus}<EmptyState title={t.queueIsEmptyTitle} message={t.queueIsEmptyHint} /></>;
  }

  return (
    <>
      {tabs}
      {autoAssign}
      {chairStatus}
      <Modal transparent animationType="fade" visible={Boolean(arrivalEntry)}
        onRequestClose={() => undefined}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.92)', justifyContent: 'center', padding: 22 }}>
          <View style={{ backgroundColor: resolved === 'designed' ? '#fff' : surface.card, borderRadius: 18, padding: 26 }}>
            <Text style={{ fontSize: 23, fontWeight: 'bold', color: resolved === 'designed' ? '#111' : color.ink }}>Live Queue · Arrival check</Text>
            <Text style={{ marginVertical: 14, color: resolved === 'designed' ? '#111' : color.ink }}>
              Token #{arrivalEntry?.tokenNumber} · {arrivalEntry?.customerName ?? 'Customer'}.
              Estimated service time is around 10 minutes away. Has this customer physically arrived?
            </Text>
            <Text style={{ color: resolved === 'designed' ? '#222' : color.muted, marginBottom: 12 }}>
              Customer response: {arrivalEntry?.customerArrivalResponse === true ? 'Yes, self-reported'
                : arrivalEntry?.customerArrivalResponse === false ? 'Not yet' : 'Not answered'}
            </Text>
            <Button title="Confirm arrived at shop" loading={arrivalBusy} onPress={confirmArrivalAtShop} />
            <Button title="Not yet · Remind in 2 minutes" variant="outline"
              onPress={() => {
                if (!arrivalEntry) return;
                setArrivalSnoozes((prev) => ({ ...prev, [arrivalEntry.id]: Date.now() + 120_000 }));
              }} />
          </View>
        </View>
      </Modal>
      {activeEntries.map((entry) => (
        <EntryRow key={entry.id} entry={entry} chairs={data.chairs} activeStaff={activeStaff} services={data.services ?? []} onAction={() => void load(true)} noShowEnabled={data.noShowEnabled !== false} />
      ))}
    </>
  );
});

type QueueView = 'active' | 'completed' | 'noShow' | 'history';

const makeStyles = ({ color }: ThemeTokens) => StyleSheet.create({
  discountBackdrop: { flex: 1, justifyContent: 'center', padding: space[5], backgroundColor: 'rgba(0,0,0,0.5)' },
  discountBox: { gap: space[3], padding: space[5], borderRadius: radius.sm, backgroundColor: color.surface },
  discountTitle: { fontFamily: font.bodyBold, color: color.ink, fontSize: fontSize.base },
  discountUnits: { flexDirection: 'row', gap: space[3] },
  discountInput: { borderWidth: 1, borderColor: color.border, borderRadius: radius.sm, padding: space[3], color: color.ink, fontSize: fontSize.lg },
  bufferBox: { marginBottom: space[3], gap: space[2] },
  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[3] },
  skeleton: { height: 100, borderRadius: radius.lg, marginBottom: space[3] },
  entryCard: { marginBottom: space[3] },
  entryHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  token: { fontFamily: font.displaySemiBold, fontSize: fontSize.lg, lineHeight: lineHeightFor(fontSize.lg), color: color.ink },
  statusBadge: {
    fontFamily: font.bodyBold,
    fontSize: 11,
    lineHeight: lineHeightFor(11),
    letterSpacing: 0.5,
    color: color.gold,
    textTransform: 'uppercase',
  },
  customerName: { fontFamily: font.bodySemiBold, fontSize: fontSize.base, lineHeight: lineHeightFor(fontSize.base), color: color.ink, marginTop: space[1] },
  customerMissing: { color: color.muted, fontFamily: font.bodyRegular },
  phoneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2], marginTop: space[1] },
  phoneText: { flex: 1, fontFamily: font.bodyMedium, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.ink },
  phoneButton: { minWidth: 0 },
  arrivalState: { fontFamily: font.bodyBold, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), marginTop: space[1], textTransform: 'uppercase', letterSpacing: 0.4 },
  arrivalYes: { color: color.gold },
  arrivalNo: { color: color.muted },
  meta: { fontFamily: font.bodyRegular, fontSize: fontSize.sm, lineHeight: lineHeightFor(fontSize.sm), color: color.muted, marginTop: space[1] },
  actionRow: { flexDirection: 'row', gap: space[2], marginTop: space[3] },
  actionButton: { flex: 1 },
  fullButton: { marginTop: space[3] },
  assignPanel: { marginTop: space[3] },
  autoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2, paddingHorizontal: space[3], marginBottom: space[2], borderWidth: 1, borderColor: color.border, borderRadius: 12, backgroundColor: color.surface },
  autoLabel: { flex: 1, fontFamily: font.bodySemiBold, fontSize: fontSize.sm, color: color.ink },
  assignLabel: {
    fontFamily: font.bodySemiBold,
    fontSize: fontSize.xs,
    lineHeight: lineHeightFor(fontSize.xs),
    color: color.ink,
    marginBottom: space[2],
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], marginBottom: space[3] },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: space[2],
    paddingHorizontal: space[3],
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.border,
  },
  chipActive: { borderColor: color.accent, backgroundColor: color.accentSoft },
  // Part 19 — a reserved/in-service barber's chip reads as unavailable rather than an equally
  // pickable option; the assign POST still rejects it regardless if this is somehow bypassed.
  chipDisabled: { opacity: 0.5 },
  chipText: { fontFamily: font.bodyMedium, fontSize: fontSize.xs, lineHeight: lineHeightFor(fontSize.xs), color: color.muted },
  chipTextActive: { color: color.accent },
});
