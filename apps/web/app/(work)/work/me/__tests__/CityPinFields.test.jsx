import React, { act, useEffect, useState } from 'react';
import TestRenderer from 'react-test-renderer';

jest.mock('../../../../../lib/pincode', () => ({ lookupPincode: jest.fn() }));
import { lookupPincode } from '../../../../../lib/pincode';
import { CityPinFields, isAcceptedCity } from '../CityPinFields';

const latest = { city: '', locality: '' };
function Harness({ initialCity = '', savedCity = null }) {
  const [city, setCity] = useState(initialCity);
  const [locality, setLocality] = useState('');
  useEffect(() => {
    latest.city = city;
    latest.locality = locality;
  });
  return <CityPinFields city={city} onCity={setCity} locality={locality} onArea={setLocality} savedCity={savedCity} />;
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

async function render(props) {
  let r;
  await act(async () => {
    r = TestRenderer.create(<Harness {...props} />, { createNodeMock: () => ({ setCustomValidity: jest.fn() }) });
  });
  return r;
}
const cityInput = (r) => r.root.find((n) => n.type === 'input' && n.props.role === 'combobox');
const pinInput = (r) => r.root.find((n) => n.type === 'input' && n.props.autoComplete === 'postal-code');
const options = (r) => r.root.findAll((n) => n.type === 'li' && n.props.role === 'option');
const buttons = (r) => r.root.findAll((n) => n.type === 'button');
const text = (r) =>
  r.root
    .findAll((n) => typeof n.type === 'string')
    .map((n) => n.children.filter((c) => typeof c === 'string').join(''))
    .join(' | ');

async function typeCity(r, value) {
  await act(async () => cityInput(r).props.onFocus());
  await act(async () => cityInput(r).props.onChange({ target: { value } }));
}
async function key(r, k) {
  await act(async () => cityInput(r).props.onKeyDown({ key: k, preventDefault: jest.fn() }));
}
async function typePin(r, value) {
  await act(async () => {
    pinInput(r).props.onChange({ target: { value } });
    await flush();
  });
}

beforeEach(() => lookupPincode.mockReset());

describe('CityPinFields city autocomplete', () => {
  it('shows ranked matches with combobox ARIA and picks with the keyboard', async () => {
    const r = await render();
    await typeCity(r, 'noi');
    const input = cityInput(r);
    expect(input.props['aria-expanded']).toBe(true);
    expect(input.props['aria-autocomplete']).toBe('list');
    const listbox = r.root.find((n) => n.props.role === 'listbox');
    expect(input.props['aria-controls']).toBe(listbox.props.id);
    expect(options(r).map((o) => o.props.children[0].props.children[0])).toEqual(['Noida', 'Greater Noida']);
    expect(input.props['aria-activedescendant']).toBe(options(r)[0].props.id);

    await key(r, 'ArrowDown');
    expect(options(r)[1].props['aria-selected']).toBe(true);
    expect(cityInput(r).props['aria-activedescendant']).toBe(options(r)[1].props.id);
    await key(r, 'Enter');
    expect(latest.city).toBe('Greater Noida');
    expect(cityInput(r).props['aria-expanded']).toBe(false);
  });

  it('Escape closes the list without changing the text', async () => {
    const r = await render();
    await typeCity(r, 'ben');
    expect(options(r).length).toBeGreaterThan(0);
    await key(r, 'Escape');
    expect(options(r)).toHaveLength(0);
    expect(latest.city).toBe('ben');
  });

  it('flags free text that is not a listed city, and stores the listed spelling of an old name', async () => {
    const r = await render();
    await typeCity(r, 'Knowledge Park');
    await act(async () => cityInput(r).props.onBlur());
    expect(cityInput(r).props['aria-invalid']).toBe(true);
    expect(text(r)).toContain('Pick your city from the list.');

    await typeCity(r, 'bangalore');
    await act(async () => cityInput(r).props.onBlur());
    expect(latest.city).toBe('Bengaluru');
    expect(cityInput(r).props['aria-invalid']).toBe(false);
    expect(text(r)).toContain('Karnataka');
  });

  it('accepts listed cities and the already-saved city only', () => {
    expect(isAcceptedCity('greater noida')).toBe(true);
    expect(isAcceptedCity('Knowledge Park')).toBe(false);
    expect(isAcceptedCity('Knowledge Park', 'Knowledge Park')).toBe(true);
    expect(isAcceptedCity('  ')).toBe(false);
  });
});

describe('CityPinFields PIN lookup', () => {
  it('fills the city from a PIN with one city and offers its areas', async () => {
    lookupPincode.mockResolvedValue({
      pin: '560034',
      district: 'Bengaluru Urban',
      state: 'Karnataka',
      areas: ['Koramangala', 'Agara'],
      city: { id: 'c1', name: 'Bengaluru', slug: 'bengaluru', countryCode: 'IN', region: null },
    });
    const r = await render();
    await typePin(r, '5600');
    expect(lookupPincode).not.toHaveBeenCalled();
    await typePin(r, '560034');
    expect(lookupPincode).toHaveBeenCalledWith('560034');
    expect(latest.city).toBe('Bengaluru');
    expect(text(r)).toContain('Bengaluru Urban, Karnataka');
    const area = buttons(r).find((b) => b.props.children === 'Koramangala');
    await act(async () => area.props.onClick());
    expect(latest.locality).toBe('Koramangala');
  });

  it('lets the user choose when a PIN covers several cities, then warns on a mismatching city', async () => {
    lookupPincode.mockResolvedValue({ pin: '201310', district: 'Gautam Buddha Nagar', state: 'Uttar Pradesh', areas: [], city: null });
    const r = await render();
    await typePin(r, '201310');
    expect(latest.city).toBe('');
    expect(text(r)).toContain('more than one city');
    const choice = buttons(r).find((b) => b.props.children === 'Greater Noida');
    await act(async () => choice.props.onClick());
    expect(latest.city).toBe('Greater Noida');
    expect(text(r)).not.toContain('doesn’t match');

    await typeCity(r, 'Mumbai');
    await act(async () => cityInput(r).props.onBlur());
    expect(text(r)).toContain('Mumbai doesn’t match PIN 201310 (Noida or Greater Noida)');
  });

  it('does not overwrite a city the user already chose', async () => {
    lookupPincode.mockResolvedValue({ pin: '560034', district: 'Bengaluru Urban', state: 'Karnataka', areas: [], city: null });
    const r = await render({ initialCity: 'Pune' });
    await typePin(r, '560034');
    expect(latest.city).toBe('Pune');
    expect(text(r)).toContain('Pune doesn’t match PIN 560034');
  });

  it('falls back to the offline PIN prefix guess when the lookup is unavailable', async () => {
    lookupPincode.mockResolvedValue(null);
    const r = await render();
    await typePin(r, '400703');
    expect(latest.city).toBe('Navi Mumbai');

    await typePin(r, '799001');
    expect(text(r)).toContain('find PIN 799001');
  });
});
