import { toHinglish } from "@barbercue/shared";

/**
 * Website wording in Hindi and Hinglish.
 *
 * The pages are written in English. The dictionaries in this folder hold the Hindi sentence for each
 * English one ("{0}" marks a changing part); Hinglish is made from the Hindi by `toHinglish`. A sentence
 * with no entry stays English, so a missing translation can never break or empty a page.
 */
export type SiteLanguage = "EN" | "HI" | "HINGLISH";
export type Dictionary = Record<string, string>;

interface Template {
  literals: string[];
  longest: string;
  pattern: RegExp;
  slots: number[];
  hindi: string;
  weak: boolean;
}

const SLOT = /\{(\d+)\}/g;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const letters = (s: string) => (s.match(/[A-Za-z]/g) ?? []).length;
// Marks and icons around a sentence ("✎ Edit", "Name:", "Loading…") are kept and the words looked up.
const EDGES = /^([^A-Za-z0-9₹{(“"]*)([\s\S]*?)([\s.!…:*→›»✓]*)$/;
const CACHE_LIMIT = 5000;

export function createTranslator(dictionaries: Dictionary[], language: Exclude<SiteLanguage, "EN">) {
  const exact = new Map<string, string>();
  const folded = new Map<string, string>();
  const templates: Template[] = [];
  for (const dictionary of dictionaries) {
    for (const [english, hindi] of Object.entries(dictionary)) {
      if (!SLOT.test(english)) {
        exact.set(english, hindi);
        const key = english.toLowerCase();
        if (!folded.has(key)) folded.set(key, hindi);
      } else {
        const slots: number[] = [];
        const literals = english.split(/\{\d+\}/);
        english.replace(SLOT, (_, n: string) => {
          slots.push(Number(n));
          return "";
        });
        templates.push({
          literals,
          longest: literals.reduce((a, b) => (b.length > a.length ? b : a), ""),
          pattern: new RegExp(`^${literals.map(escape).join("([\\s\\S]*?)")}$`),
          slots,
          hindi,
          // "{0} at {1}" could match a sentence a person typed, so short patterns only take numbers and dates.
          weak: letters(literals.join("")) < (slots.length === 1 ? 4 : 8),
        });
      }
      SLOT.lastIndex = 0;
    }
  }
  templates.sort((a, b) => letters(b.literals.join("")) - letters(a.literals.join("")));

  const direct = (text: string) => exact.get(text) ?? folded.get(text.toLowerCase());

  function lookup(text: string, depth: number): string | undefined {
    const whole = direct(text);
    if (whole !== undefined) return whole;
    const edges = EDGES.exec(text);
    const core = edges?.[2] ?? "";
    if (edges && core && core !== text) {
      const inner = direct(core) ?? direct(`${core}.`)?.replace(/।$/, "") ?? direct(`${core}…`)?.replace(/…$/, "");
      if (inner !== undefined) return edges[1] + inner + edges[3]!.replace(/^\./, /[।.!?]$/.test(inner) ? "" : "।");
    }
    if (depth > 1) return undefined;
    for (const t of templates) {
      if (!text.includes(t.longest)) continue;
      const found = t.pattern.exec(text);
      if (!found) continue;
      const parts = found.slice(1);
      // A part glued to a word is only its ending ("salon{1}" for "salons"), never more of the sentence.
      const glued = parts.map((_, k) => /[A-Za-z]$/.test(t.literals[k]!));
      if (parts.some((p, k) => glued[k] && !/^([a-z]{0,3}$|[^A-Za-z])/.test(p))) continue;
      if (t.weak && !parts.every((p, k) => p === "" || (glued[k] && /^[a-z]+$/.test(p)) || (/\d/.test(p) && p.length <= 24))) continue;
      const bySlot = new Map(t.slots.map((slot, i) => [slot, parts[i]!]));
      return t.hindi.replace(SLOT, (_, n: string) => {
        const part = bySlot.get(Number(n)) ?? "";
        const [, before, value, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(part)!;
        return before + ((value && lookup(value, depth + 1)) ?? value) + after;
      });
    }
    return undefined;
  }

  const cache = new Map<string, string | null>();
  /**
   * The sentence in the chosen language, or null when it has no translation. Outer spaces are kept.
   * `action` is for buttons and links: "Open" there means "open it", elsewhere "the shop is open".
   * Such words have a second entry, "[button] Open".
   */
  return function translate(raw: string, action = false): string | null {
    if (letters(raw) < 2) return null;
    const key = action ? `[button] ${raw}` : raw;
    const seen = cache.get(key);
    if (seen !== undefined) return seen;
    const [, before, , after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)!;
    const text = squash(raw);
    const hindi = (action ? exact.get(`[button] ${text}`) : undefined) ?? lookup(text, 0);
    const result = hindi === undefined ? null : before + (language === "HINGLISH" ? toHinglish(hindi) : hindi) + after;
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, result);
    return result;
  };
}

export type Translate = ReturnType<typeof createTranslator>;
