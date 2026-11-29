import {
  INDIAN_CITIES,
  cityMatchesPin,
  citiesForPinLookup,
  findIndianCity,
  isValidIndianPin,
  normalizeCityText,
  offlinePinCities,
  searchIndianCities,
} from '../india-cities';

const names = (list: Array<{ name: string }>) => list.map((c) => c.name);
const searchNames = (q: string, limit?: number) => searchIndianCities(q, limit).map((m) => m.city.name);

describe('india-cities list', () => {
  it('has no duplicate city names', () => {
    const keys = INDIAN_CITIES.map((c) => normalizeCityText(c.name));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('searchIndianCities', () => {
  it('needs at least two letters', () => {
    expect(searchIndianCities('')).toEqual([]);
    expect(searchIndianCities(' n ')).toEqual([]);
  });

  it('puts prefix matches before word and contains matches', () => {
    expect(searchNames('noi')).toEqual(['Noida', 'Greater Noida']);
    const pur = searchNames('pur', 50);
    expect(pur[0]).toBe('Puri');
    expect(pur).toContain('Kanpur');
    expect(pur.indexOf('Puri')).toBeLessThan(pur.indexOf('Kanpur'));
  });

  it('ignores case and spaces', () => {
    expect(searchNames('GREATERNOIDA')).toEqual(['Greater Noida']);
    expect(searchNames('greater  noi')).toEqual(['Greater Noida']);
    expect(searchNames('navi mum')).toEqual(['Navi Mumbai']);
  });

  it('finds a city by its old name and says which alias matched', () => {
    const [first] = searchIndianCities('bangal');
    expect(first.city.name).toBe('Bengaluru');
    expect(first.matchedAlias).toBe('Bangalore');
    expect(searchNames('gurg')).toEqual(['Gurugram']);
    // Two old names start with "ban" (Bangalore, Banaras): the metro comes first.
    expect(searchNames('ban').slice(0, 2)).toEqual(['Bengaluru', 'Varanasi']);
  });

  it('respects the limit', () => {
    expect(searchIndianCities('an', 3)).toHaveLength(3);
  });
});

describe('findIndianCity', () => {
  it('matches exact names and aliases only', () => {
    expect(findIndianCity(' greater noida ')?.name).toBe('Greater Noida');
    expect(findIndianCity('Bombay')).toEqual({ name: 'Mumbai', state: 'Maharashtra' });
    expect(findIndianCity('Greater')).toBeNull();
    expect(findIndianCity('')).toBeNull();
  });
});

describe('PIN helpers', () => {
  it('validates 6-digit PINs that do not start with 0', () => {
    expect(isValidIndianPin('560034')).toBe(true);
    expect(isValidIndianPin('060034')).toBe(false);
    expect(isValidIndianPin('56003')).toBe(false);
    expect(isValidIndianPin('56003a')).toBe(false);
  });

  it('maps a lookup answer to listed cities in the same state', () => {
    expect(names(citiesForPinLookup({ district: 'Gautam Buddha Nagar', state: 'Uttar Pradesh', areas: ['Knowledge Park', 'Kasna'] }))).toEqual([
      'Noida',
      'Greater Noida',
    ]);
    expect(names(citiesForPinLookup({ district: 'Bengaluru Urban', state: 'Karnataka', areas: ['Koramangala'], cityName: 'Bangalore' }))).toEqual([
      'Bengaluru',
    ]);
    expect(names(citiesForPinLookup({ district: 'South West Delhi', state: 'Delhi', areas: ['Dwarka Sector 6'] }))).toEqual(['Delhi']);
    // "Aurangabad" exists in Bihar too: a Bihar PIN must not suggest the Maharashtra city.
    expect(citiesForPinLookup({ district: 'Aurangabad', state: 'Bihar' })).toEqual([]);
    expect(citiesForPinLookup({ district: 'Nowhere', state: 'Kerala', areas: [] })).toEqual([]);
  });

  it('falls back to known metro PIN prefixes offline', () => {
    expect(names(offlinePinCities('560034'))).toEqual(['Bengaluru']);
    expect(names(offlinePinCities('201310'))).toEqual(['Noida', 'Greater Noida']);
    expect(names(offlinePinCities('400703'))).toEqual(['Navi Mumbai']);
    expect(names(offlinePinCities('400050'))).toEqual(['Mumbai']);
    expect(offlinePinCities('799001')).toEqual([]);
    expect(offlinePinCities('12345')).toEqual([]);
  });

  it('checks a typed city against the PIN cities', () => {
    const pinCities = offlinePinCities('560001');
    expect(cityMatchesPin('bangalore', pinCities)).toBe(true);
    expect(cityMatchesPin('Mysuru', pinCities)).toBe(false);
    expect(cityMatchesPin('', pinCities)).toBe(false);
  });
});
