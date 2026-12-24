"use client";

import { useEffect, useState } from "react";
import {
  bestVisitOffer,
  visitOffersAt,
  MAX_WALK_IN_SERVICES,
  QUEUE_ENTRIES_PATH,
  SALON_QUEUE_PATHS,
  type QueueEntryDetailDto,
  type SalonProfileDto,
  type ServiceDto,
  type StaffOptionDto,
  type VisitOfferDto,
} from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { newIdempotencyKey } from "../../lib/idempotency";
import { useAuth } from "../../lib/auth-context";
import { Button } from "../ui/Button";
import { ServiceStep } from "../booking/ServiceStep";
import { BookingSteps } from "../services/BookingSteps";
import { SelectionSummary } from "../services/SelectionSummary";
import { usePopularServices } from "../../lib/use-popular-services";
import { offeredServiceIds, useBookingStage, type BookingStage } from "../../lib/use-booking-stage";
import { QueueStatusPanel } from "./QueueStatusPanel";
import { QueueFeedbackCard } from "./QueueFeedbackCard";
import { AgreeLine } from "../legal/AgreeLine";
import { QueueContactFields, resolveContactInput } from "./QueueContactFields";
import { QueueStaffPicker } from "./QueueStaffPicker";
import styles from "./queue.module.css";
import flow from "../services/selection-summary.module.css";

const STEPS = ["Select Services", "Your Details", "Join Live Queue"] as const;

// Issue #13 Mission E: service selection is visible and usable with no login wall at all — only
// the actual "Join the queue" action requires a signed-in customer, matching the desired journey
// (find shop -> select -> confirm -> THEN sign in). Google Identity Services renders as an
// in-page button/overlay, never a full-page redirect, so `selectedServiceIds` below is never lost
// across sign-in — the exact same pattern PublicQueueJoinFlow (the QR entry point) already proved
// out for this queue engine.
export function WalkInJoinFlow({ salonId, services, currency = null, countryCode, visitOffers, serviceOffers, salonTimezone, closedMessage = null, salonType = null, initialServiceIds }: {
  salonId: string;
  services: ServiceDto[];
  currency?: string | null;
  countryCode?: string | null;
  visitOffers?: VisitOfferDto[];
  serviceOffers?: SalonProfileDto["serviceOffers"];
  salonTimezone?: string | null;
  /** The queue takes no new customers now. Someone already in it still sees their own ticket. */
  closedMessage?: string | null;
  // Only when the owner confirmed it: labels services that do not say who they are for.
  salonType?: "GENTS" | "LADIES" | "UNISEX" | null;
  // Services already chosen in the customer's Services tab.
  initialServiceIds?: string[];
}) {
  const { status: authStatus, user } = useAuth();
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>(
    () => offeredServiceIds(services, initialServiceIds).slice(0, MAX_WALK_IN_SERVICES),
  );
  const [initialStage] = useState<BookingStage>(selectedServiceIds.length > 0 ? "details" : "services");
  const { stage, goTo, topRef } = useBookingStage(initialStage);
  const popularIds = usePopularServices(salonId);
  const [staffChoices, setStaffChoices] = useState<StaffOptionDto[]>([]);
  const [preferredStaffId, setPreferredStaffId] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState(user?.phone ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [guestAccessToken, setGuestAccessToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entry, setEntry] = useState<QueueEntryDetailDto | null>(null);

  const best = bestVisitOffer(
    visitOffersAt(visitOffers, new Date(), salonTimezone),
    services.filter((service) => selectedServiceIds.includes(service.id)),
  );
  const shopOffer = best ? { title: best.offer.title, saving: best.saving } : null;

  // A customer can only hold one active token anywhere (assertNotAlreadyInQueue) — only checkable
  // once actually signed in, so this waits for authStatus rather than firing unconditionally on
  // mount (which would 401 for the now-common case of an unauthenticated first visit).
  useEffect(() => {
    if (authStatus !== "authenticated") return;
    let cancelled = false;
    apiFetch<QueueEntryDetailDto | null>(`${QUEUE_ENTRIES_PATH}/mine/active`)
      .then((active) => {
        if (!cancelled) setEntry(active);
      })
      .catch(() => {
        /* no active entry, or a transient error — the join button remains available */
      });
    return () => {
      cancelled = true;
    };
  }, [authStatus]);

  // After a visit completes, `mine/active` is empty: ask for feedback on the latest finished visit.
  const [pendingFeedbackId, setPendingFeedbackId] = useState<string | null>(null);
  useEffect(() => {
    if (authStatus !== "authenticated" || entry) return;
    let cancelled = false;
    apiFetch<{ id: string } | null>(`${QUEUE_ENTRIES_PATH}/mine/feedback-pending`)
      .then((row) => { if (!cancelled) setPendingFeedbackId(row?.id ?? null); })
      .catch(() => { if (!cancelled) setPendingFeedbackId(null); });
    return () => { cancelled = true; };
  }, [authStatus, entry]);

  // Restore only this browser session's unguessable ticket, never an account identity.
  useEffect(() => {
    if (authStatus === "loading" || authStatus === "authenticated") return;
    const key = `fastque:guest-queue:${salonId}`;
    const saved = sessionStorage.getItem(key);
    if (!saved) return;
    try {
      const data = JSON.parse(saved) as { id: string; token: string };
      if (!data.id || !data.token) return;
      apiFetch<QueueEntryDetailDto>(`${QUEUE_ENTRIES_PATH}/${data.id}/guest-status`, {
        headers: { "X-Queue-Guest-Token": data.token },
      }).then((row) => {
        if (row.salonId === salonId && ["WAITING", "CALLED", "IN_SERVICE", "COMPLETED"].includes(row.status)) {
          setGuestAccessToken(data.token);
          setEntry(row);
        } else {
          sessionStorage.removeItem(key);
        }
      }).catch(() => sessionStorage.removeItem(key));
    } catch { sessionStorage.removeItem(key); }
  }, [salonId, authStatus]);

  // Prefill from the account once it loads, without clobbering anything the customer typed.
  useEffect(() => {
    if (user?.phone) setContactPhone((current) => current || (user.phone as string));
  }, [user?.phone]);

  // Barbers able to do every chosen service (public endpoint); failure just hides the picker.
  useEffect(() => {
    if (selectedServiceIds.length === 0) { setStaffChoices([]); setPreferredStaffId(""); return undefined; }
    let cancelled = false;
    apiFetch<StaffOptionDto[]>(`salons/${salonId}/staff?serviceIds=${selectedServiceIds.join(",")}`)
      .then((list) => {
        if (cancelled) return;
        setStaffChoices(list);
        setPreferredStaffId((current) => (list.some((member) => member.id === current) ? current : ""));
      })
      .catch(() => { if (!cancelled) { setStaffChoices([]); setPreferredStaffId(""); } });
    return () => { cancelled = true; };
  }, [salonId, selectedServiceIds]);

  async function handleJoin() {
    const resolved = resolveContactInput(contactName, contactPhone);
    if (!resolved.ok) {
      setError(resolved.error);
      return;
    }
    if (!selectedServiceIds.length) {
      setError("Please select at least one service before joining.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const guestMode = authStatus !== "authenticated";
      const created = await apiFetch<QueueEntryDetailDto & { guestAccessToken?: string }>(
        guestMode ? `salons/${salonId}/queue/guest-join` : `salons/${salonId}/queue/${SALON_QUEUE_PATHS.join}`, {
        method: "POST",
        headers: { "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({
          serviceIds: selectedServiceIds,
          ...(preferredStaffId ? { preferredStaffId } : {}),
          ...resolved.contact,
        }),
      });
      if (created.guestAccessToken) {
        setGuestAccessToken(created.guestAccessToken);
        sessionStorage.setItem(`fastque:guest-queue:${salonId}`,
          JSON.stringify({ id: created.id, token: created.guestAccessToken }));
      }
      setEntry(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the queue. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (authStatus === "loading") return <p className={styles.stepLoading}>Loading…</p>;

  if (entry && entry.salonId !== salonId) {
    return (
      <div className={styles.narrow}>
        <p className={styles.stepLoading}>
          You already have an active Live Queue token at another salon. You can cancel it here
          before joining this salon.
        </p>
        <QueueStatusPanel entry={entry} guestAccessToken={guestAccessToken} onEntryChange={setEntry} />
      </div>
    );
  }

  if (entry) {
    return (
      <div className={styles.narrow}>
        <QueueStatusPanel entry={entry} guestAccessToken={guestAccessToken} onEntryChange={setEntry} />
      </div>
    );
  }

  if (closedMessage) {
    return (
      <div className={`${styles.joinCard} ${styles.narrow}`}>
        {pendingFeedbackId && <QueueFeedbackCard entryId={pendingFeedbackId} />}
        <p role="status">{closedMessage}</p>
      </div>
    );
  }

  return (
    <div className={flow.flow} ref={topRef} tabIndex={-1}>
      {pendingFeedbackId && <QueueFeedbackCard entryId={pendingFeedbackId} />}
      <BookingSteps labels={STEPS} current={stage === "services" ? 0 : resolveContactInput(contactName, contactPhone).ok ? 2 : 1} />
      <div hidden={stage !== "services"}>
        <ServiceStep
          services={services}
          selectedServiceIds={selectedServiceIds}
          onToggle={(id) => setSelectedServiceIds((current) =>
            current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
          )}
          currency={currency}
          countryCode={countryCode}
          salonType={salonType}
          popularIds={popularIds}
          shopOffer={shopOffer}
          serviceOffers={serviceOffers}
          maxServices={MAX_WALK_IN_SERVICES}
          disabled={submitting}
          subtitle="Choose one or more services, then join the live queue."
          continueLabel="Continue"
          onContinue={() => goTo("details")}
        />
      </div>

      <div className={flow.details} hidden={stage !== "details"}>
      <SelectionSummary services={services.filter((s) => selectedServiceIds.includes(s.id))} currency={currency} countryCode={countryCode} shopOffer={shopOffer} disabled={submitting} onEdit={() => goTo("services")} />
      <div className={styles.joinCard}>
      <QueueStaffPicker idPrefix="walkin" staff={staffChoices} value={preferredStaffId}
        onChange={setPreferredStaffId} disabled={submitting} />

      {(
        <QueueContactFields
          idPrefix="walkin"
          name={contactName}
          phone={contactPhone}
          onNameChange={setContactName}
          onPhoneChange={setContactPhone}
        />
      )}

      {error && <p className={styles.errorText}>{error}</p>}

      <div className={styles.joinActions}>
        <Button type="button" variant="primary" onClick={() => void handleJoin()} disabled={submitting || selectedServiceIds.length === 0}>
          {submitting ? "Joining…" : "Join Live Queue"}
        </Button>
        <p className={styles.reassure}>No Gmail login needed. The contact number is not verified.</p>
      </div>
      <p className={styles.reassure}>We&apos;ll keep your place — no need to stay by the counter.</p>
      <AgreeLine document="CUSTOMER_TERMS" />
      </div>
      </div>
    </div>
  );
}
