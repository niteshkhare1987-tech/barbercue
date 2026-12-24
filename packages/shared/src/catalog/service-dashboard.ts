// Service-selection dashboard (booking page, live queue and the customer "Services" tab).
//
// Everything here is derived from a salon's own service rows. A Service has a name, free-text
// category/subcategory, price and duration; it has no gender column and no photo. So:
// - the parent category is worked out from the name first (owners file the same service under many
//   different headings: "Gents", "Ladies Services", "Hair Care & Treatments"), then from the category;
// - the audience is read from the words the salon itself used ("Gents Haircut", "Women's Hair"),
//   then from a salon type the owner CONFIRMED. Anything unlabelled is Unisex, never a guess.
import {
  normalizeServiceText,
  resolveServiceNameGroup,
  searchSalonServices,
  serviceSpellingKey,
} from './service-name-matching';

// ---------- Parent categories ----------

export const SERVICE_PARENT_CATEGORIES = [
  { id: 'hair', label: 'Hair' },
  { id: 'beard', label: 'Beard & Shave' },
  { id: 'skin', label: 'Facial & Skin' },
  { id: 'waxing', label: 'Waxing & Threading' },
  { id: 'nails', label: 'Hands, Feet & Nails' },
  { id: 'makeup', label: 'Makeup & Bridal' },
  { id: 'massage', label: 'Massage & Spa' },
  { id: 'packages', label: 'Packages' },
  { id: 'other', label: 'Other' },
] as const;

export type ServiceParentId = (typeof SERVICE_PARENT_CATEGORIES)[number]['id'];

export const serviceParentLabel = (id: ServiceParentId): string =>
  SERVICE_PARENT_CATEGORIES.find((c) => c.id === id)?.label ?? 'Other';

// First match wins, so specific treatments come before the broad words they contain ("hair spa" is
// Hair, "head shave" is Hair, "full face threading" is Threading, "nail cut" is Nails).
// Matched against normalizeServiceText(): lower case, punctuation as spaces.
const PARENT_RULES: ReadonlyArray<{ parent: ServiceParentId; test: RegExp }> = [
  { parent: 'packages', test: /\b(packages?|pkg|combos?|bundles?)\b/ },
  { parent: 'waxing', test: /\b(wax|waxing|waxed|threading|hair removal|katori)\b/ },
  { parent: 'nails', test: /\b(manicure|pedicure|mani|pedi|nails?|gel polish|cuticles?)\b/ },
  { parent: 'massage', test: /\b(massages?|malish|champi|reflexology)\b/ },
  { parent: 'hair', test: /\b(hair ?cuts?|hair spa|head shave|hairdos?|hair ?styl\w*)\b/ },
  { parent: 'beard', test: /\b(beard|shave|shaving|moustache|mustache|dadhi)\b/ },
  { parent: 'makeup', test: /\b(make ?up|bridal|bride|groom|saree|draping|mehe?ndi design)\b/ },
  {
    parent: 'hair',
    test: /\b(hair|haircutting|cutting|fade|buzz|crew cut|scalp|dandruff|keratin|smooth?ening|smoothing|rebonding|straighten\w*|balayage|ombre|highlights?|lowlights?|global colou?r|root touch|henna|blow ?dry|shampoo|conditioning|fringe|bangs|curls?|curling|perming|botox|nano ?plast\w*)\b/,
  },
  {
    parent: 'skin',
    test: /\b(facials?|clean ?up|bleach|d ?tan|detan|de tan|skin|glow|peel|hydra\w*|face (massage|polish|pack|mask|scrub|wash))\b/,
  },
  {
    parent: 'waxing',
    test: /\b(eye ?brows?|upper ?lips?|chin|forehead|side ?(face|locks?)|full face|under ?arms?|(half|full) (arms?|legs?|hands?)|bikini|brazilian)\b/,
  },
  { parent: 'skin', test: /\b(face|beauty)\b/ },
  { parent: 'massage', test: /\b(spa|body|steam|sauna|aroma\w*|scrub|polish(ing)?)\b/ },
];

// Names the rules miss (Hindi, Hinglish, small typos) through the smart-search groups.
const GROUP_PARENT: Readonly<Record<string, ServiceParentId>> = {
  haircut: 'hair', 'hair-color': 'hair', 'hair-spa': 'hair', 'hair-wash': 'hair',
  'hair-straightening': 'hair', smoothening: 'hair', rebonding: 'hair', keratin: 'hair',
  shave: 'beard', 'beard-trim': 'beard', 'moustache-trim': 'beard',
  'head-massage': 'massage', 'face-massage': 'massage',
  facial: 'skin', 'face-bleach': 'skin', cleanup: 'skin', detan: 'skin',
  threading: 'waxing', waxing: 'waxing', manicure: 'nails', pedicure: 'nails', makeup: 'makeup',
};

function parentFromText(text: string | null | undefined): ServiceParentId | null {
  const value = normalizeServiceText(text ?? '');
  if (!value) return null;
  const rule = PARENT_RULES.find(({ test }) => test.test(value));
  if (rule) return rule.parent;
  const group = resolveServiceNameGroup(value);
  return (group && GROUP_PARENT[group.id]) ?? null;
}

const SUBCATEGORY_RULES: Readonly<
  Partial<Record<ServiceParentId, ReadonlyArray<{ label: string; test: RegExp }>>>
> = {
  hair: [
    { label: 'Hair Spa & Care', test: /\b(spa|shampoo|wash|conditioning)\b/ },
    { label: 'Treatments', test: /\b(keratin|smooth\w*|rebonding|straighten\w*|botox|nano ?plast\w*|dandruff|scalp|hair ?fall|treatments?|perming)\b/ },
    { label: 'Hair Colour', test: /\b(colou?rs?|colou?ring|highlights?|lowlights?|balayage|ombre|root touch|henna|mehe?ndi|dye)\b/ },
    { label: 'Haircut', test: /\b(cuts?|haircuts?|cutting|haircutting|trim|fade|buzz|crew|fringe|bangs|shave)\b/ },
    { label: 'Styling', test: /\b(styl\w*|blow ?dry|iron\w*|curl\w*|hairdos?|setting)\b/ },
  ],
  beard: [
    { label: 'Beard', test: /\bbeard\b/ },
    { label: 'Shave', test: /\b(shave|shaving)\b/ },
    { label: 'Moustache', test: /\bm(o)?ustache\b/ },
  ],
  skin: [
    { label: 'Facial', test: /\bfacials?\b/ },
    { label: 'Cleanup', test: /\bclean ?up\b/ },
    { label: 'Bleach & Detan', test: /\b(bleach|d ?tan|detan|de tan)\b/ },
  ],
  waxing: [
    { label: 'Waxing', test: /\b(wax\w*|katori|bikini|brazilian|under ?arms?|arms?|legs?|hands?)\b/ },
    { label: 'Threading', test: /\b(threading|eye ?brows?|upper ?lips?|chin|forehead|side ?(face|locks?)|full face)\b/ },
  ],
  nails: [
    { label: 'Manicure', test: /\bmani(cure)?\b/ },
    { label: 'Pedicure', test: /\bpedi(cure)?\b/ },
    { label: 'Nail Care', test: /./ },
  ],
  makeup: [
    { label: 'Bridal', test: /\b(bridal|bride|groom|engagement)\b/ },
    { label: 'Makeup', test: /\bmake ?up\b/ },
  ],
  massage: [
    { label: 'Massage', test: /\b(massages?|malish|champi|reflexology)\b/ },
    { label: 'Body Care', test: /./ },
  ],
};

export interface ClassifiableService {
  name: string;
  category?: string | null;
  subcategory?: string | null;
}

const cleanLabel = (text: string | null | undefined): string => (text ?? '').trim().replace(/\s+/g, ' ');

/** Which parent category a salon's service belongs to, and the subcategory shown under it. */
export function classifyService(service: ClassifiableService): { parent: ServiceParentId; subcategory: string } {
  const parent =
    parentFromText(service.name) ??
    parentFromText(service.subcategory) ??
    parentFromText(service.category) ??
    'other';
  // The salon's own subcategory wins; then the kind of treatment; then the salon's own category.
  const own = cleanLabel(service.subcategory);
  if (own) return { parent, subcategory: own };
  const name = normalizeServiceText(service.name);
  const derived = SUBCATEGORY_RULES[parent]?.find(({ test }) => test.test(name))?.label;
  if (derived) return { parent, subcategory: derived };
  if (parent === 'other' && cleanLabel(service.category)) return { parent, subcategory: cleanLabel(service.category) };
  return { parent, subcategory: `Other ${parent === 'other' ? 'services' : serviceParentLabel(parent).toLowerCase()}` };
}

// ---------- Audience ----------

export const SERVICE_GENDERS = ['MEN', 'WOMEN', 'UNISEX', 'KIDS'] as const;
export type ServiceGender = (typeof SERVICE_GENDERS)[number];
export const SERVICE_GENDER_LABELS: Readonly<Record<ServiceGender, string>> = {
  MEN: 'Men',
  WOMEN: 'Women',
  UNISEX: 'Unisex',
  KIDS: 'Kids',
};

const KIDS_WORDS = /\b(kids?|child(ren)?|baby|babies|boys?|girls?|toddlers?)\b/;
const MEN_WORDS = /\b(gents?|mens?|man|males?)\b/;
const WOMEN_WORDS = /\b(ladies|lady|womens?|woman|females?)\b/;
const MEN_ONLY_SERVICES = /\b(beard|shave|shaving|moustache|mustache|groom)\b/;
const WOMEN_ONLY_SERVICES = /\b(bridal|bride|saree)\b/;

function statedGender(text: string | null | undefined): ServiceGender | null {
  const value = normalizeServiceText(text ?? '');
  if (!value) return null;
  const men = MEN_WORDS.test(value);
  const women = WOMEN_WORDS.test(value);
  if (men && women) return 'UNISEX';
  if (KIDS_WORDS.test(value)) return 'KIDS';
  if (/\bunisex\b/.test(value)) return 'UNISEX';
  return men ? 'MEN' : women ? 'WOMEN' : null;
}

/**
 * Who a service is for, from what the salon wrote (name, then subcategory, then category), then from
 * services that are only ever one audience (beard, bridal), then from a salon type its owner has
 * confirmed. `salonType` must only be passed when salonTypeConfirmed is true.
 */
export function inferServiceGender(
  service: ClassifiableService,
  salonType?: 'GENTS' | 'LADIES' | 'UNISEX' | null,
): ServiceGender {
  const stated =
    statedGender(service.name) ?? statedGender(service.subcategory) ?? statedGender(service.category);
  if (stated) return stated;
  const name = normalizeServiceText(service.name);
  if (WOMEN_ONLY_SERVICES.test(name)) return 'WOMEN';
  if (MEN_ONLY_SERVICES.test(name)) return 'MEN';
  return salonType === 'GENTS' ? 'MEN' : salonType === 'LADIES' ? 'WOMEN' : 'UNISEX';
}

/** A Men/Women choice also shows Unisex services, the same rule as the salon-type search filter. */
export function genderFilterMatches(filter: ServiceGender | null, gender: ServiceGender): boolean {
  if (!filter || filter === gender) return true;
  return (filter === 'MEN' || filter === 'WOMEN') && gender === 'UNISEX';
}

// ---------- The same service across salons ----------

const AUDIENCE_WORDS = /^(gents?|mens?|man|males?|ladies|lady|womens?|woman|females?|unisex|kids?|child|children|boys?|girls?|for|s)$/;

/**
 * Key that is equal when two salons list the same service for the same audience: "Gents Hair Cut" and
 * "Haircut (Men)" are both "MEN:haircut". Distinct styles ("Skin Fade") keep their own key.
 */
export function serviceConceptKey(name: string, gender: ServiceGender): string {
  const words = normalizeServiceText(name).split(' ').filter((word) => !AUDIENCE_WORDS.test(word));
  return `${gender}:${serviceSpellingKey(words.join(' ') || name)}`;
}

/** Whether a salon's service (by concept key) can stand in for the one the customer picked. */
export function conceptMatches(selectedKey: string, offeredKey: string): boolean {
  const split = (key: string) => [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  const [selectedGender, selectedService] = split(selectedKey);
  const [offeredGender, offeredService] = split(offeredKey);
  if (selectedService !== offeredService) return false;
  if (selectedGender === offeredGender) return true;
  // Unlabelled services suit everyone; children's services never stand in for adults' or vice versa.
  if (selectedGender === 'KIDS' || offeredGender === 'KIDS') return false;
  return selectedGender === 'UNISEX' || offeredGender === 'UNISEX';
}

// ---------- Filtering, counting and sorting ----------

export interface DashboardServiceInput extends ClassifiableService {
  id: string;
  durationMinutes: number;
  price: number;
  /** Set for a service listed by several salons: `price`/`durationMinutes` are then the lowest. */
  priceMax?: number;
  durationMax?: number;
  salonCount?: number;
  /** Already known (cross-salon catalogue); otherwise inferred. */
  gender?: ServiceGender;
}

export interface DashboardEntry<T extends DashboardServiceInput = DashboardServiceInput> extends ClassifiableService {
  service: T;
  parent: ServiceParentId;
  subcategory: string;
  gender: ServiceGender;
}

export function toDashboardEntries<T extends DashboardServiceInput>(
  services: readonly T[],
  salonType?: 'GENTS' | 'LADIES' | 'UNISEX' | null,
): DashboardEntry<T>[] {
  return services.map((service) => {
    const { parent, subcategory } = classifyService(service);
    return {
      service,
      parent,
      subcategory,
      gender: service.gender ?? inferServiceGender(service, salonType),
      name: service.name,
      // What smart search reads as "category": the salon's own words plus the parent's name.
      category: [service.category, serviceParentLabel(parent)].filter(Boolean).join(' '),
    };
  });
}

/** An inclusive range; null means open-ended. */
export interface ServiceRange {
  id: string;
  min: number | null;
  max: number | null;
}

export interface DashboardFilters {
  query: string;
  gender: ServiceGender | null;
  parent: ServiceParentId | null;
  subcategory: string | null;
  price: ServiceRange | null;
  duration: ServiceRange | null;
}

export const EMPTY_DASHBOARD_FILTERS: DashboardFilters = {
  query: '', gender: null, parent: null, subcategory: null, price: null, duration: null,
};

const inRange = (low: number, high: number, range: ServiceRange | null): boolean =>
  !range || ((range.max === null || low <= range.max) && (range.min === null || high >= range.min));

export interface DashboardView<T extends DashboardServiceInput> {
  /** Everything the filters allow, best search match first (menu order without a search). */
  shown: DashboardEntry<T>[];
  /** Counts per parent and per "parent/subcategory" with every OTHER filter applied. */
  total: number;
  parents: Array<{ id: ServiceParentId; label: string; count: number }>;
  subcategories: Array<{ label: string; count: number }>;
}

/** Applies search and filters, and counts each category so a tile never promises more than it shows. */
export function viewDashboard<T extends DashboardServiceInput>(
  entries: readonly DashboardEntry<T>[],
  filters: DashboardFilters,
): DashboardView<T> {
  const matched = searchSalonServices(entries, filters.query).filter(
    (e) =>
      genderFilterMatches(filters.gender, e.gender) &&
      inRange(e.service.price, e.service.priceMax ?? e.service.price, filters.price) &&
      inRange(e.service.durationMinutes, e.service.durationMax ?? e.service.durationMinutes, filters.duration),
  );
  const present = new Set(entries.map((e) => e.parent));
  const parents = SERVICE_PARENT_CATEGORIES.filter((c) => present.has(c.id)).map((c) => ({
    id: c.id,
    label: c.label,
    count: matched.filter((e) => e.parent === c.id).length,
  }));
  const inParent = filters.parent ? matched.filter((e) => e.parent === filters.parent) : matched;
  const labels = new Map<string, { label: string; count: number }>();
  if (filters.parent) {
    for (const e of entries) {
      if (e.parent === filters.parent && !labels.has(subcategoryKey(e.subcategory)))
        labels.set(subcategoryKey(e.subcategory), { label: e.subcategory, count: 0 });
    }
    for (const e of inParent) labels.get(subcategoryKey(e.subcategory))!.count += 1;
  }
  const wanted = filters.parent && filters.subcategory ? subcategoryKey(filters.subcategory) : null;
  return {
    shown: wanted === null ? inParent : inParent.filter((e) => subcategoryKey(e.subcategory) === wanted),
    total: matched.length,
    parents,
    subcategories: [...labels.values()].sort((a, b) => a.label.localeCompare(b.label)),
  };
}

const subcategoryKey = (label: string): string => normalizeServiceText(label);

export const SERVICE_SORTS = ['recommended', 'popularity', 'price-asc', 'price-desc', 'duration-asc', 'duration-desc'] as const;
export type ServiceSort = (typeof SERVICE_SORTS)[number];

/** Stable sort; `popularIds` is most-booked first and services without history keep their order. */
export function sortDashboard<T extends DashboardServiceInput>(
  entries: readonly DashboardEntry<T>[],
  sort: ServiceSort,
  popularIds: readonly string[] = [],
): DashboardEntry<T>[] {
  const rank = new Map(popularIds.map((id, index) => [id, index]));
  const popularity = (e: DashboardEntry<T>) => rank.get(e.service.id) ?? popularIds.length;
  const compare: Record<ServiceSort, (a: DashboardEntry<T>, b: DashboardEntry<T>) => number> = {
    recommended: () => 0,
    popularity: (a, b) => popularity(a) - popularity(b),
    'price-asc': (a, b) => a.service.price - b.service.price,
    'price-desc': (a, b) => b.service.price - a.service.price,
    'duration-asc': (a, b) => a.service.durationMinutes - b.service.durationMinutes,
    'duration-desc': (a, b) => b.service.durationMinutes - a.service.durationMinutes,
  };
  return [...entries].sort(compare[sort]);
}

const NICE_STEPS = [50, 100, 200, 300, 500, 1000, 1500, 2000, 3000, 5000, 10000, 20000, 50000];

/** Up to four price ranges cut at round numbers so each holds some of THIS list's services. */
export function priceRangesFor(prices: readonly number[]): ServiceRange[] {
  const sorted = [...prices].sort((a, b) => a - b);
  if (sorted.length < 2 || sorted[0] === sorted[sorted.length - 1]) return [];
  const cuts: number[] = [];
  for (const part of [0.25, 0.5, 0.75]) {
    const value = sorted[Math.floor(part * (sorted.length - 1))];
    const cut = NICE_STEPS.find((step) => step >= value);
    if (cut !== undefined && cut < sorted[sorted.length - 1] && !cuts.includes(cut)) cuts.push(cut);
  }
  if (cuts.length === 0) return [];
  // "Up to 500" then "500 and above": a price exactly on a cut belongs to both, never to neither.
  return [null, ...cuts].map((min, i) => ({ id: `${min ?? 0}-${cuts[i] ?? ''}`, min, max: cuts[i] ?? null }));
}

const DURATION_RANGES: readonly ServiceRange[] = [
  { id: '-15', min: null, max: 15 },
  { id: '16-30', min: 16, max: 30 },
  { id: '31-60', min: 31, max: 60 },
  { id: '61-', min: 61, max: null },
];

export function durationRangesFor(minutes: readonly number[]): ServiceRange[] {
  const present = DURATION_RANGES.filter((range) => minutes.some((m) => inRange(m, m, range)));
  return present.length > 1 ? present : [];
}

// ---------- Popularity ----------

/** Real visits counted for "Popular" and Quick Picks: this many days back… */
export const POPULARITY_WINDOW_DAYS = 90;
/** …and only services with at least this many, so one or two bookings never look like a trend. */
export const POPULARITY_MIN_VISITS = 3;
export const POPULARITY_LIMIT = 12;

/** Ids with enough visits, most first (ties by id so the order never flickers). */
export function rankPopular(counts: ReadonlyMap<string, number>): string[] {
  return [...counts]
    .filter(([, visits]) => visits >= POPULARITY_MIN_VISITS)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
    .slice(0, POPULARITY_LIMIT)
    .map(([id]) => id);
}
