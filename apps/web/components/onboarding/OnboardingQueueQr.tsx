"use client";

import { QRCodeSVG } from "qrcode.react";

/**
 * The shop's customer queue QR, reserved when the employee submits the onboarding application.
 * The same link is copied onto the salon at approval, so a QR printed now keeps working; until the
 * shop is live it opens a "coming soon" page.
 */
export function OnboardingQueueQr({ url, salonName }: { url: string; salonName: string }) {
  return (
    <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ background: "#fff", padding: 8, borderRadius: 8, lineHeight: 0 }}>
        <QRCodeSVG value={url} size={128} level="M" role="img" aria-label={`Customer queue QR for ${salonName}`} />
      </div>
      <div style={{ minWidth: 0 }}>
        <strong>Customer queue QR</strong>
        <p style={{ margin: "4px 0", overflowWrap: "anywhere" }}>
          <a href={url} target="_blank" rel="noreferrer">{url}</a>
        </p>
        <small>Shows &quot;coming soon&quot; until the shop is live. It stays the same after approval.</small>
      </div>
    </div>
  );
}
