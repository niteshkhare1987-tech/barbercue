"use client";

import { useEffect, useRef, useState } from "react";
import type { HairstylePreviewDto, StyleAdvisorAllowanceDto } from "@barbercue/shared";
import { catalogImagePath, type CatalogStyle } from "../../lib/style-catalog";
import { getAllowance, keepLookForSalon, lookError, makeLooks } from "../../lib/style-advisor-api";
import { Button, LinkButton } from "../ui/Button";
import { PhotoPicker } from "./PhotoPicker";
import { StyleCatalog } from "./StyleCatalog";
import { QueuedLook } from "./QueuedLook";
import styles from "./style-advisor.module.css";

/**
 * AI Style Gallery try-on (9 Dec): the customer picks a gallery look, adds their photo once, and
 * Gemini (through FastQue) draws exactly that look on them. One free picture per try. The same
 * photo stays in the browser so they can try look after look.
 */
export function GalleryTryOn() {
  const [allowance, setAllowance] = useState<StyleAdvisorAllowanceDto | null>(null);
  const [style, setStyle] = useState<CatalogStyle | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HairstylePreviewDto | null>(null);
  const [kept, setKept] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [keeping, setKeeping] = useState(false);
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    getAllowance().then(setAllowance).catch(() => setAllowance(null));
  }, []);

  function pick(s: CatalogStyle) {
    setStyle(s);
    setResult(null);
    setJobId(null);
    setKept(false);
    setError(null);
    requestAnimationFrame(() => panel.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  async function tryOn() {
    if (!style || !file) return;
    setBusy(true);
    setError(null);
    setKept(false);
    try {
      const out = await makeLooks(file, style.id);
      setJobId(out.jobId ?? null);
      setResult(out.results[0] ?? null);
      if (allowance && typeof out.freeLeftToday === "number") setAllowance({ ...allowance, freeLeftToday: out.freeLeftToday });
    } catch (err) {
      setError(lookError(err));
    } finally {
      setBusy(false);
    }
  }

  async function keep() {
    if (!result) return;
    setKeeping(true);
    setError(null);
    try {
      await keepLookForSalon(result.previewUrl, result.styleName);
      setKept(true);
    } catch (err) {
      setError(lookError(err));
    } finally {
      setKeeping(false);
    }
  }

  const canMake = !!allowance?.available && allowance.freeLeftToday > 0;

  return (
    <>
      {style && (
        <section ref={panel} className={styles.tryOnPanel} aria-labelledby="try-on-title">
          <h2 id="try-on-title" className={styles.tryOnTitle}>Try “{style.name}” on you</h2>
          <div className={styles.tryOnRow}>
            <figure className={styles.tryOnFigure}>
              {/* eslint-disable-next-line @next/next/no-img-element -- small static gallery JPG */}
              <img src={catalogImagePath(style.id)} alt={`${style.name} example`} className={styles.tryOnImg} />
              <figcaption className={styles.hint}>The look</figcaption>
            </figure>
            <figure className={styles.tryOnFigure}>
              {result ? (
                // eslint-disable-next-line @next/next/no-img-element -- data: URL from the AI
                <img src={result.previewUrl} alt={`You with a ${result.styleName}`} className={styles.tryOnImg} />
              ) : (
                <PhotoPicker id="gallery-try-on-file" file={file} onFile={(f) => { setFile(f); setResult(null); }} onError={setError} />
              )}
              <figcaption className={styles.hint}>{result ? "You, with this look (AI)" : "Your photo"}</figcaption>
            </figure>
          </div>
          {error && <p className={styles.errorBanner}>{error}</p>}
          {jobId ? (
            <QueuedLook jobId={jobId} />
          ) : result ? (
            <div className={styles.startOverWrap}>
              {kept ? (
                <p className={styles.keptNote} role="status">✓ Your salon will see this at your next visit</p>
              ) : (
                <Button type="button" variant="secondary" disabled={keeping} onClick={() => void keep()}>{keeping ? "Saving…" : "Show to my salon"}</Button>
              )}
              <LinkButton href={`/search?style=${encodeURIComponent(style.name)}`} variant="outline">Book this look</LinkButton>
              <Button type="button" variant="outline" onClick={() => setResult(null)}>Use another photo</Button>
            </div>
          ) : allowance === null ? (
            <p className={styles.hint}>Checking your free looks…</p>
          ) : !allowance.available ? (
            <p className={styles.hint}>AI looks are paused right now. You can still send the gallery picture to your salon below.</p>
          ) : canMake ? (
            <div className={styles.startOverWrap}>
              <Button type="button" variant="secondary" disabled={!file || busy} onClick={() => void tryOn()}>
                {busy ? (allowance.queued ? "Sending your photo…" : "Putting the look on you… (about 15 seconds)") : "Put this look on me"}
              </Button>
              <p className={styles.creditsNote}>Free today: <strong>{allowance.freeLeftToday}</strong> of {allowance.freePerDay}</p>
            </div>
          ) : (
            <p className={styles.hint}>Today&apos;s free looks are used up. Come back tomorrow for more.</p>
          )}
          {allowance && <p className={styles.privacyNote}>{allowance.queued ? "Your photo is sent to FastQue's own computer only to make this look, and is not kept. The finished picture is saved in My Looks." : "Your photo is sent to Google Gemini only to make this look. FastQue does not store it unless you save the look."}</p>}
        </section>
      )}
      <StyleCatalog onTry={pick} />
    </>
  );
}
