import { Alert, Image, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { type QueueEntryDetailDto, type UiStrings, readsHindi } from '@barbercue/shared';
import { useLanguage } from '../lib/language-context';
import { useQueueTicket } from '../lib/use-queue-ticket';
import { fastQue, font, fontSize, premiumShadow, radius, space } from '../lib/theme';
import { useThemedStyles, type ThemeTokens, useThemeTokens } from '../lib/theme-mode';
import { QueueFeedbackCard } from './queue/QueueFeedbackCard';
import { ChatWithSalonButton } from './connect/ChatWithSalonButton';
import { queueShareWhatsAppText, whatsappLink, whatsappNumber } from '../lib/whatsapp';
import { hiText } from '../lib/hi-text';

function statusLabel(t: UiStrings, entry: QueueEntryDetailDto): string {
  if (entry.status === 'CALLED') return t.calledMessage;
  if (entry.status === 'IN_SERVICE') return t.inService;
  if (entry.status === 'WAITING' && entry.position) return `${t.positionPrefix}${entry.position}${t.positionSuffix}`;
  return entry.status;
}

/**
 * Live queue-token status for the current customer — used after both a walk-in join and an
 * appointment check-in. Fully controlled by the parent (`entry` is the current source of truth);
 * everything it does (live updates, the arrival answer, cancelling) lives in lib/use-queue-ticket.ts,
 * shared with the app's own live turn screen (time/LiveTurn.tsx).
 */
export function QueueStatusPanel({
  entry,
  onEntryChange,
  guestAccessToken,
}: {
  entry: QueueEntryDetailDto;
  onEntryChange: (entry: QueueEntryDetailDto | null) => void;
  guestAccessToken?: string | null;
}) {
  const styles = useThemedStyles(makeStyles);
  const { fastQue, resolved } = useThemeTokens();
  const { t, language } = useLanguage();
  const guestMode = Boolean(guestAccessToken);
  const { turnAlert, dismissTurnAlert, shopPhone, arrivalOpen, replyArrival, responding, arrivalError, canCancel, cancel, cancelling, cancelError } =
    useQueueTicket({ entry, onEntryChange, guestAccessToken });

  function confirmCancel(): void {
    if (!canCancel || cancelling) return;
    Alert.alert(
      t.cancelLiveQueueConfirmTitle,
      t.cancelLiveQueueConfirmMessage,
      [
        { text: t.keepMyPlaceAction, style: 'cancel' },
        { text: t.confirmCancelLiveQueueAction, style: 'destructive', onPress: () => void cancel() },
      ],
    );
  }

  return (
    <View style={styles.card}>
      <Modal visible={arrivalOpen} transparent animationType="fade" onRequestClose={() => undefined}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,.92)', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <View style={{ backgroundColor: resolved === 'designed' ? '#fff' : fastQue.card, borderRadius: 18, padding: 26, width: '100%' }}>
            <Text style={{ fontSize: 23, fontWeight: 'bold', color: resolved === 'designed' ? '#111' : fastQue.text }}>Have you arrived at the shop?</Text>
            <Text style={{ marginTop: 12, marginBottom: 18, color: resolved === 'designed' ? '#222' : fastQue.textSecondary }}>Your estimated service time is around 10 minutes away.</Text>
            <Pressable accessibilityRole="button" disabled={responding}
              onPress={() => void replyArrival(true)} style={styles.cancelQueueButton}>
              <Text style={styles.cancelQueueText}>Yes, I am here</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={responding}
              onPress={() => void replyArrival(false)} style={styles.cancelQueueButton}>
              <Text style={styles.cancelQueueText}>Not yet</Text>
            </Pressable>
            {arrivalError && <Text accessibilityRole="alert" style={styles.cancelError}>{arrivalError}</Text>}
          </View>
        </View>
      </Modal>
      {turnAlert && (
        <Pressable style={styles.turnAlertBanner} onPress={dismissTurnAlert}>
          <Text style={styles.turnAlertText}>
            {entry.turnApproaching ? t.turnAlmostHereToast : t.waitChangedToast}
          </Text>
        </Pressable>
      )}
      <View style={styles.headerRow}>
        <Text style={styles.token}>{t.tokenNumberLabel}{entry.tokenNumber}</Text>
        <Text style={[styles.status, entry.status === 'CALLED' && styles.statusCalled]}>{statusLabel(t, entry)}</Text>
      </View>
      {entry.status === 'WAITING' && entry.estimatedWaitRangeMinutes && (
        <Text style={styles.detail}>
          {t.estimatedWaitLabel}{entry.estimatedWaitRangeMinutes.min}–{entry.estimatedWaitRangeMinutes.max} {t.minutesAbbrev}
        </Text>
      )}
      {entry.status === 'WAITING' && entry.turnApproaching && (
        <Text style={styles.detail}>{t.headOverNowMessage}</Text>
      )}
      {(entry.addOns ?? []).length > 0 && (
        <Text style={styles.detail}>
          {readsHindi(language) ? hiText('दुकान पर जोड़ी गई सेवाएँ: ') : 'Added at the shop: '}
          {(entry.addOns ?? []).map((a) => `${a.name} (+${a.durationMinutes} ${t.minutesAbbrev})`).join(', ')}
        </Text>
      )}
      {entry.status === 'IN_SERVICE' && (
        <Text style={styles.detail}>
          {entry.assignedStaffName ? `${t.withBarberPrefix}${entry.assignedStaffName}` : t.inService}
          {entry.assignedChairLabel ? ` — ${entry.assignedChairLabel}` : ''}
        </Text>
      )}
      {shopPhone && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call shop about your Live Queue"
          onPress={() => void Linking.openURL(`tel:${shopPhone}`).catch(() =>
            Alert.alert('Unable to place call', 'Use your phone dialer to contact the shop.'),
          )}
          style={styles.cancelQueueButton}
        >
          <Text style={styles.cancelQueueText}>Call shop: {shopPhone}</Text>
        </Pressable>
      )}
      {shopPhone && whatsappNumber(shopPhone) && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="WhatsApp the shop about your Live Queue"
          onPress={() => void Linking.openURL(whatsappLink(`Hello, my FastQue Live Queue token is #${entry.tokenNumber}. `, shopPhone)).catch(() =>
            Alert.alert('WhatsApp', 'WhatsApp could not be opened on this phone.'),
          )}
          style={[styles.cancelQueueButton, styles.waButton]}
        >
          <Text style={[styles.cancelQueueText, styles.waText]}>WhatsApp shop</Text>
        </Pressable>
      )}
      {!guestMode && <View style={styles.chatRow}><ChatWithSalonButton target={{ queueEntryId: entry.id }} /></View>}
      {entry.status === 'WAITING' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share my queue status on WhatsApp"
          onPress={() =>
            void Linking.openURL(
              whatsappLink(
                queueShareWhatsAppText({
                  tokenNumber: entry.tokenNumber,
                  position: entry.position,
                  waitMin: entry.estimatedWaitRangeMinutes?.min ?? null,
                  waitMax: entry.estimatedWaitRangeMinutes?.max ?? null,
                }),
              ),
            ).catch(() => Alert.alert('WhatsApp', 'WhatsApp could not be opened on this phone.'))
          }
          style={[styles.cancelQueueButton, styles.waButton]}
        >
          <Text style={[styles.cancelQueueText, styles.waText]}>Share my queue status on WhatsApp</Text>
        </Pressable>
      )}
      {canCancel && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.cancelLiveQueueA11yLabel}
          disabled={cancelling}
          onPress={confirmCancel}
          style={[styles.cancelQueueButton, styles.cancelRed, cancelling && styles.cancelDisabled]}
        >
          <View style={styles.cancelRow}>
            <Image source={require('../assets/actions/cancel.png')} style={styles.cancelIcon} accessibilityIgnoresInvertColors />
            <Text style={[styles.cancelQueueText, styles.cancelRedText]}>{cancelling ? t.cancellingLiveQueueLabel : t.cancelLiveQueueAction}</Text>
          </View>
        </Pressable>
      )}
      {cancelError && <Text accessibilityRole="alert" style={styles.cancelError}>{cancelError}</Text>}
      {entry.status === 'COMPLETED' && <QueueFeedbackCard entryId={entry.id} guestAccessToken={guestAccessToken} />}
    </View>
  );
}

const makeStyles = ({ fastQue }: ThemeTokens) => StyleSheet.create({
  card: {
    backgroundColor: fastQue.cardStrong,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: fastQue.borderStrong,
    padding: space[5],
    ...premiumShadow,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  token: { fontFamily: font.displaySemiBold, color: fastQue.text, fontSize: fontSize.xl },
  status: { fontFamily: font.bodySemiBold, color: fastQue.textSecondary, fontSize: fontSize.sm },
  statusCalled: { color: fastQue.pink },
  detail: { fontFamily: font.bodyRegular, color: fastQue.textSecondary, fontSize: fontSize.xs, marginTop: space[2] },
  turnAlertBanner: {
    backgroundColor: 'rgba(114,213,154,0.13)',
    borderWidth: 1,
    borderColor: 'rgba(46, 125, 50, 0.3)',
    borderRadius: radius.sm,
    padding: space[3],
    marginBottom: space[3],
  },
  turnAlertText: { fontFamily: font.bodyBold, fontSize: fontSize.xs, color: fastQue.success },
  chatRow: { gap: space[2], marginTop: space[4] },
  cancelQueueButton: {
    borderWidth: 1,
    borderColor: fastQue.pink,
    borderRadius: radius.sm,
    minHeight: 44,
    padding: space[3],
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space[4],
  },
  cancelQueueText: {
    color: fastQue.pink,
    fontFamily: font.bodyBold,
    fontSize: fontSize.sm,
  },
  cancelDisabled: { opacity: 0.5 },
  cancelRed: { borderColor: '#f5c2c0', backgroundColor: '#fdecea', borderRadius: 999 },
  cancelRedText: { color: '#b3261e' },
  cancelRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cancelIcon: { width: 18, height: 18 },
  waButton: { borderColor: '#1a9e55' },
  waText: { color: '#1a9e55' },
  cancelError: { color: fastQue.pink, fontFamily: font.bodyMedium, fontSize: fontSize.xs, marginTop: space[2] },
});
