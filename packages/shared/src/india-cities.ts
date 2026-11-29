/**
 * Offline Indian city list + PIN-code helpers for city pickers (FastQue Work's student signup).
 *
 * Everything here is bundled and pure: no network. The PIN -> city answer normally comes from the
 * existing backend lookup (GET cities/pincode/:pin); `citiesForPinLookup` turns that answer into
 * cities from this list, and `offlinePinCities` is a small, deliberately conservative fallback for
 * when the lookup is unavailable (it only knows large metros' PIN prefixes).
 */

export interface IndianCity {
  name: string;
  state: string;
}

export interface IndianCityMatch {
  city: IndianCity;
  /** The old/alternate name that matched, when the query matched an alias rather than the name. */
  matchedAlias: string | null;
}

const BY_STATE: Record<string, string[]> = {
  "Andhra Pradesh": ["Visakhapatnam", "Vijayawada", "Guntur", "Nellore", "Kurnool", "Rajahmundry", "Kakinada", "Tirupati", "Anantapur", "Kadapa", "Eluru", "Ongole", "Vizianagaram", "Srikakulam", "Machilipatnam", "Chittoor", "Amaravati"],
  "Arunachal Pradesh": ["Itanagar"],
  Assam: ["Guwahati", "Silchar", "Dibrugarh", "Jorhat", "Nagaon", "Tezpur", "Tinsukia"],
  Bihar: ["Patna", "Gaya", "Bhagalpur", "Muzaffarpur", "Darbhanga", "Purnia", "Arrah", "Begusarai", "Katihar", "Bihar Sharif", "Chapra", "Hajipur"],
  Chhattisgarh: ["Raipur", "Bhilai", "Bilaspur", "Korba", "Durg", "Rajnandgaon", "Raigarh", "Jagdalpur"],
  Goa: ["Panaji", "Margao", "Vasco da Gama", "Mapusa"],
  Gujarat: ["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Bhavnagar", "Jamnagar", "Gandhinagar", "Junagadh", "Anand", "Nadiad", "Navsari", "Morbi", "Mehsana", "Bharuch", "Vapi", "Gandhidham", "Bhuj", "Porbandar", "Surendranagar", "Valsad"],
  Haryana: ["Gurugram", "Faridabad", "Panipat", "Ambala", "Yamunanagar", "Rohtak", "Hisar", "Karnal", "Sonipat", "Panchkula", "Bhiwani", "Sirsa", "Bahadurgarh", "Jind", "Kurukshetra", "Rewari", "Palwal"],
  "Himachal Pradesh": ["Shimla", "Dharamshala", "Solan", "Mandi", "Kullu", "Manali"],
  Jharkhand: ["Ranchi", "Jamshedpur", "Dhanbad", "Bokaro", "Deoghar", "Hazaribagh", "Giridih"],
  Karnataka: ["Bengaluru", "Mysuru", "Mangaluru", "Hubballi", "Dharwad", "Belagavi", "Kalaburagi", "Davanagere", "Ballari", "Vijayapura", "Shivamogga", "Tumakuru", "Udupi", "Manipal", "Raichur", "Bidar", "Hassan"],
  Kerala: ["Thiruvananthapuram", "Kochi", "Kozhikode", "Thrissur", "Kollam", "Kannur", "Alappuzha", "Palakkad", "Kottayam", "Malappuram"],
  "Madhya Pradesh": ["Indore", "Bhopal", "Jabalpur", "Gwalior", "Ujjain", "Sagar", "Dewas", "Satna", "Ratlam", "Rewa", "Katni", "Singrauli", "Burhanpur", "Khandwa", "Chhindwara"],
  Maharashtra: ["Mumbai", "Pune", "Nagpur", "Thane", "Navi Mumbai", "Pimpri-Chinchwad", "Nashik", "Aurangabad", "Solapur", "Kalyan", "Vasai-Virar", "Mira-Bhayandar", "Bhiwandi", "Ulhasnagar", "Panvel", "Kolhapur", "Amravati", "Sangli", "Jalgaon", "Akola", "Latur", "Dhule", "Ahmednagar", "Chandrapur", "Parbhani", "Nanded", "Satara", "Ratnagiri", "Wardha", "Lonavala"],
  Manipur: ["Imphal"],
  Meghalaya: ["Shillong"],
  Mizoram: ["Aizawl"],
  Nagaland: ["Kohima", "Dimapur"],
  Odisha: ["Bhubaneswar", "Cuttack", "Rourkela", "Berhampur", "Sambalpur", "Puri", "Balasore", "Jharsuguda", "Baripada"],
  Punjab: ["Ludhiana", "Amritsar", "Jalandhar", "Patiala", "Bathinda", "Mohali", "Zirakpur", "Hoshiarpur", "Pathankot", "Moga", "Phagwara", "Firozpur", "Kapurthala"],
  Rajasthan: ["Jaipur", "Jodhpur", "Kota", "Bikaner", "Ajmer", "Udaipur", "Bhilwara", "Alwar", "Bharatpur", "Sikar", "Pali", "Sri Ganganagar", "Tonk", "Chittorgarh", "Bhiwadi", "Neemrana"],
  Sikkim: ["Gangtok"],
  "Tamil Nadu": ["Chennai", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem", "Tirunelveli", "Tiruppur", "Vellore", "Erode", "Thoothukudi", "Thanjavur", "Dindigul", "Hosur", "Nagercoil", "Kanchipuram", "Kumbakonam", "Karur", "Cuddalore", "Ooty"],
  Telangana: ["Hyderabad", "Secunderabad", "Warangal", "Nizamabad", "Karimnagar", "Khammam", "Ramagundam", "Mahbubnagar", "Nalgonda", "Siddipet"],
  Tripura: ["Agartala"],
  "Uttar Pradesh": ["Lucknow", "Kanpur", "Ghaziabad", "Noida", "Greater Noida", "Agra", "Meerut", "Varanasi", "Prayagraj", "Bareilly", "Aligarh", "Moradabad", "Saharanpur", "Gorakhpur", "Firozabad", "Jhansi", "Muzaffarnagar", "Mathura", "Vrindavan", "Ayodhya", "Rampur", "Shahjahanpur", "Hapur", "Modinagar", "Etawah", "Mirzapur", "Bulandshahr", "Sambhal", "Amroha", "Fatehpur", "Rae Bareli", "Sultanpur", "Unnao", "Jaunpur", "Lakhimpur", "Hardoi", "Basti", "Azamgarh", "Ballia", "Deoria"],
  Uttarakhand: ["Dehradun", "Haridwar", "Roorkee", "Haldwani", "Rudrapur", "Kashipur", "Rishikesh", "Nainital", "Mussoorie"],
  "West Bengal": ["Kolkata", "Howrah", "Bidhannagar", "Durgapur", "Asansol", "Siliguri", "Bardhaman", "Malda", "Kharagpur", "Haldia", "Baharampur", "Krishnanagar", "Darjeeling"],
  Delhi: ["Delhi", "New Delhi"],
  Chandigarh: ["Chandigarh"],
  Puducherry: ["Puducherry"],
  "Jammu and Kashmir": ["Srinagar", "Jammu"],
  Ladakh: ["Leh"],
  "Andaman and Nicobar Islands": ["Port Blair"],
  "Dadra and Nagar Haveli and Daman and Diu": ["Daman", "Silvassa"],
  Lakshadweep: ["Kavaratti"],
};

export const INDIAN_CITIES: readonly IndianCity[] = Object.entries(BY_STATE).flatMap(([state, names]) =>
  names.map((name) => ({ name, state })),
);

/** Old or alternate spellings people still type -> the name in INDIAN_CITIES. */
const ALIASES: Record<string, string> = {
  Bangalore: "Bengaluru",
  Gurgaon: "Gurugram",
  Bombay: "Mumbai",
  Madras: "Chennai",
  Calcutta: "Kolkata",
  Allahabad: "Prayagraj",
  Trivandrum: "Thiruvananthapuram",
  Cochin: "Kochi",
  Ernakulam: "Kochi",
  Calicut: "Kozhikode",
  Poona: "Pune",
  Baroda: "Vadodara",
  Mysore: "Mysuru",
  Mangalore: "Mangaluru",
  Hubli: "Hubballi",
  Belgaum: "Belagavi",
  Gulbarga: "Kalaburagi",
  Bellary: "Ballari",
  Bijapur: "Vijayapura",
  Shimoga: "Shivamogga",
  Tumkur: "Tumakuru",
  Pondicherry: "Puducherry",
  Banaras: "Varanasi",
  Benares: "Varanasi",
  Kashi: "Varanasi",
  Vizag: "Visakhapatnam",
  Trichy: "Tiruchirappalli",
  Tuticorin: "Thoothukudi",
  Tanjore: "Thanjavur",
  Faizabad: "Ayodhya",
  "Chhatrapati Sambhajinagar": "Aurangabad",
  "Bokaro Steel City": "Bokaro",
  "Salt Lake": "Bidhannagar",
  "English Bazar": "Malda",
  Burdwan: "Bardhaman",
  Pimpri: "Pimpri-Chinchwad",
  "SAS Nagar": "Mohali",
  Udhagamandalam: "Ooty",
  Rajamahendravaram: "Rajahmundry",
  Brahmapur: "Berhampur",
};

/** India Post district names that are not themselves a city name -> the cities they cover. */
const DISTRICTS: Record<string, string[]> = {
  "Gautam Buddha Nagar": ["Noida", "Greater Noida"],
  "Bengaluru Urban": ["Bengaluru"],
  "Bangalore Urban": ["Bengaluru"],
  "Bengaluru Rural": ["Bengaluru"],
  "Mumbai Suburban": ["Mumbai"],
  "Rangareddy": ["Hyderabad"],
  "Ranga Reddy": ["Hyderabad"],
  "Medchal Malkajgiri": ["Hyderabad", "Secunderabad"],
  "Kanpur Nagar": ["Kanpur"],
  "Khordha": ["Bhubaneswar"],
  "Khurda": ["Bhubaneswar"],
  "Kamrup Metropolitan": ["Guwahati"],
  "Kamrup Metro": ["Guwahati"],
  "Sahibzada Ajit Singh Nagar": ["Mohali"],
  "S.A.S. Nagar": ["Mohali"],
  "Dakshina Kannada": ["Mangaluru"],
  "North Goa": ["Panaji", "Mapusa"],
  "South Goa": ["Margao", "Vasco da Gama"],
  "Pune City": ["Pune"],
  "Nilgiris": ["Ooty"],
  "The Nilgiris": ["Ooty"],
  "East Singhbhum": ["Jamshedpur"],
  "Purba Bardhaman": ["Bardhaman"],
  "Paschim Bardhaman": ["Durgapur", "Asansol"],
};

/**
 * Small offline fallback: PIN prefixes that belong to one metro (or a short list of neighbouring
 * cities). Longest prefix wins. Only used when the PIN lookup service is unavailable, and kept to
 * prefixes that are unambiguous — anything not listed simply gives no suggestion.
 */
const PIN_PREFIXES: Record<string, string[]> = {
  "110": ["Delhi", "New Delhi"],
  "1220": ["Gurugram"],
  "1210": ["Faridabad"],
  "2010": ["Ghaziabad"],
  "2013": ["Noida", "Greater Noida"],
  "160": ["Chandigarh", "Mohali"],
  "141": ["Ludhiana"],
  "1430": ["Amritsar"],
  "1440": ["Jalandhar"],
  "4000": ["Mumbai"],
  "4001": ["Mumbai"],
  "4006": ["Thane"],
  "4007": ["Navi Mumbai"],
  "411": ["Pune"],
  "440": ["Nagpur"],
  "422": ["Nashik"],
  "560": ["Bengaluru"],
  "570": ["Mysuru"],
  "575": ["Mangaluru"],
  "600": ["Chennai"],
  "641": ["Coimbatore"],
  "625": ["Madurai"],
  "700": ["Kolkata"],
  "500": ["Hyderabad", "Secunderabad"],
  "530": ["Visakhapatnam"],
  "520": ["Vijayawada"],
  "380": ["Ahmedabad"],
  "395": ["Surat"],
  "390": ["Vadodara"],
  "360": ["Rajkot"],
  "302": ["Jaipur"],
  "342": ["Jodhpur"],
  "313": ["Udaipur"],
  "226": ["Lucknow"],
  "208": ["Kanpur"],
  "221": ["Varanasi"],
  "282": ["Agra"],
  "250": ["Meerut"],
  "211": ["Prayagraj"],
  "452": ["Indore"],
  "462": ["Bhopal"],
  "482": ["Jabalpur"],
  "800": ["Patna"],
  "751": ["Bhubaneswar"],
  "753": ["Cuttack"],
  "781": ["Guwahati"],
  "834": ["Ranchi"],
  "831": ["Jamshedpur"],
  "492": ["Raipur"],
  "248": ["Dehradun"],
  "682": ["Kochi"],
  "695": ["Thiruvananthapuram"],
  "673": ["Kozhikode"],
};

/** Lower-case and drop everything but letters/digits, so "greater noida", "Greater-Noida" and "GreaterNoida" are equal. */
export function normalizeCityText(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
}

const CITY_BY_KEY = new Map<string, IndianCity>(INDIAN_CITIES.map((c) => [normalizeCityText(c.name), c]));
const ALIASES_BY_CITY = new Map<string, string[]>();
for (const [alias, name] of Object.entries(ALIASES)) {
  ALIASES_BY_CITY.set(name, [...(ALIASES_BY_CITY.get(name) ?? []), alias]);
}

/** Large metros win ties, so "ban" lists Bengaluru (Bangalore) before Varanasi (Banaras). */
const METROS = new Set(["Delhi", "Mumbai", "Bengaluru", "Hyderabad", "Chennai", "Kolkata", "Pune", "Ahmedabad", "Noida", "Gurugram", "Jaipur", "Lucknow"]);
const metroRank = (c: IndianCity) => (METROS.has(c.name) ? 0 : 1);

/** The minimum query (after normalising) worth showing suggestions for. */
export const CITY_QUERY_MIN_LENGTH = 2;

/**
 * Cities matching what the user typed: names starting with the query first, then old names
 * starting with it ("bang" -> Bengaluru), then a word inside the name starting with it
 * ("noida" -> Greater Noida after Noida), then anything containing it. Case and spaces are ignored.
 */
export function searchIndianCities(query: string, limit = 8): IndianCityMatch[] {
  const q = normalizeCityText(query);
  if (q.length < CITY_QUERY_MIN_LENGTH) return [];
  const ranked: Array<{ match: IndianCityMatch; rank: number }> = [];
  for (const city of INDIAN_CITIES) {
    const name = normalizeCityText(city.name);
    const nameWords = city.name.toLowerCase().split(/[\s-]+/).map(normalizeCityText);
    const aliases = ALIASES_BY_CITY.get(city.name) ?? [];
    const aliasHit = (test: (a: string) => boolean) => aliases.find((a) => test(normalizeCityText(a))) ?? null;
    let rank = -1;
    let matchedAlias: string | null = null;
    if (name.startsWith(q)) rank = 0;
    else if ((matchedAlias = aliasHit((a) => a.startsWith(q)))) rank = 1;
    else if (nameWords.some((w) => w.startsWith(q))) rank = 2;
    else if (name.includes(q)) rank = 3;
    else if ((matchedAlias = aliasHit((a) => a.includes(q)))) rank = 4;
    if (rank >= 0) ranked.push({ match: { city, matchedAlias: rank === 1 || rank === 4 ? matchedAlias : null }, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || metroRank(a.match.city) - metroRank(b.match.city) || a.match.city.name.length - b.match.city.name.length || a.match.city.name.localeCompare(b.match.city.name));
  return ranked.slice(0, limit).map((r) => r.match);
}

/** The listed city this text names exactly (or by an old name), ignoring case and spaces; null otherwise. */
export function findIndianCity(text: string): IndianCity | null {
  const key = normalizeCityText(text);
  if (!key) return null;
  const direct = CITY_BY_KEY.get(key);
  if (direct) return direct;
  const alias = Object.keys(ALIASES).find((a) => normalizeCityText(a) === key);
  return alias ? (CITY_BY_KEY.get(normalizeCityText(ALIASES[alias])) ?? null) : null;
}

/** A 6-digit Indian PIN code (India Post PINs never start with 0). */
export function isValidIndianPin(pin: string): boolean {
  return /^[1-9]\d{5}$/.test(pin);
}

function uniqueCities(names: Array<string | null | undefined>): IndianCity[] {
  const out: IndianCity[] = [];
  for (const n of names) {
    const city = n ? findIndianCity(n) : null;
    if (city && !out.includes(city)) out.push(city);
  }
  return out;
}

function sameState(a: string, b: string): boolean {
  return normalizeCityText(a) === normalizeCityText(b);
}

/**
 * Cities from this list that a PIN lookup answer points at: the matched FastQue city, the district
 * (directly or via DISTRICTS) and any post-office area named like a listed city. Cities outside
 * the PIN's state are dropped so a same-named area elsewhere never shows up.
 */
export function citiesForPinLookup(found: {
  district: string;
  state: string;
  areas?: string[];
  cityName?: string | null;
}): IndianCity[] {
  const districtCities = Object.entries(DISTRICTS).find(([d]) => normalizeCityText(d) === normalizeCityText(found.district))?.[1] ?? [];
  // India Post lists Delhi PINs under districts such as "South West Delhi".
  const delhi = sameState(found.state, "Delhi") ? ["Delhi"] : [];
  const all = uniqueCities([found.cityName, ...districtCities, found.district, ...delhi, ...(found.areas ?? [])]);
  return found.state ? all.filter((c) => sameState(c.state, found.state)) : all;
}

/** Offline guess from the PIN's prefix (see PIN_PREFIXES); [] when the prefix is not one we know. */
export function offlinePinCities(pin: string): IndianCity[] {
  if (!isValidIndianPin(pin)) return [];
  for (let len = 4; len >= 3; len -= 1) {
    const hit = PIN_PREFIXES[pin.slice(0, len)];
    if (hit) return uniqueCities(hit);
  }
  return [];
}

/** True when the typed city is one of the PIN's cities (by name or old name). */
export function cityMatchesPin(cityText: string, pinCities: readonly IndianCity[]): boolean {
  const city = findIndianCity(cityText);
  return !!city && pinCities.includes(city);
}
