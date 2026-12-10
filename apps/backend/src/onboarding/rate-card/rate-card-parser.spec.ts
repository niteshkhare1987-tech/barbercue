import {
  RATE_CARD_RESPONSE_SCHEMA,
  RateCardParseError,
  amountsIn,
  minutesFromText,
  parseRateCardJson,
  reconcilePrice,
} from './rate-card-parser';

const card = (items: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ isRateCard: true, businessType: 'SALON', items, ...extra });

const item = (over: Record<string, unknown>) => ({
  service: 'Haircut',
  variant: null,
  category: 'Hair',
  gender: null,
  isSalonOrSpaService: true,
  priceKind: 'FIXED',
  priceText: '₹300',
  priceMin: 300,
  priceMax: null,
  durationText: null,
  durationMinutes: null,
  ...over,
});

function only(text: string) {
  const parsed = parseRateCardJson(text);
  if (parsed.kind !== 'RATE_CARD') throw new Error(`expected a rate card, got ${parsed.kind}`);
  return parsed;
}

describe('amountsIn', () => {
  it('reads Indian grouping, rupee marks, "/-" and k', () => {
    expect(amountsIn('₹1,200')).toEqual([1200]);
    expect(amountsIn('Rs. 1,20,000/-')).toEqual([120000]);
    expect(amountsIn('1.5k')).toEqual([1500]);
    expect(amountsIn('500 - 800')).toEqual([500, 800]);
    expect(amountsIn('On consultation')).toEqual([]);
  });
});

describe('prices', () => {
  it('keeps an exact fixed price', () => {
    const [row] = only(card([item({ priceText: 'Rs 450/-', priceMin: 450 })])).items;
    expect(row).toMatchObject({ priceKind: 'FIXED', priceMin: 450, priceMax: null, priceText: 'Rs 450/-' });
  });

  it('keeps a range as min and max, from the printed text', () => {
    const [row] = only(card([item({ priceKind: 'RANGE', priceText: '₹500 – ₹800', priceMin: 500, priceMax: 800 })])).items;
    expect(row).toMatchObject({ priceKind: 'RANGE', priceMin: 500, priceMax: 800 });
  });

  it('detects a printed range even when the model called it fixed', () => {
    const [row] = only(card([item({ priceKind: 'FIXED', priceText: '500 to 800', priceMin: null, priceMax: null })])).items;
    expect(row).toMatchObject({ priceKind: 'RANGE', priceMin: 500, priceMax: 800, needsReview: false });
  });

  it.each(['from ₹1,200', '1200 onwards', '₹1200+', 'Starting 1200'])('keeps "%s" as starting at 1200', (text) => {
    const [row] = only(card([item({ priceKind: 'FIXED', priceText: text, priceMin: 1200 })])).items;
    expect(row).toMatchObject({ priceKind: 'STARTING_AT', priceMin: 1200, priceMax: null });
  });

  it('flags an unclear price and never stores a number for it', () => {
    const [row] = only(card([item({ priceKind: 'UNCLEAR', priceText: '₹4?0', priceMin: 450 })])).items;
    expect(row).toMatchObject({ priceKind: 'UNCLEAR', priceMin: null, priceMax: null, needsReview: true });
    expect(row.reviewReasons.join(' ')).toMatch(/could not be read|no amount/);
  });

  it('flags "on consultation" and a missing printed price', () => {
    const rows = only(
      card([
        item({ service: 'Bridal Makeup', priceText: 'On consultation', priceMin: 15000 }),
        item({ service: 'Keratin', priceText: null, priceMin: 3000 }),
      ]),
    ).items;
    expect(rows.map((r) => [r.priceKind, r.priceMin])).toEqual([
      ['UNCLEAR', null],
      ['UNCLEAR', null],
    ]);
  });

  it('refuses a model price that is not the printed one (no guessing)', () => {
    const [row] = only(card([item({ priceText: '₹350', priceMin: 300 })])).items;
    expect(row).toMatchObject({ priceKind: 'UNCLEAR', priceMin: null, needsReview: true });
  });

  it('never picks one of several printed amounts', () => {
    expect(reconcilePrice('FIXED', 300, null, '300 / 500')).toMatchObject({ kind: 'UNCLEAR', min: null });
  });

  it('rejects a reversed range', () => {
    expect(reconcilePrice('RANGE', 800, 500, '800-500')).toMatchObject({ kind: 'UNCLEAR' });
  });
});

describe('durations', () => {
  it('reads listed durations in minutes and hours', () => {
    expect(minutesFromText('45 min')).toEqual({ minutes: 45, range: false });
    expect(minutesFromText('1 hr 30 mins')).toEqual({ minutes: 90, range: false });
    expect(minutesFromText('1.5 hours')).toEqual({ minutes: 90, range: false });
    expect(minutesFromText('45-60 min')).toEqual({ minutes: 60, range: true });
    expect(minutesFromText('quick')).toBeNull();
  });

  it('uses the listed duration when printed', () => {
    const [row] = only(card([item({ durationText: '40 mins', durationMinutes: 40 })])).items;
    expect(row).toMatchObject({ durationMinutes: 40, durationSource: 'LISTED', durationBasis: null });
  });

  it('estimates from FastQue defaults and labels it, when none is printed', () => {
    const [row] = only(card([item({ service: 'Gold Facial', priceText: '1500', priceMin: 1500 })])).items;
    expect(row.durationSource).toBe('ESTIMATED');
    expect(row.durationMinutes).toBe(70);
    expect(row.durationBasis).toMatch(/Gold Facial/);
    expect(row.needsReview).toBe(false);
  });

  it('uses the gender-specific default when the card says gents/ladies', () => {
    const rows = only(
      card([
        item({ service: 'Pedicure', gender: 'WOMEN', priceText: '600', priceMin: 600 }),
        item({ service: 'Global Hair Colour', gender: 'MEN', priceText: '900', priceMin: 900 }),
      ]),
    ).items;
    expect(rows.map((r) => r.durationMinutes)).toEqual([60, 60]);
  });

  it('leaves the duration missing (needs review) when no default exists', () => {
    const [row] = only(card([item({ service: 'Ear Candling Ritual', priceText: '700', priceMin: 700 })])).items;
    expect(row).toMatchObject({ durationMinutes: null, durationSource: 'MISSING', needsReview: true });
  });
});

describe('what is extracted', () => {
  it('rejects uploads that are not a salon or spa rate card', () => {
    expect(parseRateCardJson(JSON.stringify({ isRateCard: false, businessType: 'OTHER', rejectionReason: 'This is a restaurant menu.', items: [] }))).toEqual({
      kind: 'REJECTED',
      reason: 'This is a restaurant menu.',
      businessType: 'OTHER',
    });
    expect(parseRateCardJson(JSON.stringify({ isRateCard: true, businessType: 'OTHER', items: [item({})] })).kind).toBe('REJECTED');
    const noReason = parseRateCardJson(JSON.stringify({ isRateCard: false, businessType: 'UNKNOWN', items: [] }));
    expect(noReason).toMatchObject({ kind: 'REJECTED', reason: expect.stringMatching(/salon or spa rate card/) });
  });

  it('skips non-salon items and reports them', () => {
    const parsed = only(
      card([item({}), item({ service: 'Cappuccino', isSalonOrSpaService: false }), item({ service: 'GST 18%', isSalonOrSpaService: false })]),
    );
    expect(parsed.items.map((i) => i.serviceName)).toEqual(['Haircut']);
    expect(parsed.skippedNames).toEqual(['Cappuccino', 'GST 18%']);
  });

  it('rejects a card whose items are all non-salon', () => {
    expect(parseRateCardJson(card([item({ service: 'Pizza', isSalonOrSpaService: false })]))).toMatchObject({
      kind: 'REJECTED',
      reason: 'No salon or spa services were found on this upload.',
    });
  });

  it('keeps variants apart and drops exact repeats', () => {
    const rows = only(
      card([
        item({ service: 'Hair Spa', variant: 'Short', priceText: '800', priceMin: 800 }),
        item({ service: 'Hair Spa', variant: 'Long', priceText: '1200', priceMin: 1200 }),
        item({ service: 'hair spa', variant: 'short', priceText: '800', priceMin: 800 }),
      ]),
    ).items;
    expect(rows.map((r) => [r.variant, r.priceMin])).toEqual([
      ['Short', 800],
      ['Long', 1200],
    ]);
    expect(new Set(rows.map((r) => r.itemKey)).size).toBe(2);
  });

  it('throws a parse error for output that is not JSON or has no items', () => {
    expect(() => parseRateCardJson('not json')).toThrow(RateCardParseError);
    expect(() => parseRateCardJson(JSON.stringify({ isRateCard: true, businessType: 'SALON' }))).toThrow(RateCardParseError);
  });

  it('asks Gemini for structured JSON with every field the parser needs', () => {
    const props = RATE_CARD_RESPONSE_SCHEMA.properties.items.items.properties;
    expect(Object.keys(props)).toEqual(
      expect.arrayContaining(['service', 'variant', 'isSalonOrSpaService', 'priceText', 'priceKind', 'priceMin', 'priceMax', 'durationText']),
    );
    expect(RATE_CARD_RESPONSE_SCHEMA.required).toEqual(['isRateCard', 'businessType', 'items']);
  });
});
