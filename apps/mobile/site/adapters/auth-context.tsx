import { useMemo, type ReactNode } from 'react';
import { AUTH_PATHS, type AuthTokens, type InitialPasswordInput, type MeResponse, type OtpRequestInput, type OtpVerifyInput, type OwnerPhoneLinkVerifyInput } from '@barbercue/shared';
import { apiFetch } from '../../lib/api';
import { useAuth as useAppAuth } from '../../lib/auth-context';

/** The website's sign-in state is the app's sign-in state. */
type Signed = { user: MeResponse; tokens: AuthTokens };
const post = <T,>(path: string, input: unknown) => apiFetch<T>(`auth/${path}`, { method: 'POST', body: JSON.stringify(input) });
const notHere = () => Promise.reject(new Error('This sign-in works on the website only.'));

export function AuthProvider({ children }: { children: ReactNode }) { return children; }

export function useAuth() {
  const app = useAppAuth();
  return useMemo(() => ({
    ...app,
    requestOwnerOtp: (input: OtpRequestInput) => post<{ expiresInSeconds: number }>(AUTH_PATHS.ownerOtpRequest, input),
    verifyOwnerOtp: (input: OtpVerifyInput) => post<Signed>(AUTH_PATHS.ownerOtpVerify, input).then(app.applySession),
    requestOwnerPhoneLinkOtp: (input: OtpRequestInput) => post<{ expiresInSeconds: number }>(AUTH_PATHS.ownerPhoneLinkRequest, input),
    verifyOwnerPhoneLink: (input: OwnerPhoneLinkVerifyInput) => post<Signed>(AUTH_PATHS.ownerPhoneLinkVerify, input).then(app.applySession),
    setInitialPassword: async (input: InitialPasswordInput) => { const me = await post<MeResponse>(AUTH_PATHS.initialPassword, input); await app.refreshMe(); return me; },
    refreshSession: app.refreshMe,
    adminLogin: notHere,
    adminGoogleLogin: notHere,
  }), [app]);
}
export function writeSessionHint(): void {}
