import {
  EMPTY_DASHBOARD_FILTERS,
  classifyService,
  conceptMatches,
  durationRangesFor,
  genderFilterMatches,
  inferServiceGender,
  priceRangesFor,
  rankPopular,
  serviceConceptKey,
  sortDashboard,
  toDashboardEntries,
  viewDashboard,
  type DashboardServiceInput,
} from '../catalog/service-dashboard';
import { SERVICE_CATALOG } from '../catalog/service-catalog';
import { searchSalonServices } from '../catalog/service-name-matching';
import { serviceMatchesQuerySchema, serviceCatalogueQuerySchema } from '../schemas';

const svc = (id: string, name: string, category: string, price: number, durationMinutes: number, subcategory?: string): DashboardServiceInput =>
  ({ id, name, category, price, durationMinutes, subcategory });

const menu = [
  svc('cut-m', 'Gents Haircut', 'Gents', 200, 30),
  svc('cut-w', "Women's Haircut", 'Ladies Services', 600, 45),
  svc('spa', 'Hair Spa', 'Spa / Body Care', 900, 60),
  svc('beard', 'Beard Trim', 'Gents', 120, 15),
  svc('facial', 'Gold Facial', 'Facial & Skin', 1500, 60),
  svc('thread', 'Full Face Threading', 'Threading', 150, 20),
  svc('wax', 'Full Arms Wax', 'Waxing', 400, 30),
  svc('kid', 'Kids Haircut', "Men's Hair & Grooming", 150, 20),
];
const ids = (rows: Array<{ service: { id: string } }>) => rows.map((r) => r.service.id);

describe('classifyService', () => {
  it.each([
    ['Hair Spa', 'Spa / Body Care', 'hair', 'Hair Spa & Care'],
    ['Head Shave', 'Beard & Shaving', 'hair', 'Haircut'],
    ['Haircut + Beard', 'Gents', 'hair', 'Haircut'],
    ['Beard Colour', 'Hair Colour', 'beard', 'Beard'],
    ['Nail Cut & File', 'Hands, Feet & Nails', 'nails', 'Nail Care'],
    ['Full Face Threading', 'Threading', 'waxing', 'Threading'],
    ['Full Arms', 'Waxing', 'waxing', 'Waxing'],
    ['Full Arms Bleach', 'Skin', 'skin', 'Bleach & Detan'],
    ['Champi (Oil Head Massage)', 'Massage', 'massage', 'Massage'],
    ['Body Polish', 'Spa / Body Care', 'massage', 'Body Care'],
    ['Pre Bridal Package', 'Makeup & Occasion', 'packages', 'Other packages'],
    ['Saree Draping', 'Makeup & Occasion', 'makeup', 'Other makeup & bridal'],
    ['Stomach', 'Waxing', 'waxing', 'Other waxing & threading'],
    ['Nanoplasty', 'Chemical Work', 'hair', 'Treatments'],
    ['हेयरकट', '', 'hair', 'Other hair'],
  ])('%s (%s) is %s / %s', (name, category, parent, subcategory) => {
    expect(classifyService({ name, category })).toEqual({ parent, subcategory });
  });

  it("keeps the salon's own subcategory", () => {
    expect(classifyService({ name: 'Gents Haircut', category: 'Hair', subcategory: ' Signature  Cuts ' }).subcategory).toBe('Signature Cuts');
  });

  it('puts what it cannot recognise under Other with the salon category, never in a wrong group', () => {
    expect(classifyService({ name: 'Ear Piercing', category: 'Piercing' })).toEqual({ parent: 'other', subcategory: 'Piercing' });
  });

  it('finds a real category for every service in the FastQue owner catalogue', () => {
    expect(SERVICE_CATALOG.filter((s) => classifyService(s).parent === 'other').map((s) => s.name)).toEqual([]);
  });
});

describe('audience', () => {
  it('uses only what the salon states, else Unisex', () => {
    expect(inferServiceGender({ name: 'Gents Haircut' })).toBe('MEN');
    expect(inferServiceGender({ name: 'Haircut', category: "Women's Hair" })).toBe('WOMEN');
    expect(inferServiceGender({ name: 'Kids Haircut', category: "Men's Hair" })).toBe('KIDS');
    expect(inferServiceGender({ name: 'Facial (Men & Women)' })).toBe('UNISEX');
    expect(inferServiceGender({ name: 'Hair Treatment' })).toBe('UNISEX');
    expect(inferServiceGender({ name: 'Beard Trim' })).toBe('MEN');
    expect(inferServiceGender({ name: 'Haircut' }, 'LADIES')).toBe('WOMEN');
  });

  it('Men and Women choices include Unisex; Unisex and Kids are exact', () => {
    expect(genderFilterMatches('MEN', 'UNISEX')).toBe(true);
    expect(genderFilterMatches('MEN', 'WOMEN')).toBe(false);
    expect(genderFilterMatches('UNISEX', 'MEN')).toBe(false);
    expect(genderFilterMatches('KIDS', 'UNISEX')).toBe(false);
  });
});

describe('viewDashboard', () => {
  const entries = toDashboardEntries(menu);
  const view = (filters = {}) => viewDashboard(entries, { ...EMPTY_DASHBOARD_FILTERS, ...filters });

  it('groups the menu into parent categories with honest counts', () => {
    expect(view().parents.map((p) => [p.id, p.count])).toEqual([['hair', 4], ['beard', 1], ['skin', 1], ['waxing', 2]]);
  });

  it('combines search, gender, subcategory, price and duration', () => {
    expect(ids(view({ query: 'haircut' }).shown)).toEqual(['cut-m', 'cut-w', 'kid']);
    expect(ids(view({ query: 'haircut', gender: 'WOMEN' }).shown)).toEqual(['cut-w']);
    expect(ids(view({ parent: 'waxing', subcategory: 'Threading' }).shown)).toEqual(['thread']);
    expect(ids(view({ price: { id: 'x', min: null, max: 150 } }).shown)).toEqual(['beard', 'thread', 'kid']);
    expect(ids(view({ duration: { id: 'x', min: 31, max: 60 } }).shown)).toEqual(['cut-w', 'spa', 'facial']);
  });

  it('counts follow the other filters, and an emptied category stays visible at 0', () => {
    const men = view({ gender: 'KIDS' });
    expect(men.parents).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'hair', count: 1 }), expect.objectContaining({ id: 'beard', count: 0 })]));
    expect(view({ parent: 'hair' }).subcategories.map((s) => [s.label, s.count])).toEqual([['Hair Spa & Care', 1], ['Haircut', 3]]);
  });

  it('matches a price range against the whole span of a service listed by several salons', () => {
    const rows = toDashboardEntries([{ ...svc('a', 'Facial', '', 300, 30), priceMax: 900 }]);
    expect(viewDashboard(rows, { ...EMPTY_DASHBOARD_FILTERS, price: { id: 'x', min: 500, max: 1000 } }).shown).toHaveLength(1);
    expect(viewDashboard(rows, { ...EMPTY_DASHBOARD_FILTERS, price: { id: 'x', min: 1000, max: null } }).shown).toHaveLength(0);
  });

  it('sorts by popularity, price and duration without disturbing ties', () => {
    expect(ids(sortDashboard(entries, 'popularity', ['wax', 'beard'])).slice(0, 3)).toEqual(['wax', 'beard', 'cut-m']);
    expect(ids(sortDashboard(entries, 'price-asc')).slice(0, 3)).toEqual(['beard', 'thread', 'kid']);
    expect(ids(sortDashboard(entries, 'price-desc'))[0]).toBe('facial');
    expect(ids(sortDashboard(entries, 'duration-asc')).slice(0, 3)).toEqual(['beard', 'thread', 'kid']);
    expect(ids(sortDashboard(entries, 'duration-desc')).slice(0, 2)).toEqual(['spa', 'facial']);
  });
});

describe('typo tolerance outside the known synonym groups', () => {
  const rows = [{ name: 'Balayage' }, { name: 'Haircut' }, { name: 'Saree Draping' }];
  it.each([['balyage', 'Balayage'], ['balayge', 'Balayage'], ['sare drapping', 'Saree Draping']])('%s -> %s', (query, name) => {
    expect(searchSalonServices(rows, query).map((r) => r.name)).toEqual([name]);
  });
  it('still finds nothing for unrelated words', () => {
    expect(searchSalonServices(rows, 'plumber')).toEqual([]);
  });
});

describe('ranges come from the actual menu', () => {
  it('price ranges cover every price and are hidden when they cannot help', () => {
    const prices = menu.map((s) => s.price);
    const ranges = priceRangesFor(prices);
    expect(ranges.length).toBeGreaterThan(1);
    for (const p of prices) expect(ranges.some((r) => (r.min ?? 0) <= p && p <= (r.max ?? Infinity))).toBe(true);
    expect(priceRangesFor([200, 200])).toEqual([]);
    expect(priceRangesFor([])).toEqual([]);
  });
  it('only offers durations that exist', () => {
    expect(durationRangesFor([10, 20]).map((r) => r.id)).toEqual(['-15', '16-30']);
    expect(durationRangesFor([20, 30])).toEqual([]);
  });
});

describe('the same service across salons', () => {
  const key = (name: string, category = '') => serviceConceptKey(name, inferServiceGender({ name, category }));
  it('joins spellings, keeps audiences and distinct styles apart', () => {
    expect(key('Gents Hair Cut')).toBe('MEN:haircut');
    expect(key('Haircut (Men)')).toBe('MEN:haircut');
    expect(key("Women's Haircuts")).toBe('WOMEN:haircut');
    expect(key('Skin Fade')).not.toBe(key('Haircut'));
    expect(key('Gold Facial')).not.toBe(key('Facial'));
  });
  it('an unlabelled service stands in for either adult audience, never for children', () => {
    expect(conceptMatches('MEN:haircut', 'UNISEX:haircut')).toBe(true);
    expect(conceptMatches('UNISEX:haircut', 'WOMEN:haircut')).toBe(true);
    expect(conceptMatches('MEN:haircut', 'WOMEN:haircut')).toBe(false);
    expect(conceptMatches('KIDS:haircut', 'UNISEX:haircut')).toBe(false);
    expect(conceptMatches('MEN:haircut', 'MEN:shave')).toBe(false);
  });
});

it('popularity needs enough real visits', () => {
  expect(rankPopular(new Map([['a', 2], ['b', 3], ['c', 9], ['d', 3]]))).toEqual(['c', 'b', 'd']);
  expect(rankPopular(new Map())).toEqual([]);
});

it('query schemas default to India, de-duplicate and bound the keys', () => {
  expect(serviceCatalogueQuerySchema.parse({})).toEqual({ countryCode: 'IN' });
  expect(serviceMatchesQuerySchema.parse({ keys: 'MEN:haircut, MEN:haircut,UNISEX:facial', countryCode: 'in' })).toEqual({
    countryCode: 'IN', keys: ['MEN:haircut', 'UNISEX:facial'],
  });
  expect(serviceMatchesQuerySchema.safeParse({ keys: '' }).success).toBe(false);
  expect(serviceMatchesQuerySchema.safeParse({ keys: 'haircut' }).success).toBe(false);
  expect(serviceMatchesQuerySchema.safeParse({ keys: Array.from({ length: 11 }, (_, i) => `MEN:s${i}`).join(',') }).success).toBe(false);
});
