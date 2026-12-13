"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  CityDto,
  CitySearchResultDto,
  PaginatedResult,
  SalonListItemDto,
  SalonSearchSortOption,
} from "@barbercue/shared";
import { DISCOVERY_PATHS, formatPriceFilterLabel, popularServiceById } from "@barbercue/shared";
import { SERVICE_CATEGORIES } from "../../../lib/editorial/manifest";
import { SalonResultCard } from "../../../components/discovery/SalonResultCard";
import { MapPreviewCard } from "../../../components/customer-dashboard/MapPreviewCard";
import { CompareTable, FiltersPanel, SortControl } from "../../../components/discovery/DiscoveryFilters";
import {
  activeFilterCount,
  popularServiceChange,
  readDiscoveryState,
  searchApiQuery,
  withParams,
} from "../../../lib/discovery-params";
import { ShopNameSearchField } from "../../../components/discovery/ShopNameSearchField";
import { ShopServiceSearchField } from "../../../components/discovery/ShopServiceSearchField";
import { Button } from "../../../components/ui/Button";
import { apiFetch } from "../../../lib/api";
import { viTrack, viTrackSearchFromParams } from "../../../lib/visitor-intel/tracker";
import { useFavorites } from "../../../lib/favorites";
import { roundBounds } from "../../../lib/map-cluster";
import { withViewerDistance } from "../../../lib/viewer-distance";
import type { MapBounds } from "../../../components/customer-dashboard/SalonMap";
import { trackMetaPixel } from "../../../lib/meta-pixel";
import { HeroMotion } from "../../../components/customer-dashboard/HeroMotion";
import styles from "./search.module.css";

// Map View is opt-in (customer dashboard). Leaflet and its CSS load only when the map is shown.
const SalonMap = dynamic(() => import("../../../components/customer-dashboard/SalonMap"), {
  ssr: false,
  loading: () => <div className={styles.mapLoading} role="status">Loading map…</div>,
});

/** Results per request in Map View (the API maximum) so a whole city's pins can show at once. */
const MAP_PAGE_LIMIT = 50;

// The filter sidebar sits below the fixed site header (152px, see landing.module.css .siteHeaderSpacer).

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";

/** The browser position only when location permission is already "granted"; never prompts. */
function silentBrowserPosition(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation || !navigator.permissions?.query) {
    return Promise.resolve(null);
  }
  return navigator.permissions
    .query({ name: "geolocation" as PermissionName })
    .then((status) => {
      if (status.state !== "granted") return null;
      return new Promise<{ lat: number; lng: number } | null>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
          () => resolve(null),
          { enableHighAccuracy: false, timeout: 6_000, maximumAge: 10 * 60_000 },
        );
      });
    })
    .catch(() => null);
}

export interface SearchClientProps {
  /** Route this search lives on; every URL update stays on it (default the public /search page). */
  basePath?: string;
  /** Offer List View / Map View (customer dashboard). /search keeps its existing list-only layout. */
  enableMap?: boolean;
  /** Compact hero for use inside the dashboard. */
  embedded?: boolean;
  /** Public /search's first page, fetched server-side for useful initial HTML. */
  initialResults?: SalonListItemDto[];
  initialHasMore?: boolean;
  initialCities?: CityDto[];
}

export default function SearchClient({
  basePath = "/search",
  enableMap = false,
  embedded = false,
  initialResults,
  initialHasMore,
  initialCities,
}: SearchClientProps = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const visit = searchParams.get("visit");
  const [q, setQ] = useState(searchParams.get("shopName") ?? "");
  // Smart search (owner, 18 Nov): the Service field, beside the Shop-name field. The server matches
  // synonyms, Hindi/Hinglish names and small typos for the `service` param.
  const [serviceText, setServiceText] = useState(searchParams.get("service") ?? "");
  // Keep the box in step with the URL (a cleared "Category ×" chip, back/forward): the React
  // "adjust state when a prop changes" pattern, no effect needed.
  const serviceParam = searchParams.get("service") ?? "";
  const [syncedServiceParam, setSyncedServiceParam] = useState(serviceParam);
  if (serviceParam !== syncedServiceParam) {
    setSyncedServiceParam(serviceParam);
    setServiceText(serviceParam);
  }
  const [selectedCity, setSelectedCity] = useState<CitySearchResultDto | null>(null);
  // Every city with at least one active salon (GET cities) — customers pick from where FastQue
  // actually has salons, never from a global catalogue full of cities with no results.
  const [salonCities, setSalonCities] = useState<CityDto[] | null>(initialCities ?? null);
  const [results, setResults] = useState<SalonListItemDto[]>(initialResults ?? []);
  const [loading, setLoading] = useState(initialResults === undefined);
  const lastReportedSearch = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  // The visitor's position when the browser has already allowed location (never prompts on its
  // own) or after they tap "Show distance". Used to show distances to map-pinned shops.
  const [viewer, setViewer] = useState<{ lat: number; lng: number } | null>(null);
  const styleName = searchParams.get("style") ?? undefined;
  const nearMeActive = searchParams.has("lat") && searchParams.has("lng");

  // Part 8/9 correction — URL params are the source of truth (same pattern as q/city/lat/lng
  // above), so a shared/bookmarked search link reproduces the exact same filtered results.
  const radiusKmParam = searchParams.get("radiusKm");
  const activeRadiusKm = radiusKmParam !== null ? Number(radiusKmParam) : null;
  const priceMinParam = searchParams.get("priceMin");
  const priceMaxParam = searchParams.get("priceMax");
  const activePriceMin = priceMinParam !== null ? Number(priceMinParam) : null;
  const activePriceMax = priceMaxParam !== null ? Number(priceMaxParam) : null;
  const activeService = searchParams.get("service");
  const activeServiceCategory = SERVICE_CATEGORIES.find((category) => category.query === activeService);
  // Discovery upgrade: salon type, popular-service comparison, price slider and sort (all in the URL).
  const discovery = readDiscoveryState(searchParams);
  const comparedService = popularServiceById(discovery.popularService);
  const view = comparedService && searchParams.get("view") === "compare" ? "compare" : "cards";
  const [filtersOpen, setFiltersOpen] = useState(false);
  // List / Map view lives in the URL (`layout=map`) so switching never drops a filter and a shared
  // link reopens the same view.
  const mapView = enableMap && searchParams.get("layout") === "map";
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const appliedBounds = useMemo<MapBounds | null>(() => {
    const keys = ["minLat", "maxLat", "minLng", "maxLng"] as const;
    const values = keys.map((key) => Number(searchParams.get(key)));
    if (keys.some((key) => searchParams.get(key) === null) || values.some((v) => !Number.isFinite(v))) return null;
    return { minLat: values[0], maxLat: values[1], minLng: values[2], maxLng: values[3] };
  }, [searchParams]);
  const origin = nearMeActive ? { lat: Number(searchParams.get("lat")), lng: Number(searchParams.get("lng")) } : null;
  const [hasMore, setHasMore] = useState(initialHasMore ?? false);
  const skipInitialServerResultsFetch = useRef(initialResults !== undefined && basePath === "/search" && !embedded);
  const filterCount = activeFilterCount(discovery);
  // Owner (18 Nov): every search option lives behind ONE "Filters" button. Its badge counts the
  // discovery filters plus shop name, city and Near me.
  const totalFilterCount =
    filterCount +
    (searchParams.get("shopName") ? 1 : 0) +
    (searchParams.get("city") ? 1 : 0) +
    (nearMeActive ? 1 : 0);
  // Escape closes the Filters panel.
  useEffect(() => {
    if (!filtersOpen || typeof document === "undefined") return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setFiltersOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filtersOpen]);
  // "My favorites" sends the customer's saved salon IDs to the public search; until they are known
  // (or when signed out / nothing saved) there is nothing to search.
  const { savedIds, loaded: favoritesLoaded, isCustomer, ready: authReady } = useFavorites();
  const favoritesGate: "wait" | "signin" | "empty" | null = !discovery.favoritesOnly
    ? null
    : !authReady
      ? "wait"
      : !isCustomer
        ? "signin"
        : !favoritesLoaded
          ? "wait"
          : savedIds.size === 0
            ? "empty"
            : null;
  const favoriteKey = discovery.favoritesOnly ? [...savedIds].sort().join(",") : "";

  function applyChanges(changes: Record<string, string | null>) {
    const { __popularService, ...rest } = changes;
    const switchesService = "__popularService" in changes;
    const all: Record<string, string | null> = switchesService
      ? { ...popularServiceChange(searchParams, __popularService ?? null), ...rest }
      : rest;
    if (switchesService && __popularService === null) all.view = null;
    const query = withParams(searchParams, all);
    router.push(`${basePath}${query ? `?${query}` : ""}`);
  }

  // "Clear all" in the one Filters panel clears every option in it: shop, city and Near me too.
  function clearAllFilters() {
    applyChanges({
      salonType: null, __popularService: null, service: null, priceMin: null, priceMax: null, view: null,
      minRating: null, openNow: null, offersOnly: null, maxWaitMinutes: null, favorites: null,
      shopName: null, q: null, city: null, countryCode: null, lat: null, lng: null, radiusKm: null,
    });
  }

  // Shared by handleNearMe and selectRadius below — both need "ask the browser for a position,
  // then either apply it directly or bail out with the same locationError copy".
  function requestLocationThen(onSuccess: (lat: number, lng: number) => void) {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("Location isn't available in this browser. Try searching by city instead.");
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        // Explicit Near Me permission: the server resolves the nearest city and keeps no coordinates.
        viTrack("near_me", { props: { lat: position.coords.latitude, lng: position.coords.longitude, accuracyM: Math.round(position.coords.accuracy) } });
        onSuccess(position.coords.latitude, position.coords.longitude);
      },
      (err) => {
        setLocating(false);
        setLocationError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was denied. Try searching by city instead."
            : "Couldn't get your location. Try searching by city instead.",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
    );
  }

  // Distance is visible before "Near me" has ever been pressed (owner-reported discoverability
  // fix) — picking an actual radius here is itself a request for location, applied in one step,
  // rather than requiring a separate prior tap on "Near me". "Any distance" needs no location (it
  // is a no-op once one isn't already set) and never triggers the geolocation prompt.
  function selectRadius(value: number | null) {
    if (!nearMeActive && value !== null) {
      requestLocationThen((lat, lng) => {
        const params = new URLSearchParams(searchParams.toString());
        params.set("lat", String(lat));
        params.set("lng", String(lng));
        params.set("radiusKm", String(value));
        router.push(`${basePath}?${params.toString()}`);
      });
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    if (value === null) params.delete("radiusKm");
    else params.set("radiusKm", String(value));
    router.push(`${basePath}?${params.toString()}`);
  }

  function selectSort(sort: SalonSearchSortOption) {
    if (sort === "distance" && !nearMeActive) {
      requestLocationThen((lat, lng) => applyChanges({ lat: String(lat), lng: String(lng), sort: "distance" }));
      return;
    }
    applyChanges({ sort: sort === "relevance" ? null : sort });
  }

  useEffect(() => {
    let cancelled = false;
    void silentBrowserPosition().then((position) => {
      if (!cancelled && position) setViewer(position);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Owner report (14 Nov, round 2): pinned shops showed no distance because the browser had never
  // been asked for location. One explicit tap asks once; a city search then re-runs nearest-first.
  function showDistances() {
    requestLocationThen((lat, lng) => {
      setViewer({ lat, lng });
      setRetryKey((key) => key + 1);
    });
  }

  useEffect(() => {
    if (initialCities !== undefined) return;
    apiFetch<CityDto[]>(DISCOVERY_PATHS.cities)
      .then((cities) => {
        setSalonCities([...cities].sort((a, b) => a.name.localeCompare(b.name)));
        // Keep a city that is already in the link selected.
        const fromLink = cities.find((c) => c.slug === new URLSearchParams(window.location.search).get("city"));
        if (fromLink) setSelectedCity({ id: fromLink.id, name: fromLink.name, slug: fromLink.slug, countryCode: fromLink.countryCode, region: null });
      })
      .catch(() => setSalonCities([]));
  }, [initialCities]);

  useEffect(() => {
    if (skipInitialServerResultsFetch.current) {
      skipInitialServerResultsFetch.current = false;
      if (searchParams.size === 0 && retryKey === 0 && !favoritesGate && !mapView) {
        return;
      }
    }
    // city/countryCode already arrive as real slugs/codes here (from CitySearchField's own
    // selection, or a shared/bookmarked URL) — no client-side normalization needed or safe to do.
    const params = new URLSearchParams(searchApiQuery(searchParams, favoriteKey ? favoriteKey.split(",") : undefined));
    if (mapView) params.set("limit", String(MAP_PAGE_LIMIT));

    let cancelled = false;
    // Owner report (14 Nov): a picked city listed shops A-Z with no distance. When the browser has
    // ALREADY granted location (never prompted here), the API also gets the visitor's position, so
    // that city's shops come back nearest first with distances (shops without a map pin follow).
    // Not for a map-area search: there the visible map box is the filter.
    const needsViewer = params.has("city") && !params.has("lat") && !params.has("minLat") && !favoritesGate;
    (needsViewer ? silentBrowserPosition() : Promise.resolve(null))
      .then((viewer) => {
        if (cancelled) return undefined;
        if (viewer) {
          params.set("lat", String(viewer.lat));
          params.set("lng", String(viewer.lng));
        }
        if (favoritesGate) {
          setResults([]);
          setHasMore(false);
          setError(null);
          setLoading(favoritesGate === "wait");
          return undefined;
        }
        setLoading(true);
        setError(null);
        return fetch(`${API_BASE_URL}/${DISCOVERY_PATHS.salons}?${params.toString()}`);
      })
      .then((response) => {
        if (!response) return undefined;
        if (!response.ok) throw new Error(`Search failed with ${response.status}`);
        return response.json() as Promise<PaginatedResult<SalonListItemDto>>;
      })
      .then((data) => {
        if (!cancelled && data) {
          setResults(data.items);
          setHasMore(data.nextCursor !== null);
          if (!favoritesGate) viTrackSearchFromParams(searchParams, data.items.length);
          const query = params.toString();
          if (query !== lastReportedSearch.current) {
            lastReportedSearch.current = query;
            if (query) trackMetaPixel("Search");
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError("We couldn’t load shops right now. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [retryKey, searchParams, favoritesGate, favoriteKey, mapView]);

  // Map View: search the rectangle the customer panned/zoomed to. Service, price, rating, type and
  // other filters stay; the city/radius location filters are replaced by the visible area.
  function searchArea(bounds: MapBounds) {
    setSelectedCity(null);
    setSelectedId(null);
    applyChanges({ ...roundBounds(bounds), city: null, countryCode: null, radiusKm: null });
  }

  function clearArea() {
    applyChanges({ minLat: null, maxLat: null, minLng: null, maxLng: null });
  }

  function setLayout(next: "list" | "map") {
    setSelectedId(null);
    applyChanges({ layout: next === "map" ? "map" : null });
  }

  /** Card clicked/focused in the list → highlight its pin (links inside still navigate). */
  function selectFromList(salonId: string) {
    if (mapView) setSelectedId(salonId);
  }

  useEffect(() => {
    if (!selectedId || !mapView) return;
    document.getElementById(`result-${selectedId}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId, mapView]);

  const shownResults = useMemo(() => withViewerDistance(results, viewer), [results, viewer]);
  const selectedSalon = selectedId ? results.find((salon) => salon.id === selectedId) ?? null : null;

  function handleSubmit(event?: React.FormEvent, explicitShop?: string, explicitService?: string) {
    event?.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    const shopName = (explicitShop ?? q).trim();
    const serviceName = (explicitService ?? serviceText).trim();
    // The Shop input is name-only; the Service input is the smart service filter. Price and distance
    // filters are preserved. A legacy homepage "q" query must not quietly AND with a new search.
    params.delete("q");
    if (shopName) params.set("shopName", shopName);
    else params.delete("shopName");
    if (serviceName) params.set("service", serviceName);
    else params.delete("service");
    // A new city/name search starts from the whole city again, not a previously searched map area.
    for (const key of ["minLat", "maxLat", "minLng", "maxLng"]) params.delete(key);
    if (selectedCity) {
      params.set("city", selectedCity.slug);
      params.set("countryCode", selectedCity.countryCode);
    } else if (salonCities) {
      // "All cities" really means any city.
      params.delete("city");
      params.delete("countryCode");
    }
    if (styleName) params.set("style", styleName);
    router.push(`${basePath}${params.size ? `?${params.toString()}` : ""}`);
  }

  // "Near Me" (Phase 4) — the browser's own Geolocation API, no paid Maps/geocoding SDK. On
  // denial/unavailability this degrades gracefully to the existing city/text search rather than
  // blocking the page; nothing here claims a location the browser didn't actually provide.
  function handleNearMe() {
    requestLocationThen((lat, lng) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("lat", String(lat));
      params.set("lng", String(lng));
      router.push(`${basePath}?${params.toString()}`);
    });
  }

  function clearNearMe() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("lat");
    params.delete("lng");
    // radiusKm is meaningless without a query point (see salonSearchQuerySchema's own doc
    // comment) — dropped here too so it doesn't linger as a dead param a shared link would carry.
    params.delete("radiusKm");
    router.push(`${basePath}${params.size ? `?${params.toString()}` : ""}`);
  }

  return (
    <main className={`${styles.page} ${embedded ? styles.embedded : ""}`}>
      <section className={styles.intro} aria-labelledby="search-heading" data-keep-colors>
        {/* Same hero clip as the customer dashboard; the dashboard's embedded Discover already has it. */}
        {!embedded && <HeroMotion className={styles.introMedia} />}
        <div className={styles.heroCopy}>
          <h1 id="search-heading">
            {visit === "queue" ? "Join Live Queue" : visit === "book" ? "Book a Salon" :
              <>Look Good. <span className={styles.heroAccent}>Book Fast.</span></>}
          </h1>
          <p className={styles.lead}>
            {visit === "queue" ? "Choose an open salon to check the wait and join its queue." :
              visit === "book" ? "Choose a salon to book an appointment." :
              "Compare salon services, prices, offers and reviews. Find your perfect salon in minutes."}
          </p>
        </div>

        <div className={styles.filterBar}>
          <button
            type="button"
            className={styles.filterButton}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            aria-controls="discovery-filters"
            onClick={() => setFiltersOpen(true)}
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 5h18l-7 8.5V19l-4 2v-7.5L3 5z" />
            </svg>
            <span>Filters</span>
            {totalFilterCount > 0 && <span className={styles.filterBadge}>{totalFilterCount}</span>}
          </button>
          <span className={styles.filterHint}>Service · Shop · City · Distance · Price and more</span>
        </div>
        {locationError && <p className={styles.locationNotice}>{locationError}</p>}
        {!nearMeActive && !viewer && !locationError && results.length > 0 && (
          <Button type="button" variant="outline" className={styles.outlineOnDark} onClick={showDistances} disabled={locating}>
            {locating ? "Locating…" : "📍 Show how far each shop is"}
          </Button>
        )}
      </section>

      {filtersOpen && (
        <div className={styles.filterBackdrop} onClick={() => setFiltersOpen(false)} aria-hidden="true" />
      )}
      <div
        id="discovery-filters"
        role="dialog"
        aria-modal="true"
        aria-labelledby="filters-heading"
        className={`${styles.filterSheet} ${filtersOpen ? styles.filterSheetOpen : ""}`}
        hidden={!filtersOpen}
      >
        <div className={styles.filterSheetHeader}>
          <h2 id="filters-heading">All filters</h2>
          <button type="button" className={styles.filterClose} onClick={() => setFiltersOpen(false)} aria-label="Close filters">
            ×
          </button>
        </div>
        <form
          className={styles.filterSheetBody}
          onSubmit={(event) => {
            handleSubmit(event);
            setFiltersOpen(false);
          }}
          role="search"
        >
          <div className={styles.field}>
            <span id="search-service-label">Filter by service</span>
            <ShopServiceSearchField
              value={serviceText}
              onChange={setServiceText}
              onSubmit={(serviceName) => {
                handleSubmit(undefined, undefined, serviceName);
                setFiltersOpen(false);
              }}
              labelledBy="search-service-label"
            />
          </div>
          <div className={styles.field}>
            <span id="search-q-label">Filter by shop</span>
            <ShopNameSearchField
              value={q}
              onChange={setQ}
              onSubmit={(shopName) => {
                handleSubmit(undefined, shopName);
                setFiltersOpen(false);
              }}
              labelledBy="search-q-label"
            />
          </div>
          <div className={styles.field}>
            <span id="search-city-label">City / location</span>
            {salonCities ? (
              <select
                className={styles.citySelect}
                aria-labelledby="search-city-label"
                value={selectedCity?.slug ?? ""}
                onChange={(event) => {
                  const city = salonCities.find((c) => c.slug === event.target.value);
                  setSelectedCity(city ? { id: city.id, name: city.name, slug: city.slug, countryCode: city.countryCode, region: null } : null);
                }}
              >
                <option value="">{salonCities.length ? "All cities" : "No cities yet"}</option>
                {salonCities.map((city) => (
                  <option key={city.id} value={city.slug}>{city.name}{city.state ? `, ${city.state}` : ""}</option>
                ))}
              </select>
            ) : (
              <input type="search" placeholder="Loading cities…" disabled />
            )}
          </div>
          {/* Distance (with Near me), price, salon type, popular services, live queue and "show only"
              apply as soon as they are picked; the text fields above apply with "Show results". */}
          <FiltersPanel
            state={discovery}
            onChange={applyChanges}
            onClearAll={() => {
              clearAllFilters();
              setQ("");
              setServiceText("");
              setSelectedCity(null);
            }}
            activeCount={totalFilterCount}
            location={{
              nearMe: nearMeActive,
              radiusKm: activeRadiusKm,
              locating,
              onRadius: selectRadius,
              onNearMe: (on) => (on ? handleNearMe() : clearNearMe()),
            }}
          />
          <div className={styles.filterSheetFooter}>
            <Button type="submit" variant="primary">
              Show results
            </Button>
          </div>
        </form>
      </div>

      {styleName && (
        <aside className={styles.styleNotice}>
          <span aria-hidden="true">✦</span>
          <p>
            Your <strong>{styleName}</strong> inspiration is ready. Choose a shop and we’ll carry it
            into booking.
          </p>
        </aside>
      )}

      <div className={`${styles.discoveryLayout} ${mapView ? styles.discoveryLayoutMap : ""}`}>
      <section className={styles.results} aria-labelledby="results-heading" aria-live="polite">
        {(activeService || ((activePriceMin !== null || activePriceMax !== null) && !comparedService)) && (
          <div className={styles.activeChips} aria-label="Other active filters">
            {activeService && (
              <button type="button" className={styles.activeChip} onClick={() => applyChanges({ service: null })}>
                Category: {activeServiceCategory?.label ?? activeService} <span aria-hidden="true">×</span>
                <span className={styles.srOnlyText}> (remove)</span>
              </button>
            )}
            {(activePriceMin !== null || activePriceMax !== null) && !comparedService && (
              <button type="button" className={styles.activeChip} onClick={() => applyChanges({ priceMin: null, priceMax: null })}>
                {formatPriceFilterLabel(activePriceMin, activePriceMax)}{activeService ? "" : " (any service)"} <span aria-hidden="true">×</span>
                <span className={styles.srOnlyText}> (remove)</span>
              </button>
            )}
          </div>
        )}
        {appliedBounds && (
          <div className={styles.activeChips} aria-label="Map area">
            <button type="button" className={styles.activeChip} onClick={clearArea}>
              Searching the map area <span aria-hidden="true">×</span>
              <span className={styles.srOnlyText}> (remove)</span>
            </button>
          </div>
        )}
        <div className={styles.resultsHeading}>
          <h2 id="results-heading" className={styles.resultsTitle}>
            {loading
              ? "Finding salons…"
              : error
                ? "Salons unavailable"
                : (
                  <>
                    {results.length}{hasMore ? "+" : ""} {results.length === 1 ? "salon" : "salons"} found
                    {comparedService && <> for <span className={styles.heroAccent}>{comparedService.label}</span></>}
                  </>
                )}
          </h2>
          <div className={styles.resultsTools}>
            <SortControl state={discovery} onChange={selectSort} />
            {enableMap && (
              <div className={styles.viewToggle} role="group" aria-label="List or map">
                <button type="button" aria-pressed={!mapView} onClick={() => setLayout("list")}>☰ List View</button>
                <button type="button" aria-pressed={mapView} onClick={() => setLayout("map")}>⌖ Map View</button>
              </div>
            )}
            {comparedService && (
              <div className={styles.viewToggle} role="group" aria-label="Result view">
                <button type="button" aria-pressed={view === "cards"} onClick={() => applyChanges({ view: null })}>Cards</button>
                <button type="button" aria-pressed={view === "compare"} onClick={() => applyChanges({ view: "compare" })}>Compare prices</button>
              </div>
            )}
          </div>
        </div>

        {loading && (
          <div className={styles.grid} aria-label="Loading shops" aria-busy="true">
            {[0, 1, 2].map((item) => (
              <div className={styles.skeleton} key={item} aria-hidden="true">
                <span />
                <i />
                <i />
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className={styles.stateCard} role="alert">
            <span className={styles.stateIcon} aria-hidden="true">!</span>
            <h2>Search hit a snag</h2>
            <p>{error}</p>
            <Button type="button" variant="secondary" onClick={() => setRetryKey((key) => key + 1)}>
              Try again
            </Button>
          </div>
        )}

        {!loading && favoritesGate === "signin" && (
          <div className={styles.stateCard}>
            <span className={styles.stateIcon} aria-hidden="true">♡</span>
            <h2>Sign in to see your favorite salons</h2>
            <p>Your saved salons are kept in your customer account.</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => router.push(`/login?next=${encodeURIComponent(`${basePath}?${searchParams.toString()}`)}`)}
            >
              Sign in
            </Button>
          </div>
        )}
        {!loading && favoritesGate === "empty" && (
          <div className={styles.stateCard}>
            <span className={styles.stateIcon} aria-hidden="true">♡</span>
            <h2>No favorite salons yet</h2>
            <p>Tap the heart on any salon to save it, then come back here to compare them.</p>
            <Button type="button" variant="secondary" onClick={() => applyChanges({ favorites: null })}>
              Show all salons
            </Button>
          </div>
        )}

        {!loading && !error && !favoritesGate && results.length === 0 && (
          <div className={styles.stateCard}>
            <span className={styles.stateIcon} aria-hidden="true">⌖</span>
            <h2>No shops match that search yet</h2>
            <p>
              {comparedService && (discovery.priceMin !== null || discovery.priceMax !== null)
                ? `No salon's ${comparedService.label.toLowerCase()} is priced in that range. Try widening the price range.`
                : comparedService
                  ? `No salon here lists ${comparedService.label.toLowerCase()} yet. Try another service or clear the filters.`
                  : "Try a nearby city, a broader service, or clear one of your search terms."}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setQ("");
                setSelectedCity(null);
                router.push(basePath);
              }}
            >
              Clear search
            </Button>
          </div>
        )}

        {!loading && !error && results.length > 0 && view === "compare" && comparedService && (
          <CompareTable salons={shownResults} serviceLabel={comparedService.label} />
        )}
        {!loading && !error && results.length > 0 && view === "cards" && (
          <div className={styles.cardList}>
            {shownResults.map((salon) =>
              mapView ? (
                <div
                  key={salon.id}
                  id={`result-${salon.id}`}
                  className={`${styles.mapResult} ${selectedId === salon.id ? styles.mapResultSelected : ""}`}
                  onClickCapture={() => selectFromList(salon.id)}
                  onFocusCapture={() => selectFromList(salon.id)}
                >
                  <MapPreviewCard salon={salon} />
                </div>
              ) : (
                <SalonResultCard key={salon.id} salon={salon} styleName={styleName} />
              ),
            )}
          </div>
        )}
        {!loading && !error && (nearMeActive || viewer) && results.length > 0 && results.every((salon) => salon.lat === null || salon.lng === null) && (
          <p className={styles.availabilityNote}>These shops have not set their map location yet, so distance cannot be shown.</p>
        )}
        {!loading && !error && results.length > 0 && <p className={styles.availabilityNote}>Real availability appears when you book.{nearMeActive || viewer ? " Distances are straight-line from your location, not driving distance." : ""}</p>}
      </section>
      {mapView && (
        <aside className={styles.mapColumn} aria-label="Map">
          <SalonMap
            salons={error ? [] : results}
            selectedId={selectedId}
            onSelect={setSelectedId}
            origin={origin}
            appliedBounds={appliedBounds}
            onSearchArea={searchArea}
            loading={loading}
          />
          {selectedSalon && (
            <div className={styles.mapPreview} role="dialog" aria-label={`${selectedSalon.name} details`}>
              <button type="button" className={styles.mapPreviewClose} onClick={() => setSelectedId(null)} aria-label="Close salon details">×</button>
              <MapPreviewCard salon={selectedSalon} />
            </div>
          )}
        </aside>
      )}
      </div>
    </main>
  );
}
