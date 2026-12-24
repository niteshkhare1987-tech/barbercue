"use client";

import { useEffect, useMemo, useState } from "react";
import { bestVisitOffer, MAX_WALK_IN_SERVICES, PUBLIC_QUEUE_PATHS, formatMoney, QUEUE_ENTRIES_PATH, type PublicQueueInfoDto, type QueueEntryDetailDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { newIdempotencyKey } from "../../lib/idempotency";
import { Button } from "../ui/Button";
import { BrandLockup } from "../ui/BrandLockup";
import { QueueStatusPanel } from "./QueueStatusPanel";
import { AgreeLine } from "../legal/AgreeLine";
import { QueueContactFields, resolveContactInput } from "./QueueContactFields";
import { QueueStaffPicker } from "./QueueStaffPicker";
import styles from "./queue.module.css";

/** What the visit will cost: one shop offer for the whole visit, exactly as the shop will bill it. */
function VisitTotal({ services, offers, currency }: {
  services: Array<{ id: string; price: number }>;
  offers: PublicQueueInfoDto["visitOffers"];
  currency: string | null;
}) {
  const total = services.reduce((sum, service) => sum + service.price, 0);
  const best = bestVisitOffer(offers, services);
  if (!best) return <p className={styles.serviceTotal}>Total: {formatMoney(total, currency)}</p>;
  return (
    <p className={styles.serviceTotal}>
      Total: <s>{formatMoney(total, currency)}</s> {formatMoney(total - best.saving, currency)} with the shop offer “{best.offer.title}”
      {" "}({best.offer.perCustomerLimit === 1 ? "once per customer" : `up to ${best.offer.perCustomerLimit} times per customer`}). It is taken off your bill at the shop.
    </p>
  );
}

/**
 * QR entry intentionally does not require Google/Apple/phone-OTP sign-in.
 * Guest tickets use a per-ticket 256-bit capability and never impersonate an account.
 * Names and phone numbers are unverified and are solely for contacting the shop.
 */
export function PublicQueueJoinFlow({ token }: { token: string }) {
  const { status: authStatus, user } = useAuth();
  const [info, setInfo] = useState<PublicQueueInfoDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [preferredStaffId, setPreferredStaffId] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState(user?.phone ?? "");
  const [entry, setEntry] = useState<QueueEntryDetailDto | null>(null);
  const [guestAccessToken, setGuestAccessToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch<PublicQueueInfoDto>(`${PUBLIC_QUEUE_PATHS.publicQueue}/${token}`)
      .then((data) => { if (!cancelled) setInfo(data); })
      .catch(() => { if (!cancelled) setError("This queue link is not available."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token]);

  // Only barbers who can do every chosen service are offered; a stale choice is dropped.
  const staffChoices = useMemo(
    () => (info?.staff ?? []).filter((member) => selectedServiceIds.every((id) => member.serviceIds.includes(id))),
    [info, selectedServiceIds],
  );
  useEffect(() => {
    if (preferredStaffId && !staffChoices.some((member) => member.id === preferredStaffId)) setPreferredStaffId("");
  }, [staffChoices, preferredStaffId]);

  function toggleService(id: string) {
    setSelectedServiceIds((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : current.length >= MAX_WALK_IN_SERVICES ? current : [...current, id]);
  }

  useEffect(() => {
    if (user?.phone) setContactPhone((current) => current || (user.phone as string));
  }, [user?.phone]);

  useEffect(() => {
    if (authStatus === "loading") return;
    const key = `fastque:guest-qr:${token}`;
    const saved = sessionStorage.getItem(key);
    if (!saved) return;
    try {
      const data = JSON.parse(saved) as { id: string; token: string };
      if (!data.id || !data.token) return;
      apiFetch<QueueEntryDetailDto>(`${QUEUE_ENTRIES_PATH}/${data.id}/guest-status`, {
        headers: { "X-Queue-Guest-Token": data.token },
      }).then((row) => {
        if (row.status === "WAITING" || row.status === "CALLED" || row.status === "IN_SERVICE" || row.status === "COMPLETED") {
          setEntry(row); setGuestAccessToken(data.token);
        }
      }).catch(() => sessionStorage.removeItem(key));
    } catch { sessionStorage.removeItem(key); }
  }, [token, authStatus]);

  async function handleJoin() {
    if (submitting) return;
    const contact = resolveContactInput(contactName, contactPhone);
    if (!contact.ok) { setError(contact.error); return; }
    if (selectedServiceIds.length === 0) { setError("Please choose at least one service."); return; }
    setSubmitting(true);
    setError(null);
    try {
      const guest = authStatus !== "authenticated";
      const url = `${PUBLIC_QUEUE_PATHS.publicQueue}/${token}/${guest ? 'guest-join' : PUBLIC_QUEUE_PATHS.join}`;
      const row = await apiFetch<QueueEntryDetailDto & { guestAccessToken?: string }>(url, {
        method: "POST",
        headers: { "Idempotency-Key": newIdempotencyKey() },
        body: JSON.stringify({
          serviceIds: selectedServiceIds,
          ...(preferredStaffId ? { preferredStaffId } : {}),
          ...contact.contact,
        }),
      });
      if (row.guestAccessToken) {
        setGuestAccessToken(row.guestAccessToken);
        sessionStorage.setItem(`fastque:guest-qr:${token}`, JSON.stringify({
          id: row.id, token: row.guestAccessToken,
        }));
      }
      setEntry(row);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the queue. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.publicWrap}>
      <div className={styles.publicCard}>
        <BrandLockup compact canonicalArtwork className={styles.publicWordmark} />
        <h1 className={styles.publicTitle}>{info?.salonName ?? "Live Queue"}</h1>
        {loading ? (
          <p role="status">Loading shop queue…</p>
        ) : entry ? (
          <QueueStatusPanel entry={entry} guestAccessToken={guestAccessToken} onEntryChange={setEntry} />
        ) : info?.comingSoon ? (
          <p role="status">This shop is coming soon to FastQue. Its Live Queue will open here once the shop is live.</p>
        ) : !info || !info.queueAvailable ? (
          <p role="alert">{error ?? info?.unavailableMessage ?? "The shop's Live Queue is unavailable right now."}</p>
        ) : (
          <>
            <p className={styles.publicIntro}>Name, mobile number and service are all you need. No Google login.</p>
            <fieldset className={styles.serviceFieldset}>
              <legend className={styles.fieldLabel}>Choose service(s) — you can pick more than one</legend>
              {info.services.map((service) => (
                <label key={service.id} className={styles.serviceCheck}>
                  <input type="checkbox" checked={selectedServiceIds.includes(service.id)}
                    onChange={() => toggleService(service.id)} disabled={submitting} />
                  <span>
                    {service.name} ({service.durationMinutes} min)
                    {service.price !== undefined && service.offerPrice !== undefined ? (
                      <> · <s>{formatMoney(service.price, info.currency)}</s> <strong>{formatMoney(service.offerPrice, info.currency)}</strong> (shop offer)</>
                    ) : service.price !== undefined ? ` · ${formatMoney(service.price, info.currency)}` : ""}
                  </span>
                </label>
              ))}
              {selectedServiceIds.length > 0 && info.services.every((service) => service.price !== undefined) && (
                <VisitTotal
                  services={info.services.filter((service) => selectedServiceIds.includes(service.id)).map((service) => ({ id: service.id, price: service.price ?? 0 }))}
                  offers={info.visitOffers}
                  currency={info.currency ?? null}
                />
              )}
            </fieldset>
            <QueueStaffPicker idPrefix="qr-livequeue" staff={staffChoices} value={preferredStaffId}
              onChange={setPreferredStaffId} disabled={submitting} />
            <QueueContactFields idPrefix="qr-livequeue" name={contactName} phone={contactPhone}
              onNameChange={setContactName} onPhoneChange={setContactPhone} />
            {error && <p className={styles.errorText} role="alert">{error}</p>}
            <Button type="button" variant="primary" fullWidth disabled={submitting || authStatus === "loading"}
              onClick={() => void handleJoin()}>
              {submitting ? "Joining…" : "Join Live Queue"}
            </Button>
            <p className={styles.reassure}>The shop will use the number you provide to contact you.
              It is not verified as account ownership.</p>
            <AgreeLine document="CUSTOMER_TERMS" />
          </>
        )}
      </div>
    </div>
  );
}
