"use client";

import { useEffect, useRef, useState } from "react";
import type { SiteLanguage } from "../../lib/site-language/translate";
import { useSiteLanguage } from "../../lib/site-language/use-site-language";
import styles from "../theme/theme-switcher.module.css";

const OPTIONS: Array<{ id: SiteLanguage; label: string; short: string }> = [
  { id: "EN", label: "English", short: "EN" },
  { id: "HI", label: "हिन्दी", short: "हिं" },
  { id: "HINGLISH", label: "Hinglish", short: "Hi" },
];

/** English / Hindi / Hinglish for the whole website, next to the light/dark button. */
export function LanguageSwitcher() {
  const { language, choose } = useSiteLanguage();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={styles.root} ref={rootRef} translate="no">
      {open && (
        <div className={styles.menu} role="radiogroup" aria-label="Language">
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={language === o.id}
              className={`${styles.option} ${language === o.id ? styles.optionOn : ""}`}
              onClick={() => {
                choose(o.id);
                setOpen(false);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className={styles.toggle}
        style={{ fontSize: "0.82rem", fontWeight: 700 }}
        aria-expanded={open}
        aria-label="Language / भाषा"
        title="Language / भाषा"
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">{OPTIONS.find((o) => o.id === language)!.short}</span>
      </button>
    </div>
  );
}
