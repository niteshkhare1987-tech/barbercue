"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { startPageTranslator } from "../../lib/site-language/page-translator";
import { createTranslator, type Dictionary } from "../../lib/site-language/translate";
import { useSaveSiteLanguage, useSiteLanguage } from "../../lib/site-language/use-site-language";

const HTML_LANG = { EN: "en-IN", HI: "hi-IN", HINGLISH: "hi-Latn-IN" } as const;

/** Shows every page in the chosen language. Nothing is loaded or changed for English. */
export function SiteLanguage() {
  const { language } = useSiteLanguage();
  useSaveSiteLanguage();
  const pathname = usePathname() ?? "/";
  // FastQue staff pages stay in English.
  const wanted = pathname.startsWith("/dashboard/admin") ? "EN" : language;
  const workspace = /^\/(dashboard|employee|work)(\/|$)/.test(pathname);

  useEffect(() => {
    if (wanted === "EN") return undefined;
    let stop: (() => void) | undefined;
    let cancelled = false;
    const parts: Promise<{ default: Dictionary }>[] = [import("../../lib/site-language/hi-site.json")];
    if (workspace) parts.push(import("../../lib/site-language/hi-workspace.json"));
    Promise.all(parts)
      .then((files) => {
        if (cancelled) return;
        document.documentElement.lang = HTML_LANG[wanted];
        stop = startPageTranslator(document.body, createTranslator(files.map((f) => f.default), wanted));
      })
      .catch(() => {
        /* the page stays in English */
      });
    return () => {
      cancelled = true;
      stop?.();
      document.documentElement.lang = HTML_LANG.EN;
    };
  }, [wanted, workspace]);

  return null;
}
