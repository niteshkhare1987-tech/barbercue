"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CityDto } from "@barbercue/shared";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { BoltIcon, CalendarCheckIcon } from "./icons";
import css from "./marketplace-landing.module.css";

export function MarketplaceSearch({ cities, services }: {
  cities: CityDto[];
  services: { label: string; query: string }[];
}) {
  const router = useRouter();
  return (
    <form id="landing-search" className={css.search} onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      const visit = submitter instanceof HTMLButtonElement ? submitter.value : "";
      const city = cities.find((item) => item.id === values.get("location"));
      const service = values.get("service");
      const query = new URLSearchParams();
      if (city) { query.set("city", city.slug); query.set("countryCode", city.countryCode); }
      if (typeof service === "string" && service) query.set("service", service);
      if (visit === "book" || visit === "queue") query.set("visit", visit);
      if (visit === "queue") query.set("openNow", "true");
      router.push(query.size ? `/search?${query}` : "/search");
    }}>
      <select name="location" aria-label="Location" id="landing-location">
        <option value="">All locations</option>
        {cities.map((city) => <option key={city.id} value={city.id}>{city.name}, {city.state}</option>)}
      </select>
      <select name="service" aria-label="Service">
        <option value="">All services</option>
        {services.map(({ label, query }) => <option key={query} value={query}>{label}</option>)}
      </select>
      <button className={css.cta}>Search Salons <span aria-hidden="true">→</span></button>
      <div className={css.visitActions}>
        <button type="submit" value="book" className={`${css.cta} ${css.visitButton} ${css.bookCta}`}><CalendarCheckIcon /> Book Now</button>
        <button type="submit" value="queue" className={`${css.cta} ${css.visitButton} ${css.queueCta}`}><BoltIcon /> Join Live Queue</button>
      </div>
    </form>
  );
}

export function LandingReel({ videos }: { videos: { id: string; url: string; backdrop?: string }[] }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion, () => matchMedia(motionQuery).matches, () => true,
  );
  const shouldPlay = !paused && !reducedMotion;

  useEffect(() => {
    const player = videoRef.current;
    if (!player) return;
    if (shouldPlay) void player.play().catch(() => undefined);
    else player.pause();
  }, [index, shouldPlay]);

  const video = videos[index];
  return (
    <div className={css.reel}>
      {video && <>
        <div aria-hidden="true" className={css.reelBackdrop}
          style={{ backgroundImage: `url(${video.backdrop ?? "/landing/fastque-salon-diorama.webp"})` }} />
        <video key={video.id} ref={videoRef} src={video.url} muted playsInline preload="auto"
          autoPlay={shouldPlay} loop={videos.length === 1} aria-label="FastQue highlights"
          onEnded={() => { if (videos.length > 1) setIndex((old) => (old + 1) % videos.length); }} />
        {!reducedMotion && (
          <button type="button" className={css.reelControl} onClick={() => setPaused((value) => !value)}>
            {paused ? "Resume motion" : "Pause motion"}
          </button>
        )}
      </>}
    </div>
  );
}

const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribeToMotion(callback: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

const styleExamples = [
  { service: "Textured pompadour", before: "original", after: "pompadour" },
  { service: "Salon blowout", before: "blowout-before", after: "blowout-after" },
  { service: "Warm balayage", before: "balayage-before", after: "balayage-after" },
  { service: "Layered haircut", before: "layered-cut-before", after: "layered-cut-after" },
] as const;

export function StyleComparison() {
  const [{ exampleIndex, split }, setComparison] = useState({ exampleIndex: 0, split: 0 });
  const [scrubbing, setScrubbing] = useState(false);
  const portrait = useRef<HTMLDivElement>(null);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion, () => matchMedia(motionQuery).matches, () => true,
  );
  const isAnimating = !scrubbing && !reducedMotion;

  useEffect(() => {
    const element = portrait.current;
    if (!isAnimating || !element) return;
    let timer: number | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      window.clearInterval(timer);
      if (!entry?.isIntersecting) return;
      setComparison({ exampleIndex: 0, split: 0 });
      const startedAt = performance.now();
      timer = window.setInterval(() => {
        const timeline = performance.now() - startedAt;
        const elapsed = timeline % 5200;
        const nextIndex = Math.floor(timeline / 5200) % styleExamples.length;
        const progress = Math.min(1, Math.max(0, (elapsed - 650) / 3300));
        const eased = progress * progress * (3 - 2 * progress);
        const nextSplit = Math.round(100 * eased);
        setComparison((current) => current.exampleIndex === nextIndex && current.split === nextSplit
          ? current
          : { exampleIndex: nextIndex, split: nextSplit });
      }, 40);
    }, { threshold: 0.35 });
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [isAnimating]);

  return (
    <div className={css.comparison}>
      <div className={css.portrait} ref={portrait}>
        {styleExamples.map((example, index) => (
          <div key={example.service} hidden={index !== exampleIndex}>
            <Image src={`/landing/${example.before}.webp`} alt={`Before the ${example.service.toLowerCase()}`}
              fill loading="eager" sizes="(max-width: 540px) 44vw, 310px" />
            <Image src={`/landing/${example.after}.webp`} alt={`After the ${example.service.toLowerCase()}`}
              fill loading="eager" sizes="(max-width: 540px) 44vw, 310px"
              style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
          </div>
        ))}
        <span className={css.split} style={{ left: `${split}%` }} aria-hidden="true"><span>‹ ›</span></span>
        {split <= 82 && <span className={css.before}>Before</span>}
        {split >= 18 && <span className={css.after}>After</span>}
        <input className={css.scrubber} type="range" min="0" max="100" aria-label="Compare before and after hairstyle"
          value={split} onFocus={() => setScrubbing(true)} onBlur={() => setScrubbing(false)}
          onPointerUp={(event) => event.currentTarget.blur()}
          onChange={(event) => {
            const nextSplit = Number(event.target.value);
            setComparison((current) => ({ ...current, split: nextSplit }));
          }} />
      </div>
    </div>
  );
}
