import { SERVICE_CATALOG, type ServiceCatalogItem } from './service-catalog';
import { normalizeServiceText } from './service-name-matching';

/**
 * FastQue's standard service durations, used when a salon's rate card does not print one.
 *
 * Source: SERVICE_CATALOG (service-catalog.ts) `defaultDurationMinutes`, the same defaults owners
 * see when they add services from a pack. Nothing new is invented here: an estimate is either one
 * catalog service's default, or the average of a small set of catalog services that the name
 * clearly belongs to (e.g. any "... facial" averages the catalog facials). A name that matches
 * nothing gets no estimate (null), and the reviewer enters the duration.
 *
 * Every estimate is labelled "Estimated" in the admin UI and never replaces a printed duration.
 */
export interface ServiceDurationEstimate {
  minutes: number;
  /** Human-readable source, e.g. "Gold Facial (FastQue default)". */
  basis: string;
}

export type DurationGender = 'MEN' | 'WOMEN' | 'UNISEX' | null | undefined;

const GENDER_WORDS = new Set([
  'gents', 'gent', 'men', 'mens', 'man', 'male', 'boys', 'boy',
  'ladies', 'lady', 'women', 'womens', 'woman', 'female', 'girls', 'girl',
  'unisex', 's',
]);

function words(text: string): string[] {
  return normalizeServiceText(text)
    .split(' ')
    .filter((w) => w && !GENDER_WORDS.has(w))
    .map((w) => (w.length > 3 && /[a-rt-z]s$/.test(w) ? w.slice(0, -1) : w));
}

function key(text: string): string {
  return words(text).join(' ');
}

/** The gender a catalog NAME states ("Gents …", "Ladies …", "Women's …"), else null. */
function catalogGender(item: ServiceCatalogItem): 'MEN' | 'WOMEN' | null {
  if (item.id.startsWith('gents-') || /\bmen'?s\b/i.test(item.name)) return 'MEN';
  if (item.id.startsWith('ladies-') || /\bwomen'?s\b/i.test(item.name)) return 'WOMEN';
  return null;
}

const MEN_WORDS = /\b(gents?|men'?s?|male|boys?)\b/i;
const WOMEN_WORDS = /\b(ladies|lady|women'?s?|female|girls?)\b/i;

/** The gender the rate card states, else the one its name states ("Ladies Pedicure"). */
function genderOf(name: string, gender: DurationGender): DurationGender {
  if (gender === 'MEN' || gender === 'WOMEN') return gender;
  const men = MEN_WORDS.test(name);
  const women = WOMEN_WORDS.test(name);
  return men && !women ? 'MEN' : women && !men ? 'WOMEN' : null;
}

/** Rounded to 5 minutes, the step the booking calendar uses. */
function round5(n: number): number {
  return Math.max(5, Math.round(n / 5) * 5);
}

function average(items: readonly ServiceCatalogItem[]): number {
  return round5(items.reduce((sum, i) => sum + i.defaultDurationMinutes, 0) / items.length);
}

/** Catalog items sharing one base name ("Gents Pedicure" + "Ladies Pedicure" -> "pedicure"). */
const BY_BASE = new Map<string, ServiceCatalogItem[]>();
for (const item of SERVICE_CATALOG) {
  const base = key(item.name);
  if (!base) continue;
  BY_BASE.set(base, [...(BY_BASE.get(base) ?? []), item]);
}
// Longest names first, so "spa pedicure" wins over "pedicure" inside "Luxury Spa Pedicure".
const BASES = [...BY_BASE.keys()].sort((a, b) => b.length - a.length);

/** Generic words that mean "some service of this family"; the family's catalog average is used. */
const FAMILIES: ReadonlyArray<{ word: string; label: string; ids: (item: ServiceCatalogItem) => boolean }> = [
  { word: 'haircut', label: 'haircuts', ids: (i) => /haircut|fade|buzz-cut|crew-cut/.test(i.id) && !i.id.includes('beard') },
  { word: 'hair cut', label: 'haircuts', ids: (i) => /haircut|fade|buzz-cut|crew-cut/.test(i.id) && !i.id.includes('beard') },
  { word: 'cutting', label: 'haircuts', ids: (i) => /haircut|fade|buzz-cut|crew-cut/.test(i.id) && !i.id.includes('beard') },
  { word: 'facial', label: 'facials', ids: (i) => i.id.endsWith('-facial') },
  { word: 'cleanup', label: 'clean-ups', ids: (i) => i.id.endsWith('-cleanup') },
  { word: 'clean up', label: 'clean-ups', ids: (i) => i.id.endsWith('-cleanup') },
  { word: 'threading', label: 'threading', ids: (i) => i.category === 'Threading' },
  { word: 'wax', label: 'waxing', ids: (i) => i.category === 'Waxing' },
  { word: 'manicure', label: 'manicures', ids: (i) => i.id.endsWith('manicure') },
  { word: 'pedicure', label: 'pedicures', ids: (i) => i.id.endsWith('pedicure') },
  { word: 'colour', label: 'hair colour', ids: (i) => i.category === 'Hair Colour' && !i.id.includes('beard') },
  { word: 'color', label: 'hair colour', ids: (i) => i.category === 'Hair Colour' && !i.id.includes('beard') },
  { word: 'hair spa', label: 'hair spa', ids: (i) => i.id.endsWith('hair-spa') },
  { word: 'massage', label: 'massages', ids: (i) => i.id.includes('massage') },
  { word: 'shave', label: 'shaves', ids: (i) => /shave/.test(i.id) && i.id !== 'head-shave' },
  { word: 'beard', label: 'beard services', ids: (i) => i.category === 'Beard & Shaving' && i.id.includes('beard') },
  { word: 'makeup', label: 'makeup', ids: (i) => i.category === 'Makeup & Occasion' },
  { word: 'make up', label: 'makeup', ids: (i) => i.category === 'Makeup & Occasion' },
  { word: 'bleach', label: 'bleach', ids: (i) => i.id.endsWith('-bleach') },
];

/** Same-gender items first, then neutral ones; never only items named for the other gender. */
function pick(items: readonly ServiceCatalogItem[], gender: DurationGender): readonly ServiceCatalogItem[] {
  if (gender !== 'MEN' && gender !== 'WOMEN') {
    // Unknown gender: neutral items, or a Gents/Ladies pair averaged. A name that exists only for
    // one gender ("Women's Haircut") is not used for an unspecified "Haircut".
    const neutral = items.filter((i) => catalogGender(i) === null);
    if (neutral.length) return neutral;
    const genders = new Set(items.map(catalogGender));
    return genders.size > 1 ? items : [];
  }
  const same = items.filter((i) => catalogGender(i) === gender);
  if (same.length) return same;
  return items.filter((i) => catalogGender(i) === null);
}

function baseLabel(item: ServiceCatalogItem): string {
  return item.name.replace(/^(Gents|Ladies) /, '');
}

/**
 * Estimated duration for a rate-card service from FastQue's standard defaults, or null when the
 * name matches no catalog service. Order: exact catalog name, then the longest catalog name the
 * service contains ("Gold Facial with Massage" -> Gold Facial), then a family average ("Party
 * Facial" -> average of the catalog facials).
 */
export function estimateServiceDuration(
  serviceName: string,
  gender?: DurationGender,
  variant?: string | null,
): ServiceDurationEstimate | null {
  const g = genderOf(`${serviceName} ${variant ?? ''}`, gender);
  const full = key([serviceName, variant ?? ''].join(' '));
  const name = key(serviceName);
  if (!name) return null;
  const candidates = full === name ? [name] : [full, name];
  for (const candidate of candidates) {
    const exact = BY_BASE.get(candidate);
    const items = exact ? pick(exact, g) : [];
    if (items.length) {
      return { minutes: average(items), basis: `${items.length === 1 ? items[0].name : baseLabel(items[0])} (FastQue default)` };
    }
  }
  for (const candidate of candidates) {
    const padded = ` ${candidate} `;
    for (const base of BASES) {
      if (base.length < 5 || !padded.includes(` ${base} `)) continue;
      const items = pick(BY_BASE.get(base)!, g);
      if (items.length) {
        return { minutes: average(items), basis: `${items.length === 1 ? items[0].name : baseLabel(items[0])} (FastQue default)` };
      }
    }
  }
  const padded = ` ${full} `;
  for (const family of FAMILIES) {
    if (!padded.includes(` ${family.word}`)) continue;
    const items = pick(SERVICE_CATALOG.filter(family.ids), g);
    if (items.length) return { minutes: average(items), basis: `average of FastQue ${family.label} defaults` };
  }
  return null;
}
