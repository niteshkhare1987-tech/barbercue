import {
  SERVICE_CATALOG,
  estimateServiceDuration,
  rateCardDraftUpdateSchema,
  rateCardPriceProblem,
  rateCardPriceText,
} from '..';

describe('estimateServiceDuration (FastQue standard defaults)', () => {
  const catalogMinutes = (name: string) => SERVICE_CATALOG.find((i) => i.name === name)!.defaultDurationMinutes;

  it('uses the exact catalog default, gender-specific when known', () => {
    expect(estimateServiceDuration('Gold Facial', 'WOMEN')).toEqual({ minutes: catalogMinutes('Ladies Gold Facial'), basis: 'Ladies Gold Facial (FastQue default)' });
    expect(estimateServiceDuration('Ladies Pedicure')?.minutes).toBe(catalogMinutes('Ladies Pedicure'));
    expect(estimateServiceDuration('Beard Trim')?.minutes).toBe(catalogMinutes('Beard Trim'));
  });

  it('averages a Gents/Ladies pair when the card names no gender', () => {
    const avg = (catalogMinutes('Gents Gold Facial') + catalogMinutes('Ladies Gold Facial')) / 2;
    expect(estimateServiceDuration('Gold Facial')?.minutes).toBe(Math.round(avg / 5) * 5);
  });

  it('finds the catalog service inside a longer name, longest first', () => {
    expect(estimateServiceDuration('Luxury Spa Pedicure', 'WOMEN')?.basis).toMatch(/Spa Pedicure/);
    expect(estimateServiceDuration('Rica Wax Full Legs', 'WOMEN')?.minutes).toBe(catalogMinutes('Ladies Full Legs'));
  });

  it('never uses a default named for the other gender', () => {
    expect(estimateServiceDuration('Haircut', 'MEN')?.basis).not.toMatch(/Women/);
    expect(estimateServiceDuration('Haircut')?.basis).not.toMatch(/Women/);
  });

  it('falls back to a family average, labelled as such', () => {
    expect(estimateServiceDuration('Party Glow Facial')?.basis).toBe('average of FastQue facials defaults');
  });

  it('returns null for names with no FastQue default', () => {
    expect(estimateServiceDuration('Car Wash')).toBeNull();
    expect(estimateServiceDuration('')).toBeNull();
  });
});

describe('rate-card prices', () => {
  it('checks each price kind', () => {
    expect(rateCardPriceProblem('FIXED', 300, null)).toBeNull();
    expect(rateCardPriceProblem('FIXED', null, null)).toMatch(/Enter the price/);
    expect(rateCardPriceProblem('RANGE', 500, 800)).toBeNull();
    expect(rateCardPriceProblem('RANGE', 800, 500)).toMatch(/highest/);
    expect(rateCardPriceProblem('STARTING_AT', 1200, null)).toBeNull();
    expect(rateCardPriceProblem('STARTING_AT', 1200, 1500)).toMatch(/no upper/);
    expect(rateCardPriceProblem('UNCLEAR', null, null)).toMatch(/unclear/);
  });

  it('formats prices for review', () => {
    expect(rateCardPriceText('FIXED', '450.00', null)).toBe('₹450');
    expect(rateCardPriceText('RANGE', 500, 1200)).toBe('₹500 – ₹1,200');
    expect(rateCardPriceText('STARTING_AT', 1200, null)).toBe('From ₹1,200');
    expect(rateCardPriceText('UNCLEAR', null, null)).toBe('Needs review');
  });

  it('validates reviewer edits', () => {
    expect(rateCardDraftUpdateSchema.safeParse({}).success).toBe(false);
    expect(rateCardDraftUpdateSchema.safeParse({ status: 'PUBLISHED' }).success).toBe(false);
    expect(rateCardDraftUpdateSchema.safeParse({ priceMin: -1 }).success).toBe(false);
    expect(rateCardDraftUpdateSchema.safeParse({ durationMinutes: 2 }).success).toBe(false);
    expect(rateCardDraftUpdateSchema.safeParse({ priceKind: 'RANGE', priceMin: 500, priceMax: 800, status: 'ACCEPTED' }).success).toBe(true);
  });
});
