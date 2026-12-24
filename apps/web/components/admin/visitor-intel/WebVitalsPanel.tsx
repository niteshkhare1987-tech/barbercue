"use client";

import { SITE_METRICS_PATHS } from "@barbercue/shared";
import { useVi } from "./vi-api";

type WebVitals = {
  days: number;
  metrics: Array<{ metric: string; samples: number; p75: number | null; good: number; poor: number }>;
  slowestPages: Array<{ path: string; samples: number; p75: number }>;
  byNetwork: Array<{ connection: string; samples: number; p75: number }>;
  byDevice?: Array<{ device: string; samples: number; p75: number }>;
};

// Google's "good" / "poor" thresholds at p75 (ms; CLS is stored x1000).
const LIMITS: Record<string, { good: number; poor: number; label: string; unit: "ms" | "cls" }> = {
  LCP: { good: 2500, poor: 4000, label: "Largest content shown (LCP)", unit: "ms" },
  INP: { good: 200, poor: 500, label: "Tap/click response (INP)", unit: "ms" },
  CLS: { good: 100, poor: 250, label: "Layout jumping (CLS)", unit: "cls" },
  FCP: { good: 1800, poor: 3000, label: "First content (FCP)", unit: "ms" },
  TTFB: { good: 800, poor: 1800, label: "Server first byte (TTFB)", unit: "ms" },
};

const fmt = (v: number | null, unit: "ms" | "cls") =>
  v === null ? "—" : unit === "cls" ? (v / 1000).toFixed(2) : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`;

function tone(metric: string, v: number | null) {
  const l = LIMITS[metric];
  if (!l || v === null) return "inherit";
  return v <= l.good ? "#137333" : v <= l.poor ? "#a15c00" : "#b3261e";
}

/**
 * Real-user speed (owner request, 3 Dec 2026): how fast FastQue pages really load and respond on
 * visitors' own phones and networks, at the 75th percentile. Anonymous samples (5 Dec 2026): no
 * Visitor Intelligence flag or consent needed.
 */
export function WebVitalsPanel() {
  const res = useVi<WebVitals>(`${SITE_METRICS_PATHS.siteMetrics}/${SITE_METRICS_PATHS.vitals}?days=7`, "web-vitals-7", { pollMs: 300_000 });
  const d = res.data;
  return (
    <section aria-label="Real-user speed" style={{ marginTop: 16, padding: 16, border: "1px solid var(--bc-border)", borderRadius: 16 }}>
      <h3 style={{ margin: "0 0 4px" }}>Real-user speed (last 7 days, p75)</h3>
      <p style={{ margin: "0 0 12px", color: "var(--bc-muted)", fontSize: ".85rem" }}>
        Measured on visitors&apos; own phones and networks. Green = good, amber = needs improvement, red = slow.
      </p>
      {res.error && <p role="alert">{res.error}</p>}
      {!d ? (
        !res.error && <p aria-busy="true">Loading…</p>
      ) : d.metrics.length === 0 ? (
        <p>No speed samples yet. They arrive as visitors browse the site.</p>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            {d.metrics.map((m) => {
              const l = LIMITS[m.metric];
              return (
                <div key={m.metric} style={{ padding: 12, border: "1px solid var(--bc-border)", borderRadius: 12 }}>
                  <div style={{ fontSize: ".8rem", color: "var(--bc-muted)" }}>{l?.label ?? m.metric}</div>
                  <div style={{ fontSize: "1.4rem", fontWeight: 700, color: tone(m.metric, m.p75) }}>{fmt(m.p75, l?.unit ?? "ms")}</div>
                  <div style={{ fontSize: ".75rem", color: "var(--bc-muted)" }}>
                    {m.samples} samples · {Math.round((m.good / Math.max(m.samples, 1)) * 100)}% good · {Math.round((m.poor / Math.max(m.samples, 1)) * 100)}% slow
                  </div>
                </div>
              );
            })}
          </div>
          {d.slowestPages.length > 0 && (
            <>
              <h4 style={{ margin: "16px 0 6px" }}>Slowest pages (LCP p75)</h4>
              <table style={{ width: "100%", fontSize: ".85rem" }}>
                <tbody>
                  {d.slowestPages.map((p) => (
                    <tr key={p.path}>
                      <td style={{ wordBreak: "break-all" }}>{p.path}</td>
                      <td style={{ textAlign: "right", color: tone("LCP", p.p75) }}>{fmt(p.p75, "ms")}</td>
                      <td style={{ textAlign: "right", color: "var(--bc-muted)" }}>{p.samples}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {d.byNetwork.length > 0 && (
            <>
              <h4 style={{ margin: "16px 0 6px" }}>LCP by network</h4>
              <p style={{ margin: 0, fontSize: ".85rem" }}>
                {d.byNetwork.map((n) => `${n.connection}: ${fmt(n.p75, "ms")} (${n.samples})`).join(" · ")}
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}
