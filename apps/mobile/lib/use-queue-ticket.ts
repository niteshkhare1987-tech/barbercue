import { useCallback, useEffect, useState } from 'react';
import { Vibration } from 'react-native';
import * as Speech from 'expo-speech';
import { Language, QUEUE_ENTRIES_PATH, SPEECH_LOCALE, voiceAnnouncementsFor, type QueueEntryDetailDto } from '@barbercue/shared';
import { apiFetch, ApiError } from './api';
import { useAuth } from './auth-context';
import { useLanguage } from './language-context';
import { getRealtimeSocket, joinSalonRoom, onReconnect } from './realtime';

export const ACTIVE_QUEUE_STATUSES: ReadonlySet<string> = new Set(['WAITING', 'CALLED', 'IN_SERVICE']);

/**
 * Everything a customer's live queue ticket does besides being drawn: it stays up to date
 * (`queue.updated`, `queue.entry.called`, after a lost connection, and every 15 s for a guest), says out
 * loud when the turn comes near, answers "have you arrived?", gives the shop's phone number and leaves
 * the line. Controlled by the caller: `entry` is the truth and every change goes through `onEntryChange`.
 */
export function useQueueTicket({ entry, onEntryChange, guestAccessToken, live = true }: {
  entry: QueueEntryDetailDto | null;
  onEntryChange: (entry: QueueEntryDetailDto | null) => void;
  guestAccessToken?: string | null;
  /** Off while another screen shows the same ticket, so nothing is announced twice. */
  live?: boolean;
}) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [turnAlert, setTurnAlert] = useState(false);
  const [shopPhone, setShopPhone] = useState<string | null>(null);
  const [responding, setResponding] = useState(false);
  const [arrivalError, setArrivalError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const id = entry?.id;
  const salonId = entry?.salonId;
  const status = entry?.status;
  const turnApproaching = entry?.turnApproaching;
  const active = Boolean(status && ACTIVE_QUEUE_STATUSES.has(status));
  const guest = Boolean(guestAccessToken);
  const language = user?.preferredLanguage;

  const request = useCallback(<R,>(path: string, init?: { method: string; body?: string }) =>
    apiFetch<R>(path, { ...init, headers: guestAccessToken ? { 'X-Queue-Guest-Token': guestAccessToken } : undefined }), [guestAccessToken]);
  const statusPath = guest ? `${QUEUE_ENTRIES_PATH}/${id}/guest-status` : `${QUEUE_ENTRIES_PATH}/mine/active`;

  const arrivalOpen = Boolean(entry?.arrivalPromptSentAt && !entry.arrivedAt && entry.customerArrivalResponse == null && entry.status === 'WAITING');
  async function replyArrival(arrived: boolean): Promise<void> {
    if (responding || !id) return;
    setResponding(true);
    setArrivalError(null);
    try {
      onEntryChange(await request<QueueEntryDetailDto>(`${QUEUE_ENTRIES_PATH}/${id}/${guest ? 'guest-arrival-response' : 'arrival-response'}`, { method: 'POST', body: JSON.stringify({ arrived }) }));
    } catch (err) {
      setArrivalError(err instanceof ApiError ? err.message : 'Could not send your arrival response.');
    } finally {
      setResponding(false);
    }
  }

  const canCancel = Boolean(entry && entry.bookingId === null && (entry.status === 'WAITING' || entry.status === 'CALLED'));
  /** True when the place in the line was really given up. */
  async function cancel(): Promise<boolean> {
    if (!canCancel || cancelling) return false;
    setCancelling(true);
    setCancelError(null);
    try {
      await request(`${QUEUE_ENTRIES_PATH}/${id}/${guest ? 'guest-cancel' : 'cancel'}`, { method: 'POST' });
      onEntryChange(null);
      return true;
    } catch (error) {
      setCancelError(error instanceof ApiError ? error.message : t.couldNotCancelLiveQueue);
      // The shop may have started the service at the same moment: show that instead of hiding it.
      void request<QueueEntryDetailDto | null>(statusPath).then(onEntryChange).catch(() => undefined);
      return false;
    } finally {
      setCancelling(false);
    }
  }

  useEffect(() => {
    if (!active || !id) { setShopPhone(null); return undefined; }
    let gone = false;
    request<{ shopPhone: string | null }>(`${QUEUE_ENTRIES_PATH}/${id}/${guest ? 'guest-shop-contact' : 'shop-contact'}`)
      .then((result) => { if (!gone) setShopPhone(result.shopPhone); })
      .catch(() => { if (!gone) setShopPhone(null); });
    return () => { gone = true; };
  }, [id, active, status, guest, request]);

  useEffect(() => {
    if (!live || !active || !id || !salonId) return undefined;
    const socket = getRealtimeSocket();
    joinSalonRoom(salonId);
    let gone = false;
    function refetch() {
      // A failed read is not news: the next event tries again.
      request<QueueEntryDetailDto | null>(statusPath).then((next) => { if (!gone) onEntryChange(next); }).catch(() => undefined);
    }
    const onSalon = (payload: { salonId: string }) => { if (payload.salonId === salonId) refetch(); };
    // Sent only when the turn comes near or the wait changes a lot (queue.service.ts recomputeEtas): always news.
    const onAlert = (payload: { salonId: string; queueEntryId: string }) => {
      if (payload.salonId !== salonId || payload.queueEntryId !== id) return;
      setTurnAlert(true);
      Vibration.vibrate([0, 200, 100, 200]);
      const say = voiceAnnouncementsFor(language);
      Speech.speak(turnApproaching ? say.turnApproaching() : say.waitTimeChanged(), { language: SPEECH_LOCALE[language ?? Language.EN] });
      refetch();
    };
    socket.on('queue.updated', onSalon);
    socket.on('queue.entry.called', onSalon);
    socket.on('queue.entry.wait_alert', onAlert);
    const unsubscribe = onReconnect(refetch);
    const poll = guest ? setInterval(refetch, 15_000) : null;
    return () => {
      gone = true;
      socket.off('queue.updated', onSalon);
      socket.off('queue.entry.called', onSalon);
      socket.off('queue.entry.wait_alert', onAlert);
      unsubscribe();
      if (poll) clearInterval(poll);
    };
  }, [live, active, id, salonId, turnApproaching, statusPath, guest, request, onEntryChange, language]);

  return { turnAlert, dismissTurnAlert: () => setTurnAlert(false), shopPhone, arrivalOpen, replyArrival, responding, arrivalError, canCancel, cancel, cancelling, cancelError };
}
