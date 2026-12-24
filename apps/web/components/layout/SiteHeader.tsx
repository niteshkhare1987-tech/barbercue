"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DISCOVERY_PATHS } from "@barbercue/shared";
import type { SalonWorkplaceDto } from "@barbercue/shared";
import { useAuth } from "../../lib/auth-context";
import { talentLinksEnabled } from "../../lib/dashboard-flags";
import { useFavorites } from "../../lib/favorites";
import { apiFetch } from "../../lib/api";
import {
  isWorkspaceUser,
  workspaceLandingPath,
  workspaceNavigationLabel,
} from "../../lib/workspace-route";
import { isCustomerActivityType } from "@barbercue/shared";
import { BrandLockup } from "../ui/BrandLockup";
import { NotificationBell } from "./NotificationBell";
import { LanguageSwitcher } from "../language/LanguageSwitcher";
import { ThemeSwitcher } from "../theme/ThemeSwitcher";
import { CloseIcon, LocationIcon, MenuIcon } from "../landing/icons";
import styles from "../landing/landing.module.css";

const SALON_SCOPED_PATH = /^\/dashboard\/salons\/([^/]+)(\/.*)?$/;
// The owner/staff shell (components/owner/OwnerShell) and the admin shell supply their own header.
const OWNER_SHELL_PATH = /^\/dashboard\/(salons\/[^/]+|admin)(\/.*)?$/;
// The customer area renders its own app top bar (DashboardShell); see HideOnOwnerShell.
const CUSTOMER_SHELL_PATH = /^\/account(\/.*)?$/;

const HOME_LINKS = [
  { href: "/search", label: "Explore Salons" },
  { href: "/#services", label: "Services" },
  { href: "/offers", label: "Offers" },
  ...(talentLinksEnabled() ? [{ href: "/talent", label: "Jobs" }] : []),
  { href: "/careers", label: "Opportunities" },
  { href: "/#for-shops", label: "For Businesses" },
];

const PRIMARY_LINKS: ReadonlyArray<{
  href: string;
  label: string;
  aboutOnly?: boolean;
}> = [
  { href: "/search", label: "Find Salons" },
  { href: "/#book-or-queue", label: "How It Works" },
  { href: "/#services", label: "Services" },
  { href: "/offers", label: "Offers" },
  ...(talentLinksEnabled() ? [{ href: "/talent", label: "Jobs" }] : []),
  { href: "/#for-shops", label: "For Salon Owners" },
  { href: "/about-us", label: "About Us", aboutOnly: true },
];

/** Signed-in customers: a heart linking to their saved salons, with how many they have saved. */
function FavoritesLink() {
  const { savedIds, isCustomer, loaded } = useFavorites();
  if (!isCustomer) return null;
  const count = loaded ? savedIds.size : 0;
  return (
    <Link
      href="/account/favorites"
      className={styles.headerFavorites}
      aria-label={count > 0 ? `Favorite salons (${count})` : "Favorite salons"}
    >
      <span aria-hidden="true">♡</span>
      {count > 0 && <span className={styles.headerFavoritesCount}>{count}</span>}
    </Link>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const isHome = pathname === "/";
  const links: typeof PRIMARY_LINKS = isHome ? HOME_LINKS : PRIMARY_LINKS;
  const { user, status } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileNavId = useId();
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const [workplaces, setWorkplaces] = useState<SalonWorkplaceDto[] | null>(null);

  const authenticatedUser = status === "authenticated" ? user : null;
  const workspaceUser =
    authenticatedUser && isWorkspaceUser(authenticatedUser) ? authenticatedUser : null;

  const salonMatch = pathname.match(SALON_SCOPED_PATH);
  const currentSalonId = salonMatch?.[1] ?? null;
  const restOfSalonPath = salonMatch?.[2] ?? "";

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  // Owner (9 Dec): the spacer under the fixed header was a fixed 152px while the header is often
  // shorter (e.g. 122px), leaving an empty strip above the hero. Publish the real header height
  // as --site-header-h so the spacer and the landing hero follow it exactly.
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--site-header-h", `${Math.round(el.getBoundingClientRect().height)}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--site-header-h");
    };
  }, [isHome]);

  useEffect(() => {
    if (!currentSalonId) {
      setWorkplaces(null);
      return;
    }
    let cancelled = false;
    apiFetch<SalonWorkplaceDto[]>(`${DISCOVERY_PATHS.salons}/${DISCOVERY_PATHS.workplaces}`)
      .then((list) => {
        if (!cancelled) setWorkplaces(list);
      })
      .catch(() => {
        if (!cancelled) setWorkplaces([]);
      });
    return () => {
      cancelled = true;
    };
  }, [currentSalonId]);

  const ownedShops = useMemo(
    () => (workplaces ?? []).filter((workplace) => workplace.isOwner),
    [workplaces],
  );
  const showShopSwitcher = currentSalonId !== null && ownedShops.length > 1;

  const workspaceHref = authenticatedUser
    ? workspaceLandingPath(authenticatedUser)
    : "/login";
  const workspaceLabel = authenticatedUser
    ? workspaceNavigationLabel(authenticatedUser)
    : "Sign In";
  const showListShop = !workspaceUser;

  // Inside the owner/staff dashboard the shell renders its own header (after all hooks above ran).
  if (OWNER_SHELL_PATH.test(pathname) || CUSTOMER_SHELL_PATH.test(pathname)) return null;

  const closeMobileMenu = () => setMobileOpen(false);

  // Disclosure pattern: Escape from the toggle or any menu item closes the menu and puts focus back
  // on the toggle, so keyboard users are not left inside a menu that has disappeared.
  function handleMobileNavKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Escape" || !mobileOpen) return;
    event.preventDefault();
    setMobileOpen(false);
    menuToggleRef.current?.focus();
  }

  function ShopSwitcher({ mobile = false }: { mobile?: boolean }) {
    if (!showShopSwitcher) return null;
    return (
      <select
        aria-label="Switch shop"
        value={currentSalonId ?? ""}
        onChange={(event) =>
          router.push(`/dashboard/salons/${event.target.value}${restOfSalonPath}`)
        }
        className={mobile ? styles.siteShopSwitcherMobile : styles.siteShopSwitcher}
      >
        {ownedShops.map((shop) => (
          <option key={shop.id} value={shop.id}>
            {shop.name}
          </option>
        ))}
      </select>
    );
  }

  return (
    <>
      <header ref={headerRef} className={styles.landingHeader} data-home={isHome || undefined}>
        <div className={styles.utilityBar} hidden={isHome}>
          <div className={styles.utilityInner}>
            <div className={styles.utilityLeft}>
              <span className={styles.locationChip}>
                <LocationIcon className={styles.locationIcon} />
                India
              </span>
              <span className={styles.utilityTagline}>
                Good Looks<span className={styles.utilityDot} aria-hidden="true" />Less Waiting
              </span>
            </div>

            <div className={styles.utilityRight}>
              {/* Company and audience links live in the footer's Customers / Shops / FastQue columns. */}
              <Link href="/dashboard/register-shop">Partner With Us</Link>
              <ShopSwitcher />
              <LanguageSwitcher />
              <ThemeSwitcher />
              <span className={styles.utilityDivider} aria-hidden="true" />
              <div className={styles.utilityAuth}>
                <Link href={workspaceHref} className={styles.utilityLink}>
                  {authenticatedUser ? workspaceLabel : "Login"}
                </Link>
                {!authenticatedUser && (
                  <Link href="/login" className={styles.utilityCta}>
                    Sign Up
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className={styles.mainNavBar}>
          <div className={styles.headerInner}>
            <Link href="/" className={styles.wordmark} aria-label="FastQue home">
              <BrandLockup transparent headerArtwork />
            </Link>

            <nav className={styles.headerNav} aria-label="Primary">
              {links.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className={
                    (link.href === "/search" && pathname === "/search") ||
                    (link.href === "/offers" && pathname === "/offers") ||
                    (link.href === "/about-us" && pathname === "/about-us")
                      ? styles.headerNavActive
                      : link.aboutOnly
                        ? styles.headerNavAbout
                        : undefined
                  }
                >
                  {link.label}
                </Link>
              ))}
            </nav>

            {/* The homepage hides the utility bar, which holds this button at laptop widths elsewhere. */}
            {isHome && (
              <div className={styles.homeLanguage}>
                <LanguageSwitcher />
              </div>
            )}

            <div className={styles.headerWideRow}>
              <ShopSwitcher />
              <FavoritesLink />
              {isHome && <Link href="#landing-location" className={styles.headerSignIn}>Location</Link>}
              {authenticatedUser && <NotificationBell onlyTypes={isCustomerActivityType} />}
              <LanguageSwitcher />
              <ThemeSwitcher />
              <Link href={workspaceHref} className={styles.headerSignIn}>
                {workspaceLabel}
              </Link>
              {showListShop && !isHome && (
                <Link href="/dashboard/register-shop" className={styles.headerCta}>
                  List Your Shop
                </Link>
              )}
            </div>

            {/* Owner (16 Dec): public pages show only the person's customer notifications, never admin or shop ones. */}
            <div className={styles.siteMobileBell}>
              {authenticatedUser && <NotificationBell onlyTypes={isCustomerActivityType} />}
              <LanguageSwitcher />
              <ThemeSwitcher />
            </div>

            <div className={styles.mobileNavHost} onKeyDown={handleMobileNavKeyDown}>
              <button
                ref={menuToggleRef}
                type="button"
                className={styles.menuToggle}
                aria-label={mobileOpen ? "Close menu" : "Open menu"}
                aria-expanded={mobileOpen}
                aria-controls={mobileNavId}
                onClick={() => setMobileOpen((open) => !open)}
              >
                {mobileOpen ? <CloseIcon /> : <MenuIcon />}
              </button>

              {mobileOpen && (
                <nav id={mobileNavId} className={styles.mobileNav} aria-label="Mobile">
                  {links.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={styles.mobileNavLink}
                      onClick={closeMobileMenu}
                    >
                      {link.label}
                    </Link>
                  ))}
                  <Link href="/employee/login" className={styles.mobileNavLink} onClick={closeMobileMenu}>
                    Employee Login
                  </Link>
                  <Link href="/contact-us" className={styles.mobileNavLink} onClick={closeMobileMenu}>
                    Contact Us
                  </Link>
                  <ShopSwitcher mobile />
                  <div className={styles.mobileNavDivider} aria-hidden="true" />
                  <Link
                    href={workspaceHref}
                    className={styles.mobileNavLink}
                    onClick={closeMobileMenu}
                  >
                    {workspaceLabel}
                  </Link>
                  {showListShop && !isHome && (
                    <Link
                      href="/dashboard/register-shop"
                      className={styles.mobileNavCta}
                      onClick={closeMobileMenu}
                    >
                      List your shop
                    </Link>
                  )}
                </nav>
              )}
            </div>
          </div>
        </div>
      </header>
      <div className={styles.siteHeaderSpacer} data-home={isHome || undefined} aria-hidden="true" />
    </>
  );
}
