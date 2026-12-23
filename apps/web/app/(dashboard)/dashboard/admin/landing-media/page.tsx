"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, ApiError } from "../../../../../lib/api";
import { Button } from "../../../../../components/ui/Button";

type Video = { id: string; url: string };
const path = "landing/videos";

export default function LandingMediaPage() {
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch<Video[]>(path).then((rows) => { if (active) setVideos(rows); })
      .catch(() => { if (active) setError("Could not load homepage videos."); });
    return () => { active = false; };
  }, []);

  async function remove(id: string) {
    setBusy(true);
    setError("");
    try {
      await apiFetch(`${path}/${id}`, { method: "DELETE" });
      setVideos((rows) => rows?.filter((video) => video.id !== id) ?? []);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "Could not remove the video.");
    } finally { setBusy(false); }
  }

  return (
    <section style={{ display: "grid", gap: 18, maxWidth: "var(--fq-page-max-width, 900px)" }}>
      <div><h1>Homepage videos</h1><p>Upload muted-loop-ready MP4 clips, up to 16 MB each. Clips play in upload order.</p><Link href="/">View homepage →</Link></div>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const body = new FormData(form);
        setBusy(true);
        setError("");
        try {
          const video = await apiFetch<Video>(path, { method: "POST", body });
          setVideos((rows) => [...(rows ?? []), video]);
          form.reset();
        } catch (failure) {
          setError(failure instanceof ApiError ? failure.message : "Could not upload the video.");
        } finally { setBusy(false); }
      }}>
        <label>MP4 video <input name="video" type="file" accept="video/mp4,.mp4" required disabled={busy} /></label>{" "}
        <Button type="submit" disabled={busy}>Upload and publish</Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {videos?.length === 0 && <p>No homepage videos uploaded.</p>}
      <ol style={{ display: "grid", gap: 14 }}>
        {videos?.map((video, index) => (
          <li key={video.id}>
            <video aria-label={`Video ${index + 1}`} src={video.url} controls muted preload="metadata" style={{ width: "min(100%, 360px)", display: "block" }} />
            <Button type="button" variant="outline" disabled={busy} onClick={() => void remove(video.id)}>Remove video {index + 1}</Button>
          </li>
        ))}
      </ol>
    </section>
  );
}
