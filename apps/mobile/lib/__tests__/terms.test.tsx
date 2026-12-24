/// <reference types="jest" />
import { act, createElement } from 'react';
import TestRenderer from 'react-test-renderer';
import { LEGAL_VERSION, Role, SessionAudience } from '@barbercue/shared';
import { useTerms } from '../terms';

const mockKept = new Map<string, string>();
const mockFetch = jest.fn();
let mockUser: { id: string; audience: string; roles: string[] };
jest.mock('../api', () => ({ apiFetch: (...args: unknown[]) => mockFetch(...args) }));
jest.mock('../auth-context', () => ({ useAuth: () => ({ user: mockUser }) }));
jest.mock('../secure-storage', () => ({
  getItem: async (k: string) => mockKept.get(k) ?? null,
  setItem: async (k: string, v: string) => void mockKept.set(k, v),
}));

const both = [Role.CUSTOMER, Role.SALON_OWNER];
const OWNER = { id: 'u1', audience: SessionAudience.STAFF, roles: both };
const CUSTOMER = { id: 'u1', audience: SessionAudience.CUSTOMER, roles: both };
const accepted = new Set<string>();
let now: ReturnType<typeof useTerms>;
let view: ReturnType<typeof TestRenderer.create> | undefined;
const Probe = () => { now = useTerms(); return null; };
async function open(user: typeof mockUser) {
  mockUser = user;
  await act(async () => { view?.unmount(); view = TestRenderer.create(createElement(Probe)); });
}

beforeEach(() => {
  mockKept.clear();
  accepted.clear();
  mockFetch.mockReset().mockImplementation(async (_path: string, init?: { method?: string }) => {
    const document = mockUser.audience === SessionAudience.STAFF ? 'OWNER_TERMS' : 'CUSTOMER_TERMS';
    if (init?.method === 'POST') accepted.add(document);
    return { document, version: LEGAL_VERSION[document], accepted: accepted.has(document), acceptedAt: null };
  });
});
afterEach(async () => { await act(async () => { view?.unmount(); view = undefined; }); });

test('an owner is asked once', async () => {
  await open(OWNER);
  expect(now).toMatchObject({ document: 'OWNER_TERMS', state: 'ask' });
  await act(async () => { await now.accept('EN'); });
  expect(now.state).toBe('none');
  mockFetch.mockClear();
  await open(OWNER);
  expect(now.state).toBe('none');
  expect(mockFetch).not.toHaveBeenCalled();
});

test('accepting as a customer does not accept for the shop of the same person', async () => {
  await open(CUSTOMER);
  await act(async () => { await now.accept('HI'); });
  await open(OWNER);
  expect(now).toMatchObject({ document: 'OWNER_TERMS', state: 'ask' });
});

test('staff are not asked, and nobody is locked out when the server cannot be reached', async () => {
  await open({ id: 'u2', audience: SessionAudience.STAFF, roles: [Role.SALON_STAFF] });
  expect(now).toMatchObject({ document: null, state: 'none' });
  mockFetch.mockRejectedValue(new Error('offline'));
  await open(OWNER);
  expect(now.state).toBe('none');
});
