"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FIELD_PATHS as P, type FieldMeDto, type FieldVisitResultDto } from "@barbercue/shared";
import { ApiError, apiFetch } from "../../lib/api";
import { fieldTrackingEnabled } from "../../lib/dashboard-flags";
import s from "./crm.module.css";
import v from "./capture-visit.module.css";

const FRESH_FIX_MS = 15_000;
const WAIT_FOR_FIX_MS = 20_000;
const MAX_SIDE = 1600;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const path = (p: string) => `${P.root}/${p}`;
const messageOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

interface Shot {
  url: string;
  photo: Blob;
  /** Fixed when the photo is taken, so sending again after a failure never makes a second visit. */
  fields: Record<string, string>;
}

/** The one new button on the employee home page; shown only to employees an admin switched on. */
export function CaptureVisitLink() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!fieldTrackingEnabled()) return;
    let live = true;
    apiFetch<FieldMeDto>(path(P.me)).then((me) => live && setShow(me.enrolled), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  return show ? <Link href="/employee/capture-visit" className={`${s.btn} ${s.btnPrimary}`}>Capture Salon Visit</Link> : null;
}

/** Visit capture in the browser: live camera only, there is deliberately no file picker. */
export function CaptureVisit() {
  const [me, setMe] = useState<FieldMeDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    apiFetch<FieldMeDto>(path(P.me)).then(
      (next) => {
        if (!live) return;
        setMe(next);
        setError(null);
      },
      (e) => live && setError(messageOf(e, "This page could not be loaded. Check your internet and try again.")),
    );
    return () => {
      live = false;
    };
  }, [tick]);

  async function agree() {
    setBusy(true);
    setError(null);
    try {
      setMe(await apiFetch<FieldMeDto>(path(P.notice), { method: "POST", body: "{}" }));
    } catch (e) {
      setError(messageOf(e, "This could not be saved. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const problem = error ? <p role="alert" className={`${s.alert} ${s.alertError}`}>{error}</p> : null;
  if (!me)
    return error ? (
      <>
        {problem}
        <button type="button" className={s.btn} onClick={() => setTick((t) => t + 1)}>Try again</button>
      </>
    ) : (
      <p className={s.empty} aria-busy="true">Loading…</p>
    );
  if (!me.enrolled) return <p className={s.empty}>Visit capture is not switched on for you. Ask your manager.</p>;
  if (!me.notice.accepted)
    return (
      <section className={`${s.card} ${v.narrow}`}>
        <h2 className={s.cardTitle}>Location during working hours</h2>
        <p>On this website your location is taken only while the camera on this page is open. If you also use the FastQue app for field work, this applies:</p>
        <ul className={v.points}>{me.notice.points.map((p) => <li key={p}>{p}</li>)}</ul>
        <p>{`Your working hours: ${me.hours.start} to ${me.hours.end}, ${me.hours.days.map((d) => DAYS[d]).join(", ")}. Location history is deleted after ${me.notice.locationRetentionDays} days.`}</p>
        {problem}
        <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy} onClick={() => void agree()}>{busy ? "Saving…" : "I understand and agree"}</button>
      </section>
    );
  return <VisitCamera />;
}

function cameraProblem(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === "NotAllowedError") return "The camera is blocked. Allow the camera for this website in your browser settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device.";
  return "The camera could not be started. Close other apps that use it, then try again.";
}

function VisitCamera() {
  const video = useRef<HTMLVideoElement>(null);
  const fix = useRef<GeolocationPosition | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [result, setResult] = useState<FieldVisitResultDto | null>(null);
  const framing = !shot && !result;

  // Camera and location run only while the employee is framing the shop.
  useEffect(() => {
    if (!framing) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    const el = video.current;
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("no camera"), { name: "NotFoundError" });
        const next = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (stopped) return next.getTracks().forEach((t) => t.stop());
        stream = next;
        if (el) {
          el.srcObject = next;
          await el.play();
        }
      } catch (e) {
        if (!stopped) setError(cameraProblem(e));
      }
    };
    void start();
    const watch = navigator.geolocation?.watchPosition(
      (p) => {
        fix.current = p;
        setAccuracy(p.coords.accuracy);
        setLocationError(null);
      },
      (e) => {
        // A timeout or a weak signal may still recover; only a refusal needs the employee.
        if (e.code === 1) setLocationError("Location is blocked. Allow location for this website in your browser settings, then try again.");
      },
      { enableHighAccuracy: true, maximumAge: 0 },
    );
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
      if (el) el.srcObject = null;
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
    };
  }, [framing, attempt]);

  const shotUrl = shot?.url;
  useEffect(() => () => { if (shotUrl) URL.revokeObjectURL(shotUrl); }, [shotUrl]);

  const freshFix = useCallback(async (since: number) => {
    const until = Date.now() + WAIT_FOR_FIX_MS;
    while (Date.now() < until) {
      if (fix.current && fix.current.timestamp >= since - FRESH_FIX_MS) return fix.current;
      await new Promise((r) => setTimeout(r, 500));
    }
    return null;
  }, []);

  function again() {
    setShot(null);
    setReady(false);
    setError(null);
    setLocationError(null);
    setAttempt((a) => a + 1);
  }

  async function take() {
    const el = video.current;
    if (busy || !el?.videoWidth) return;
    setBusy(true);
    setError(null);
    try {
      const at = Date.now();
      const scale = Math.min(1, MAX_SIDE / Math.max(el.videoWidth, el.videoHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(el.videoWidth * scale);
      canvas.height = Math.round(el.videoHeight * scale);
      canvas.getContext("2d")!.drawImage(el, 0, 0, canvas.width, canvas.height);
      const photo = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
      if (!photo) throw new Error("no photo");
      const here = await freshFix(at);
      if (!here) {
        setError("Your location has not been found yet. Stand outside the shop for a moment, then try again.");
        return;
      }
      setShot({
        url: URL.createObjectURL(photo),
        photo,
        fields: {
          captureId: crypto.randomUUID(),
          lat: String(here.coords.latitude),
          lng: String(here.coords.longitude),
          accuracy: String(Math.min(here.coords.accuracy, 100_000)),
          capturedAt: new Date(at).toISOString(),
        },
      });
    } catch {
      setError("The photo could not be taken. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (busy || !shot) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      for (const [k, value] of Object.entries(shot.fields)) form.append(k, value);
      form.append("sentAt", new Date().toISOString());
      form.append("photo", shot.photo, "visit.jpg");
      const sent = await apiFetch<FieldVisitResultDto>(path(P.visits), { method: "POST", body: form });
      setResult(sent);
      setShot(null);
    } catch (e) {
      setError(messageOf(e, "The visit was not sent. Keep this page open and try again when you have internet."));
    } finally {
      setBusy(false);
    }
  }

  if (result)
    return (
      <section className={`${s.card} ${v.narrow}`} role="status">
        <h2 className={s.cardTitle}>Visit recorded</h2>
        <p>
          {result.matched === "NONE"
            ? "No registered salon was found at this place. The visit is saved as a new storefront."
            : `${result.shopName}${result.distanceMeters === null ? "" : `, ${Math.round(result.distanceMeters)} m away`}`}
        </p>
        <Link href="/employee" className={`${s.btn} ${s.btnPrimary}`}>Done</Link>
      </section>
    );

  const problem = error ?? (shot ? null : locationError);
  return (
    <section className={v.narrow}>
      {shot ? (
        // eslint-disable-next-line @next/next/no-img-element -- a picture that exists only in this browser
        <img src={shot.url} className={v.view} alt="Your photo of the shop front" />
      ) : (
        <video ref={video} className={v.view} playsInline muted autoPlay onLoadedData={() => setReady(true)} aria-label="Live camera" />
      )}
      <p className={v.hint}>
        {shot
          ? "Can you read the salon name? If not, take it again."
          : `Stand in front of the shop with its name board in the picture.${accuracy === null ? " Finding your location…" : ` Location within ${Math.round(accuracy)} m.`}`}
      </p>
      {problem && <p role="alert" className={`${s.alert} ${s.alertError}`}>{problem}</p>}
      <div className={v.buttons}>
        {shot ? (
          <>
            <button type="button" className={s.btn} disabled={busy} onClick={again}>Take again</button>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy} onClick={() => void send()}>{busy ? "Sending…" : "Submit visit"}</button>
          </>
        ) : (
          <>
            {problem && <button type="button" className={s.btn} disabled={busy} onClick={again}>Try again</button>}
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} disabled={busy || !ready} onClick={() => void take()}>{busy ? "Getting your location…" : "Take photo"}</button>
          </>
        )}
      </div>
    </section>
  );
}
