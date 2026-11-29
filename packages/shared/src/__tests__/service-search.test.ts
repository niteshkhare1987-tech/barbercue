import { searchSalonServices } from '../catalog/service-name-matching';

// A real-looking salon menu, in the salon's own order and wording.
const menu = [
  { name: 'Avl Manicure / Pedicure', category: 'Nails' },
  { name: 'Back Full Bleach / D-Tan', category: 'Skin' },
  { name: 'Back Full Wax (Normal / Rica)', category: 'Waxing' },
  { name: 'Back Half Wax (Normal / Rica)', category: 'Waxing' },
  { name: 'Gents Hair Cut', category: 'Hair' },
  { name: 'Hair Colour (Global)', category: 'Hair' },
  { name: 'Hair Spa', category: 'Hair' },
  { name: 'Champi (Oil Head Massage)', category: 'Massage' },
  { name: 'Glow Facial', category: 'Skin' },
  { name: 'Clean Shave', category: 'Beard' },
  { name: 'Beard Shape / Line-up', category: 'Beard' },
  { name: 'Eyebrow Threading', category: 'Threading' },
];
const names = (query: string) => searchSalonServices(menu, query).map((s) => s.name);

describe('searchSalonServices (booking page service search)', () => {
  it('returns the full menu, unchanged, when nothing is typed', () => {
    expect(names('')).toEqual(menu.map((s) => s.name));
    expect(names('   ')).toEqual(menu.map((s) => s.name));
  });

  it('narrows from the first few letters, by the start of any word', () => {
    expect(names('ma')).toEqual(['Avl Manicure / Pedicure', 'Champi (Oil Head Massage)']);
    expect(names('ped')).toEqual(['Avl Manicure / Pedicure']);
    expect(names('wa')).toEqual(['Back Full Wax (Normal / Rica)', 'Back Half Wax (Normal / Rica)']);
    expect(names('back half')).toEqual(['Back Half Wax (Normal / Rica)']);
  });

  it('puts names that start with the text first, keeping menu order among equals', () => {
    expect(names('hair').slice(0, 2)).toEqual(['Hair Colour (Global)', 'Hair Spa']);
    expect(names('hair')).toContain('Gents Hair Cut');
  });

  it('ignores case, spacing and punctuation', () => {
    expect(names('HAIRCUT')).toEqual(['Gents Hair Cut']);
    expect(names('dtan')).toEqual(['Back Full Bleach / D-Tan']);
    expect(names('line up')).toEqual(['Beard Shape / Line-up']);
  });

  it('understands synonyms, Hinglish and small typos', () => {
    expect(names('head massage')).toEqual(['Champi (Oil Head Massage)']);
    expect(names('facail')).toEqual(['Glow Facial']);
    expect(names('shaving')).toEqual(['Clean Shave']);
    expect(names('dadhi')).toEqual(expect.arrayContaining(['Clean Shave']));
    expect(names('baal')).toEqual(expect.arrayContaining(['Gents Hair Cut', 'Hair Colour (Global)']));
    expect(names('manicre')).toEqual(['Avl Manicure / Pedicure']);
  });

  it('finds services through their category', () => {
    expect(names('nails')).toEqual(['Avl Manicure / Pedicure']);
    expect(names('waxing')).toEqual(['Back Full Wax (Normal / Rica)', 'Back Half Wax (Normal / Rica)']);
  });

  it('keeps different treatments apart and returns nothing for unrelated text', () => {
    expect(names('facial')).not.toContain('Back Full Bleach / D-Tan');
    expect(names('zzz')).toEqual([]);
  });
});
