import React from 'react';
import { act, create } from 'react-test-renderer';
import { LEGAL_VERSION } from '@barbercue/shared';

let mockUser = null;
const mockFetch = jest.fn();
jest.mock('../api', () => ({ apiFetch: (...args) => mockFetch(...args) }));
jest.mock('../auth-context', () => ({ useAuth: () => ({ user: mockUser }) }));
const { useTerms } = require('../terms');

const OWNER = { id: 'u1', audience: 'STAFF', roles: ['CUSTOMER', 'SALON_OWNER'] };
const CUSTOMER = { id: 'u1', audience: 'CUSTOMER', roles: ['CUSTOMER', 'SALON_OWNER'] };
const accepted = new Set();
let now;
let view;

function Probe() {
  now = useTerms();
  return null;
}
async function open(user) {
  mockUser = user;
  await act(async () => { view?.unmount(); view = create(<Probe />); });
}

beforeEach(() => {
  jest.useFakeTimers();
  const kept = new Map();
  global.window = { localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } };
  accepted.clear();
  mockFetch.mockReset().mockImplementation(async (path, init) => {
    const document = mockUser.audience === 'STAFF' ? 'OWNER_TERMS' : 'CUSTOMER_TERMS';
    if (init?.method === 'POST') accepted.add(document);
    return { document, version: LEGAL_VERSION[document], accepted: accepted.has(document), acceptedAt: null };
  });
});
afterEach(async () => {
  await act(async () => { view?.unmount(); view = undefined; });
  delete global.window;
  jest.useRealTimers();
});

test('an owner is asked once', async () => {
  await open(OWNER);
  expect(now).toMatchObject({ document: 'OWNER_TERMS', state: 'ask' });
  await act(async () => { await now.accept({ language: 'EN' }); });
  expect(now.state).toBe('none');
  mockFetch.mockClear();
  await open(OWNER);
  expect(now.state).toBe('none');
  expect(mockFetch).not.toHaveBeenCalled();
});

test('accepting as a customer does not accept for the shop of the same person', async () => {
  await open(CUSTOMER);
  await act(async () => { await now.accept({ language: 'HI' }); });
  await open(OWNER);
  expect(now).toMatchObject({ document: 'OWNER_TERMS', state: 'ask' });
});

test('staff are not asked, and nobody is locked out when the server cannot be reached', async () => {
  await open({ id: 'u2', audience: 'STAFF', roles: ['SALON_STAFF'] });
  expect(now).toMatchObject({ document: null, state: 'none' });
  mockFetch.mockRejectedValue(new Error('offline'));
  await open(OWNER);
  expect(now.state).toBe('none');
});
