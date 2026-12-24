"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AUTH_PATHS } from "@barbercue/shared";
import { apiFetch } from "../api";
import { useAuth } from "../auth-context";
import type { SiteLanguage } from "./translate";

/**
 * One language for the whole website. Signed in: the account's saved language (the same one the app and
 * the notifications use). Signed out: the last choice made in this browser. Otherwise English.
 * A choice made while signed out is saved to the account after the next sign-in.
 */
const KEY = "fq-language";
const UNSAVED = "fq-language-unsaved";
const OLD_HOME_KEY = "fq-home-lang"; // Home Services had its own English/Hindi choice before
const listeners = new Set<() => void>();
const memory = new Map<string, string | null>();

function read(key: string): SiteLanguage | null {
  let value = memory.get(key) ?? null;
  try {
    value = window.localStorage.getItem(key) ?? value;
    if (!value && key === KEY && window.localStorage.getItem(OLD_HOME_KEY) === '"hi"') value = "HI";
  } catch {
    /* private window: remembered for this page only */
  }
  return value === "EN" || value === "HI" || value === "HINGLISH" ? value : null;
}
function write(key: string, value: SiteLanguage | null) {
  memory.set(key, value);
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    /* see read() */
  }
  listeners.forEach((l) => l());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useSiteLanguage(): { language: SiteLanguage; choose: (language: SiteLanguage) => void } {
  const { user } = useAuth();
  const chosen = useSyncExternalStore(subscribe, () => read(KEY), () => null);
  const unsaved = useSyncExternalStore(subscribe, () => read(UNSAVED), () => null);
  const account = user?.preferredLanguage as SiteLanguage | undefined;
  const choose = useCallback((language: SiteLanguage) => {
    write(UNSAVED, language);
    write(KEY, language);
  }, []);
  return { language: (account ? (unsaved ?? account) : chosen) ?? "EN", choose };
}

/** Keeps the account and this browser in step. Mounted once, in the root layout. */
export function useSaveSiteLanguage() {
  const { user, refreshMe } = useAuth();
  const unsaved = useSyncExternalStore(subscribe, () => read(UNSAVED), () => null);
  const account = user?.preferredLanguage as SiteLanguage | undefined;
  useEffect(() => {
    if (!account) return;
    if (!unsaved || unsaved === account) {
      if (unsaved) write(UNSAVED, null);
      if (read(KEY) !== account) write(KEY, account);
      return;
    }
    // On failure the page keeps the chosen language; saving is tried again on the next visit.
    apiFetch(`auth/${AUTH_PATHS.language}`, { method: "PATCH", body: JSON.stringify({ language: unsaved }) })
      .then(refreshMe)
      .catch(() => {});
  }, [account, unsaved, refreshMe]);
}
