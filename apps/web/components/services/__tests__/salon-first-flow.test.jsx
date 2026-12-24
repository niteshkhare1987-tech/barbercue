import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { BookingFlow } from '../../booking/BookingFlow';
import { WalkInJoinFlow } from '../../queue/WalkInJoinFlow';
import { apiFetch } from '../../../lib/api';

let mockStatus = 'unauthenticated';
jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../../lib/auth-context', () => ({ useAuth: () => ({ status: mockStatus, user: null }) }));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: () => 'key' }));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children }) => <a>{children}</a> }));
jest.mock('../../ui/Button', () => ({ Button: ({ children, variant, fullWidth, ...props }) => <button {...props}>{children}</button> }));
jest.mock('../../auth/GoogleIdentityButton', () => ({ GoogleIdentityButton: () => null }));
jest.mock('../../queue/QueueStatusPanel', () => ({ QueueStatusPanel: () => <p>In the queue</p> }));
jest.mock('../../legal/AgreeLine', () => ({ AgreeLine: () => null }));

const services = Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, name: `Haircut ${i}`, category: 'Hair', price: 100, durationMinutes: 30 }));
let tree;
const mount = (node) => act(async () => { tree = TestRenderer.create(node); });
const textOf = (node) => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const button = (label) => tree.root.findAllByType('button').find((b) => textOf(b).startsWith(label));
const hiddenSteps = () => tree.root.findAll((n) => n.type === 'div' && 'hidden' in n.props).map((n) => n.props.hidden);
const current = () => textOf(tree.root.findByProps({ 'aria-current': 'step' }));

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path) => (path.includes('popular-services') ? { serviceIds: [] } : path.includes('guest-join') ? { id: 'q1', salonId: 'x', status: 'WAITING' } : []));
});
afterEach(async () => { await act(async () => tree.unmount()); delete globalThis.sessionStorage; });

const queue = (props) => <WalkInJoinFlow salonId="x" services={services} currency="INR" countryCode="IN" {...props} />;
const booking = (props) => <BookingFlow salonId="x" services={services} operatingHours={[]} currency="INR" countryCode="IN" salonTimezone="Asia/Kolkata" {...props} />;

it.each([['queue', queue], ['booking', booking]])('%s: services first, then details, and Edit goes back with the selection kept', async (_n, flow) => {
  await mount(flow());
  expect(hiddenSteps()).toEqual([false, true]);
  await act(async () => tree.root.findAll((n) => n.type === 'button' && n.props.className === 'card')[0].props.onClick());
  await act(async () => button('Continue').props.onClick());
  expect(hiddenSteps()).toEqual([true, false]);
  expect(current()).toContain('Your Details');
  await act(async () => button('Edit').props.onClick());
  expect(hiddenSteps()).toEqual([false, true]);
  expect(tree.root.findAll((n) => n.type === 'button' && n.props.className === 'card' && n.props['aria-pressed'])).toHaveLength(1);
});

it.each([['queue', queue], ['booking', booking]])('%s: services chosen in the Services tab open on details; unknown ids are dropped', async (_n, flow) => {
  await mount(flow({ initialServiceIds: ['s1', 'gone'] }));
  expect(hiddenSteps()).toEqual([true, false]);
  const staffCall = apiFetch.mock.calls.map(([p]) => p).find((p) => p.includes('/staff?'));
  expect(staffCall).toContain('serviceIds=s1');
  expect(staffCall).not.toContain('gone');
});

it('the queue never preselects more services than it accepts, and joins with the chosen ids', async () => {
  await mount(queue({ initialServiceIds: services.map((s) => s.id) }));
  const inputs = tree.root.findAllByType('input').filter((i) => /name|phone/.test(i.props.id ?? ''));
  await act(async () => { inputs[0].props.onChange({ target: { value: 'Test Guest' } }); });
  await act(async () => { inputs[1].props.onChange({ target: { value: '9876543210' } }); });
  await act(async () => button('Join Live Queue').props.onClick());
  const join = apiFetch.mock.calls.find(([p]) => p.includes('guest-join'));
  expect(JSON.parse(join[1].body).serviceIds).toEqual(['s0', 's1', 's2', 's3', 's4', 's5']);
});
