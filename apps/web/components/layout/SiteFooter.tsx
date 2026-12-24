import Link from "next/link";
import { BrandLockup } from "../ui/BrandLockup";
import { AppStoreQr, FASTQUE_APP_STORE_URL, FASTQUE_GOOGLE_PLAY_URL, PlayStoreQr } from "./PlayStoreQr";
import styles from "../landing/landing.module.css";
import { CookiePreferencesLink } from "../privacy/ConsentBanner";
import { marketplacePublicLinksEnabled } from "../../lib/dashboard-flags";
import app from "./footer-app.module.css";

function PlayIcon() {
  return (
    <svg className={app.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#00d7fe" d="M3.6 2.3 13.4 12l-9.8 9.7c-.4-.2-.6-.6-.6-1.1V3.4c0-.5.2-.9.6-1.1Z" />
      <path fill="#00f076" d="M16.8 8.6 13.4 12 3.6 2.3l.1-.1c.4-.2.9-.2 1.3 0l11.8 6.4Z" />
      <path fill="#ff3a44" d="M16.8 15.4 5 21.8c-.4.2-.9.2-1.3 0l-.1-.1 9.8-9.7 3.4 3.4Z" />
      <path fill="#ffce00" d="m20.4 10.6-3.6-2-3.4 3.4 3.4 3.4 3.6-2c1-.6 1-2.2 0-2.8Z" />
    </svg>
  );
}

function AppleIcon() {
  return (
    <svg className={app.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M16.4 12.6c0-2.2 1.8-3.3 1.9-3.4-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.7.8-3.4.8-.7 0-1.8-.8-3-.8-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.700 2.4 2.900 2.300 1.200 0 1.600-.7 3-.7s1.800.7 3 .7c1.300 0 2.100-1.100 2.800-2.300.9-1.300 1.300-2.600 1.300-2.700 0 0-2.700-1-2.700-4.100ZM14.200 6.100c.6-.8 1.100-1.900.9-3-.9 0-2.100.6-2.700 1.400-.6.700-1.100 1.800-1 2.900 1.100.1 2.100-.5 2.800-1.300Z"
      />
    </svg>
  );
}

function QrIcon() {
  return (
    <svg className={app.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M3 3h8v8H3V3Zm2 2v4h4V5H5Zm8-2h8v8h-8V3Zm2 2v4h4V5h-4ZM3 13h8v8H3v-8Zm2 2v4h4v-4H5Zm8-2h2v2h-2v-2Zm2 2h2v2h-2v-2Zm2-2h2v2h-2v-2Zm2 2h2v2h-2v-2Zm-6 4h2v2h-2v-2Zm2 0h2v2h-2v-2Zm2 0h2v2h-2v-2Zm0-2h2v2h-2v-2Z"
      />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg className={app.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M7.5 2h9A5.5 5.5 0 0 1 22 7.5v9a5.5 5.5 0 0 1-5.5 5.5h-9A5.5 5.5 0 0 1 2 16.5v-9A5.5 5.5 0 0 1 7.5 2Zm0 2A3.5 3.5 0 0 0 4 7.5v9A3.5 3.5 0 0 0 7.5 20h9a3.5 3.5 0 0 0 3.5-3.5v-9A3.5 3.5 0 0 0 16.5 4h-9ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm5.3-3.1a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z"
      />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg className={app.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M13.5 21v-7.5H16l.4-3h-2.9V8.6c0-.9.3-1.5 1.5-1.5h1.5V4.4c-.3 0-1.2-.1-2.2-.1-2.2 0-3.8 1.4-3.8 3.9v2.3H8v3h2.5V21h3Z"
      />
    </svg>
  );
}

// Only render live social links when the owner has provided an exact official profile URL.
// Never invent a profile or link to a generic Instagram/Facebook search page.
function validatedSocialUrl(raw: string | undefined, platform: "instagram" | "facebook"): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const hosts = platform === "instagram"
      ? ["instagram.com", "www.instagram.com"]
      : ["facebook.com", "www.facebook.com", "m.facebook.com", "fb.com"];
    if (url.protocol !== "https:" || !hosts.includes(url.hostname) || url.pathname === "/") return null;
    return url.toString();
  } catch {
    return null;
  }
}

// Owner-provided official links (2026-10-08). Environment overrides remain optional.
// Instagram tracking parameters are intentionally omitted; the account path is canonical.
// Facebook supplied a share/profile resolver URL, so keep the exact owner-provided URL.
const instagram = validatedSocialUrl(
  process.env.NEXT_PUBLIC_FASTQUE_INSTAGRAM_URL || "https://www.instagram.com/fastque_official/",
  "instagram",
);
const facebook = validatedSocialUrl(
  process.env.NEXT_PUBLIC_FASTQUE_FACEBOOK_URL || "https://www.facebook.com/share/1T6Dab9jNf/?mibextid=wwXIfr",
  "facebook",
);

function SocialLinks() {
  return (
    <>
      {instagram && (
        <a href={instagram} target="_blank" rel="noopener noreferrer" aria-label="FastQue official Instagram profile" className={`${app.pill} ${app.instagram}`}>
          <InstagramIcon />
          Instagram
        </a>
      )}
      {facebook && (
        <a href={facebook} target="_blank" rel="noopener noreferrer" aria-label="FastQue official Facebook page" className={`${app.pill} ${app.facebook}`}>
          <FacebookIcon />
          Facebook
        </a>
      )}
    </>
  );
}

function PlayLink() {
  return (
    <a href={FASTQUE_GOOGLE_PLAY_URL} target="_blank" rel="noopener noreferrer" className={`${app.pill} ${app.play}`}>
      <PlayIcon />
      Get it on Google Play
    </a>
  );
}

function AppStoreLink() {
  return (
    <a href={FASTQUE_APP_STORE_URL} target="_blank" rel="noopener noreferrer" className={`${app.pill} ${app.play}`}>
      <AppleIcon />
      Download on the App Store
    </a>
  );
}

function FooterNote() {
  return (
    <p className={styles.footerNote}>
      <span>© 2026 Fastque Digital Technology Private Limited. All Rights Reserved.</span>
      <a className={styles.sitePoweredBy} href="https://dcw.co.in/what-is-dcw" aria-label="Powered By DCW — learn what DCW is">
        <span className={styles.sitePoweredByText}>Powered By</span>
        <span className={styles.sitePoweredByDcw}>DCW</span>
      </a>
    </p>
  );
}

/** The short footer every page except the homepage shows (owner's choice, 16 Dec 2026). */
export function CompactSiteFooter() {
  return (
    <footer id="site-footer" className={`${styles.footer} ${app.compact}`} data-keep-colors>
      <nav className={app.compactNav} aria-label="Footer">
        <Link href="/search">Find a barber</Link>
        <Link href="/delhi-ncr">Salons in Delhi NCR</Link>
        <Link href="/services">All beauty services</Link>
        <Link href="/list-your-salon">List your salon</Link>
      </nav>
      <nav className={app.compactNav} aria-label="Company and policies">
        <Link href="/about-us">About</Link>
        <Link href="/contact-us">Contact</Link>
        <Link href="/faq">FAQ</Link>
        <Link href="/privacy-policy">Privacy policy</Link>
        <Link href="/legal">Terms and policies</Link>
        <Link href="/grievance">Complaints</Link>
        <CookiePreferencesLink />
        <Link href="/account-deletion">Account deletion</Link>
      </nav>
      <div className={`${app.links} ${app.centered}`}>
        <SocialLinks />
        <PlayLink />
        <AppStoreLink />
      </div>
      <FooterNote />
    </footer>
  );
}

/**
 * Canonical FastQue website footer.
 * Uses the same structure and visual treatment as the Home page so customer, auth,
 * public and dashboard surfaces do not drift into separate footer designs.
 */
export function SiteFooter() {
  return (
    <footer id="site-footer" className={styles.footer} data-keep-colors>
      <div className={styles.footerInner}>
        <div className={styles.footerBrand}>
          <span className={styles.footerLogoFrame}>
            <BrandLockup compact canonicalArtwork />
          </span>
          <p>Purpose-built for modern barbershops.</p>
        </div>

        <nav className={styles.footerLinks} aria-label="Footer">
          <div>
            <h2>Customers</h2>
            <Link className={styles.footerLogin} href="/login">Customer Login</Link>
            <Link href="/#book-or-queue">For customers</Link>
            <Link href="/search">Find a barber</Link>
            <Link href="/assistant">Find a time</Link>
            <Link href="/offers">Offers near you</Link>
            <Link href="/delhi-ncr">Salons in Delhi NCR</Link>
            <Link href="/services">All beauty services</Link>
            <Link href="/services/haircut">Haircut near me</Link>
            <Link href="/services/facial">Facial near me</Link>
            <Link href="/services/bridal-makeup">Bridal makeup</Link>
            <Link href="/how-to-book">How salon booking works</Link>
            <Link href="/how-live-queue-works">How live queues work</Link>
            {marketplacePublicLinksEnabled() && <Link href="/shop">Marketplace</Link>}
            <Link href="/app">Android app & QR</Link>
            <Link href="/account/bookings">My bookings</Link>
            <Link href="/style-advisor">Style Advisor</Link>
          </div>
          <div>
            <h2>Salon Owners</h2>
            <Link className={styles.footerLogin} href="/owner/login">Owner Login</Link>
            <Link href="/#for-shops">For shops</Link>
            <Link href="/list-your-salon">List your salon</Link>
            <Link href="/salon-management-software">Salon management software</Link>
            <Link href="/dashboard/register-shop">Register your shop</Link>
            <Link href="/staff/login">Staff login</Link>
          </div>
          <div>
            <h2>FastQue &amp; Admin</h2>
            <Link className={styles.footerLogin} href="/admin/login">Admin Login</Link>
            <Link href="/employee/login">Employee Login</Link>
            <Link href="/about-us">About Us</Link>
            <Link href="/contact-us">Contact Us</Link>
            <Link href="/issue-dropbox">FastQue Issue DropBox</Link>
            <Link href="/careers">Careers</Link>
            <Link href="/faq">FAQ</Link>
            <Link href="/hr-policy">HR Policy</Link>
            <Link href="/privacy-policy">Privacy policy</Link>
            <Link href="/legal">Terms and policies</Link>
            <Link href="/business-terms">Terms for shop owners</Link>
            <Link href="/grievance">Complaints</Link>
            <CookiePreferencesLink />
            <Link href="/account-deletion">Account deletion</Link>
          </div>
        </nav>

        <div style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 22,
          width: "100%",
          gridColumn: "1 / -1",
          padding: "18px 22px",
          border: "1px solid rgba(255,255,255,.17)",
          borderRadius: 18,
          background: "rgba(255,255,255,.05)"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <a
              href={FASTQUE_GOOGLE_PLAY_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="QR and link to install FastQue from Google Play"
              style={{ display: "block", background: "#fff", padding: 8, borderRadius: 11 }}
            >
              <PlayStoreQr size={116} />
            </a>
            <div style={{ maxWidth: 360 }}>
              <strong style={{ display: "block", marginBottom: 6 }}>FastQue for Android</strong>
              <p style={{ margin: "0 0 6px", lineHeight: 1.5, fontSize: 13, opacity: .78 }}>
                Scan the QR or tap below to install FastQue from Google Play.
              </p>
              <div className={app.links}>
                <PlayLink />
                <Link href="/app" className={`${app.pill} ${app.qr}`}>
                  <QrIcon />
                  App details &amp; larger QR
                </Link>
              </div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <a
              href={FASTQUE_APP_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="QR and link to install FastQue from the App Store"
              style={{ display: "block", background: "#fff", padding: 8, borderRadius: 11 }}
            >
              <AppStoreQr size={116} />
            </a>
            <div style={{ maxWidth: 360 }}>
              <strong style={{ display: "block", marginBottom: 6 }}>FastQue for iPhone</strong>
              <p style={{ margin: "0 0 6px", lineHeight: 1.5, fontSize: 13, opacity: .78 }}>
                Scan the QR or tap below to install FastQue from the App Store.
              </p>
              <div className={app.links}>
                <AppStoreLink />
              </div>
            </div>
          </div>
          {(instagram || facebook) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
              <strong>Follow FastQue</strong>
              <div className={app.links}>
                <SocialLinks />
              </div>
            </div>
          )}
        </div>

        <FooterNote />
      </div>
    </footer>
  );
}
