import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { OwnerChairStatus } from '../ChairStatusCard';
import { apiFetch, ApiError } from '../../../lib/api';

jest.mock('../../../lib/api', () => ({ apiFetch: jest.fn(), ApiError: class ApiError extends Error {} }));
jest.mock('../../../lib/language-context', () => ({
  useLanguage: () => ({ language: 'EN', t: require('@barbercue/shared').uiStringsFor('EN') }),
}));
const mockListeners: Record<string, (payload: { salonId: string }) => void> = {};
jest.mock('../../../lib/realtime', () => ({
  getRealtimeSocket: () => ({ on: (name: string, cb: never) => { mockListeners[name] = cb; }, off: jest.fn() }),
  joinSalonRoom: jest.fn(),
  onReconnect: () => () => undefined,
}));
jest.mock('@react-navigation/native', () => ({ useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]) }));

const fetchMock = apiFetch as jest.Mock;
let chairs: { id: string; label: string; occupancy: string; tokenNumber?: number }[];

beforeEach(() => {
  chairs = [
    { id: 'c1', label: 'Chair 1', occupancy: 'LOCAL' },
    { id: 'c10', label: 'Chair 10', occupancy: 'FREE' },
    { id: 'c2', label: 'Chair 2', occupancy: 'ONLINE', tokenNumber: 7 },
  ];
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path: string) => {
    if (path.endsWith('/queue')) return { chairs };
    if (path.endsWith('/c1/free-local')) chairs = chairs.map((c) => (c.id === 'c1' ? { ...c, occupancy: 'FREE' } : c));
    return {};
  });
});

it('lists the chairs in number order and switches one online', async () => {
  await render(<OwnerChairStatus salonId="s1" />);
  await screen.findByText('Chair 1');
  expect(screen.getAllByText(/^Chair \d+$/).map((node) => node.props.children)).toEqual(['Chair 1', 'Chair 2', 'Chair 10']);
  expect(screen.getByText('Token #7')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Chair 1 offline'));
  expect(fetchMock).toHaveBeenCalledWith('dashboard/salons/s1/chair-occupancy/c1/free-local', { method: 'POST' });
  await waitFor(() => expect(screen.getByLabelText('Chair 1 online')).toBeTruthy());
  expect(screen.queryByText('All online')).toBeNull();
});

it('puts every chair online at once', async () => {
  await render(<OwnerChairStatus salonId="s1" />);
  await fireEvent.press(await screen.findByText('All online'));
  expect(fetchMock).toHaveBeenCalledWith('dashboard/salons/s1/chair-occupancy/free-all-local', { method: 'POST' });
});

it('follows live changes of this shop only', async () => {
  await render(<OwnerChairStatus salonId="s1" />);
  await screen.findByText('Chair 1');
  chairs = [{ id: 'c9', label: 'Chair 9', occupancy: 'FREE' }];
  await act(async () => { mockListeners['queue.updated']({ salonId: 'other' }); });
  expect(screen.queryByText('Chair 9')).toBeNull();
  await act(async () => { mockListeners['queue.updated']({ salonId: 's1' }); });
  expect(screen.getByText('Chair 9')).toBeTruthy();
});

it('keeps the list and says why when a switch is refused', async () => {
  await render(<OwnerChairStatus salonId="s1" />);
  await screen.findByText('Chair 1');
  fetchMock.mockRejectedValueOnce(new (ApiError as unknown as new (m: string) => Error)('This chair is busy.'));
  await fireEvent.press(screen.getByLabelText('Chair 10 online'));
  expect(await screen.findByText('This chair is busy.')).toBeTruthy();
  expect(screen.getByText('Chair 10')).toBeTruthy();
});

it('offers a retry when the chairs do not load', async () => {
  fetchMock.mockRejectedValueOnce(new Error('down'));
  await render(<OwnerChairStatus salonId="s1" />);
  await fireEvent.press(await screen.findByText('Retry'));
  expect(await screen.findByText('Chair 1')).toBeTruthy();
});
