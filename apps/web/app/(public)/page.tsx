import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { DISCOVERY_PATHS, type CityDto } from "@barbercue/shared";
import { fetchDiscoveryOrNull } from "../../lib/discovery-api";
import { absoluteUrl, DISCOVERY_REVALIDATE_SECONDS, SITE_URL } from "../../lib/seo";
import { SERVICE_CATEGORIES, SERVICE_SHOWCASE } from "../../lib/editorial/manifest";
import { JsonLd } from "../../components/discovery/JsonLd";
import { EditorialImage } from "../../components/editorial/EditorialImage";
import { LandingReel, MarketplaceSearch, StyleComparison } from "../../components/landing/MarketplaceControls";
import { homeServicesLinksEnabled, marketplacePublicLinksEnabled, workMarketplaceLinksEnabled } from "../../lib/dashboard-flags";
import { BoltIcon, CalendarCheckIcon } from "../../components/landing/icons";
import css from "../../components/landing/marketplace-landing.module.css";

const TITLE = "Find a barbershop, salon or spa near you";
const DESCRIPTION =
  "Discover barbers, hair salons, nail bars, spas and more. Book ahead or join a live queue and follow your position in real time.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl("/") },
  openGraph: { title: TITLE, description: DESCRIPTION, url: absoluteUrl("/"), type: "website" },
};

function organizationJsonLd() {
  // One site-level graph: the company (Organization) and the website it runs (WebSite). Only
  // verifiable facts: brand, legal name, canonical URL and the published logo.
  const orgId = `${SITE_URL}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: "FastQue",
        legalName: "FastQue Digital Technology Private Limited",
        url: SITE_URL,
        logo: `${SITE_URL}/brand/fastque-premium-3d-mark.png`,
        description:
          "FastQue is an Indian platform to discover salons, barbershops, beauty parlours and spas, book appointments or join a live queue, and for shops to manage their queue, bookings, staff and services.",
        areaServed: { "@type": "Country", name: "India" },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "FastQue",
        url: SITE_URL,
        inLanguage: "en-IN",
        publisher: { "@id": orgId },
      },
    ],
  };
}

const categoryLabels: Record<string, string> = {
  hair: "Hair & Haircut", beard: "Barber & Beard", facial: "Facial & Skincare",
  nails: "Nail Services", makeup: "Makeup", "spa-massage": "Spa & Massage",
  "bridal-event": "Bridal & Events", "waxing-threading": "Waxing & Threading",
};
const categories = Object.entries(categoryLabels).flatMap(([id, label]) => {
  const category = SERVICE_CATEGORIES.find((item) => item.id === id);
  return category ? [{ ...category, label }] : [];
});
type HomepageOffer = { id: string; title: string; description: string };
const previewOffer = {
  id: "preview",
  title: "10% off every service",
  description: "At participating salons. Confirm availability with the salon.",
};
const search = (service: string) => `/search?service=${encodeURIComponent(service)}`;

export default async function HomePage() {
  const [cities, videos, publishedOffers] = await Promise.all([
    fetchDiscoveryOrNull<CityDto[]>(DISCOVERY_PATHS.cities, DISCOVERY_REVALIDATE_SECONDS).catch(() => null),
    fetchDiscoveryOrNull<{ id: string; url: string }[]>("landing/videos", 30).catch(() => null),
    fetchDiscoveryOrNull<HomepageOffer[]>("landing/offers", 0).catch(() => null),
  ]);
  const offers = publishedOffers ?? (process.env.NODE_ENV === "development" ? [previewOffer] : []);
  const bundledClips = [
    { id: "review-1", url: "/landing/review-clip-1.mp4", backdrop: "/landing/review-clip-1-backdrop.webp" },
    { id: "review-2", url: "/landing/review-clip-2-oil-photo-v1.mp4", backdrop: "/landing/review-clip-2-clean-backdrop.webp" },
  ];
  const configuredClips = videos?.map((video) => ({
    ...video,
    backdrop: bundledClips.find((clip) => clip.url === video.url)?.backdrop,
  })) ?? (process.env.NODE_ENV === "development" ? bundledClips : []);
  // Keep the approved pair in one media timeline to avoid a player reload between shots.
  const reelVideos = configuredClips.length === bundledClips.length &&
    bundledClips.every((clip, index) => clip.url === configuredClips[index]?.url)
    ? [{
        id: "bundled-reel",
        url: "/landing/fastque-homepage-loop.mp4",
        backdrop: bundledClips[0].backdrop,
      }]
    : configuredClips;
  const showStudentPortal = workMarketplaceLinksEnabled();

  return (
    <main className={css.page} data-marketplace-landing>
      <JsonLd data={organizationJsonLd()} />
      <div className={css.shell}>
        <LandingReel videos={reelVideos} />

        <section className={css.hero} aria-labelledby="hero-title">
          <div className={css.heroCopy}>
            <p className={css.kicker}>Good looks. Less waiting.</p>
            <h1 id="hero-title">Your Style. Your Time.<br />Your <span>FastQue.</span></h1>
            <p className={css.lead}>Discover salons, spas and beauty services near you. <br />Book your appointment or join a live queue.</p>
            <MarketplaceSearch cities={cities ?? []} services={categories} />
            {offers.length > 0 && (
              <section className={css.homeOffers} aria-labelledby="home-offers-title">
                <div className={css.offerHeading}>
                  <h2 id="home-offers-title">Featured offers</h2>
                  <Link href="/offers">Explore offers →</Link>
                </div>
                <ul className={css.offerList}>
                  {offers.map((offer) => (
                    <li key={offer.id} className={css.offerCard}>
                      <strong>{offer.title}</strong>
                      {offer.description && <p>{offer.description}</p>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
          <div className={css.scene}>
            <Image src="/landing/fastque-salon-diorama.webp" alt="Miniature FastQue salon with a barber, customer and receptionist" width={1536} height={1024} sizes="(max-width: 900px) 100vw, 55vw" preload />
            <div className={`${css.floatCard} ${css.floatBooking}`} aria-hidden="true"><small>Appointment</small><strong>Confirmed ✓</strong></div>
            <div className={`${css.floatCard} ${css.floatQueue}`} aria-hidden="true"><small>Live Queue</small><strong>#02</strong><small>Your turn in ~8 min</small></div>
          </div>
        </section>


        {showStudentPortal && (
          <section className={css.studentPortal} aria-labelledby="student-portal-title">
            <div>
              <h2 id="student-portal-title">Earn with <span>FastQue</span></h2>
              <p>Paid student gigs that fit around your classes.</p>
            </div>
            <Link href="/work" className={css.cta}>Open Student Portal →</Link>
          </section>
        )}

        <section id="services" className={css.services} aria-labelledby="services-title">
          <h2 id="services-title">Explore Our <span>Services</span></h2>
          <div className={css.serviceGrid}>
            {categories.map((category) => (
              <Link key={category.id} href={search(category.query)} className={css.service}>
                <span className={css.serviceArt}><EditorialImage id={category.assetId} sizes="(max-width: 680px) 45vw, 180px" /></span>
                <strong>{category.label}</strong>
              </Link>
            ))}
            <Link href="/search" className={`${css.service} ${css.allServices}`}>View All<br />Services →</Link>
          </div>
        </section>

        <section className={css.panels} aria-label="Booking and style tools">
          <article id="book-or-queue" className={css.panel}>
            <div className={css.panelCopy}>
              <h2><span>Book ahead.</span><br />Or join live.</h2>
              <div className={css.panelActions}>
                <Link className={`${css.cta} ${css.visitButton} ${css.bookCta}`} href="/search?visit=book"><CalendarCheckIcon /> Book Now</Link>
                <Link className={`${css.cta} ${css.visitButton} ${css.queueCta}`} href="/search?visit=queue&openNow=true"><BoltIcon /> Join Live Queue</Link>
              </div>
            </div>
            <div className={css.phones} aria-hidden="true">
              <span className={css.phoneStage} />
              <div className={css.phone}><small>FastQue</small><strong>Book appointment</strong><span>10:30 AM</span><span>12:00 PM</span><b>Book Now</b></div>
              <div className={css.phone}><small>Live Queue</small><strong>#02</strong><span>Est. wait</span><b>8 min</b></div>
            </div>
          </article>
          <article className={css.panel}>
            <div className={css.panelCopy}>
              <h2><span>AI</span> Style Advisor</h2>

              <Link className={css.cta} href="/style-advisor">Try a Look →</Link>
            </div>
            <StyleComparison />
          </article>
        </section>

        <nav className={css.bottom} aria-label="Explore FastQue">
          <Link id="shops" href="/search">Discover Nearby Salons</Link>
          <Link href="/search?visit=queue&openNow=true">Real-Time Queue</Link>
          <Link href="/search?visit=book">Easy Booking</Link>
          <Link href="/careers">Salon Jobs &amp; Opportunities</Link>
          {homeServicesLinksEnabled() && <Link href="/home-services">At-Home Services</Link>}
          {marketplacePublicLinksEnabled() && <Link href="/shop">Marketplace</Link>}
          <Link id="for-shops" href="/dashboard/register-shop">Grow Your Salon Business</Link>
        </nav>

        <section className={css.gallery} aria-labelledby="gallery-title">
          <h2 id="gallery-title">Beyond the barber’s chair</h2>
          <div className={css.galleryGrid}>
            {[...SERVICE_CATEGORIES.map((item) => ({ ...item, id: item.assetId })), ...SERVICE_SHOWCASE].map((service) => (
              <Link key={service.id} href={search(service.query)} className={css.service}>
                <span className={css.serviceArt}><EditorialImage id={service.id} sizes="(max-width: 680px) 45vw, 240px" /></span>
                <strong>{service.label}</strong>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
