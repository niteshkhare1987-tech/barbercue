import { AppState, Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { OwnerVoiceSettingsCard } from '../OwnerVoiceSettingsCard';
import { setItem } from '../../../lib/secure-storage';
import { registerPushDeviceForUser } from '../../../lib/push-notifications';
import { DEFAULT_MOBILE_OWNER_VOICE_PROFILE, setMobileOwnerVoiceProfile } from '../../../lib/owner-voice-preference';
import { speakBooking } from '../../../lib/voice-announce';

jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn() }));
jest.mock('expo-speech', () => ({ getAvailableVoicesAsync: jest.fn(async () => [{ identifier: 'v1', name: 'Rishi', language: 'en-IN' }]) }));
jest.mock('../../../lib/secure-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) }));
jest.mock('../../../lib/push-notifications', () => ({ registerPushDeviceForUser: jest.fn(async () => true) }));
jest.mock('../../../lib/voice-announce', () => ({ speakBooking: jest.fn() }));
jest.mock('../../../lib/auth-context', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: 'EN' }) }));

const permissions = Notifications.getPermissionsAsync as jest.Mock;
const on = { granted: true, status: 'granted', canAskAgain: true, ios: { allowsSound: true } };
let appState: (state: string) => void;

beforeEach(async () => {
  jest.clearAllMocks();
  permissions.mockResolvedValue(on);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, cb: (s: string) => void) => { appState = cb; return { remove: jest.fn() }; }) as never);
  jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
  await setMobileOwnerVoiceProfile(DEFAULT_MOBILE_OWNER_VOICE_PROFILE);
  (setItem as jest.Mock).mockClear();
});

it('is on by default, plays a test, and remembers being switched off', async () => {
  await render(<OwnerVoiceSettingsCard />);
  const toggle = screen.getByLabelText('Spoken announcements');
  expect(toggle.props.value).toBe(true);
  await fireEvent.press(screen.getByText('Test sound'));
  expect(speakBooking).toHaveBeenCalledWith(expect.objectContaining({ event: 'preview' }));

  await fireEvent(toggle, 'valueChange', false);
  expect(JSON.parse((setItem as jest.Mock).mock.calls[0][1])).toMatchObject({ enabled: false });
  expect(screen.queryByText('Test sound')).toBeNull();
});

it('keeps voice choices folded away until asked for', async () => {
  await render(<OwnerVoiceSettingsCard />);
  expect(screen.queryByText('Rishi')).toBeNull();
  await fireEvent.press(screen.getByText('Change voice and language'));
  expect(screen.getByText('Rishi')).toBeTruthy();
});

it('says when phone notifications have no sound and opens the phone settings', async () => {
  permissions.mockResolvedValue({ ...on, ios: { allowsSound: false } });
  await render(<OwnerVoiceSettingsCard />);
  await waitFor(() => expect(screen.getByText(/without sound/)).toBeTruthy());
  await fireEvent.press(screen.getByText('Open phone settings'));
  expect(Linking.openSettings).toHaveBeenCalled();
});

it('registers the phone when the owner returns after switching notifications on', async () => {
  permissions.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: false });
  await render(<OwnerVoiceSettingsCard />);
  await waitFor(() => expect(screen.getByText(/^Off\./)).toBeTruthy());
  expect(registerPushDeviceForUser).not.toHaveBeenCalled();
  permissions.mockResolvedValue(on);
  await act(async () => { appState('active'); });
  expect(registerPushDeviceForUser).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/^On\. FastQue/)).toBeTruthy();
});

it('asks for permission when it was never asked', async () => {
  permissions.mockResolvedValue({ granted: false, status: 'undetermined', canAskAgain: true });
  await render(<OwnerVoiceSettingsCard />);
  await waitFor(() => expect(screen.getByText('Allow notifications')).toBeTruthy());
  permissions.mockResolvedValue(on);
  await fireEvent.press(screen.getByText('Allow notifications'));
  await waitFor(() => expect(screen.getByText(/^On\. FastQue/)).toBeTruthy());
  expect(registerPushDeviceForUser).toHaveBeenCalledTimes(1);
});
