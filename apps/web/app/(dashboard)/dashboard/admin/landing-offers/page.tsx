"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ApiError } from "../../../../../lib/api";
import { Button } from "../../../../../components/ui/Button";

type OfferInput = { title: string; description: string; published: boolean };
type Offer = OfferInput & { id: string };
const path = "landing/offers";
const blank: OfferInput = { title: "", description: "", published: false };

export default function LandingOffersPage() {
  const [offers, setOffers] = useState<Offer[]>();
  const [draft, setDraft] = useState<OfferInput>(blank);
  const [editing, setEditing] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch<Offer[]>(path + "/manage").then((rows) => {
      if (active) setOffers(rows);
    }).catch(() => {
      if (active) setError("Could not load homepage offers.");
    });
    return () => { active = false; };
  }, []);

  function reset() {
    setEditing(undefined);
    setDraft(blank);
  }

  async function save() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await apiFetch<Offer>(editing ? path + "/" + editing : path, {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify({ ...draft, title: draft.title.trim() }),
      });
      setOffers((rows) => editing ? rows?.map((row) => row.id === editing ? saved : row) : [saved, ...(rows ?? [])]);
      reset();
      setNotice(saved.published ? "Offer published to the homepage." : "Draft saved.");
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Could not save the offer.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ display: "grid", gap: 18, maxWidth: "var(--fq-page-max-width, 760px)" }}>
      <header>
        <h1>Homepage Offers</h1>
        <p>Manage the promotions shown under the homepage search. These cards display offer information. Checkout discounts are managed separately.</p>
        <Link href="/">View homepage →</Link>
      </header>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {offers && (
        <form onSubmit={(event) => { event.preventDefault(); void save(); }} style={{ display: "grid", gap: 12 }}>
          <h2>{editing ? "Edit offer" : "Add offer"}</h2>
          <label>Offer title <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} required maxLength={100} disabled={busy} /></label>
          <label>Details <textarea value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} maxLength={240} disabled={busy} /></label>
          <label><input type="checkbox" checked={draft.published} onChange={(event) => setDraft({ ...draft, published: event.target.checked })} disabled={busy} /> Show on homepage</label>
          <div style={{ display: "flex", gap: 10 }}>
            <Button type="submit" disabled={busy || !draft.title.trim()}>Save offer</Button>
            {editing && <Button type="button" variant="outline" onClick={reset} disabled={busy}>Cancel</Button>}
          </div>
        </form>
      )}
      {offers?.length === 0 && <p>No homepage offers yet.</p>}
      <ul style={{ display: "grid", gap: 14 }}>
        {offers?.map((offer) => (
          <li key={offer.id}>
            <strong>{offer.title}</strong> · {offer.published ? "Published" : "Draft"}
            {offer.description && <p>{offer.description}</p>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => {
              setEditing(offer.id);
              setDraft({ title: offer.title, description: offer.description, published: offer.published });
              setNotice("");
            }}>Edit offer</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
