import { AUTH_PATHS } from '@barbercue/shared';
import { ApiError, apiDownloadFile, apiFetch as appFetch, apiUploadImage, getAccessToken, setAccessToken } from '../../lib/api';
import { registerGuestQueuePushDevice } from '../../lib/push-notifications';
import { setItem } from '../../lib/secure-storage';
import { SiteFormData, type FilePick } from '../dom';

/** The website's lib/api.ts, over the app's own connection (its session, its offline messages). */
export { ApiError, getAccessToken, setAccessToken };

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { body, credentials: _c, cache: _k, keepalive: _a, ...rest } = options as RequestInit & { cache?: string; keepalive?: boolean };
  if (!((body as unknown) instanceof SiteFormData)) {
    const answer = await appFetch<T>(path, { ...rest, body });
    const guest = /^salons\/([^/]+)\/queue\/guest-join$/.exec(path);
    if (guest) keepGuestTicket(guest[1], answer as { id?: string; guestAccessToken?: string });
    return answer;
  }
  const form = body as unknown as SiteFormData;
  const files = form.list.filter(([, v]) => v && typeof v === 'object' && 'uri' in (v as object));
  // One file: the phone's own uploader, which also survives slow networks.
  if (files.length === 1 && (rest.method ?? 'POST').toUpperCase() === 'POST') {
    const [field, value, name] = files[0];
    const file = value as FilePick;
    return apiUploadImage<T>(path, { uri: file.uri, name: name ?? file.name ?? 'file', type: file.type || 'application/octet-stream' }, Object.fromEntries(form.list.filter((f) => f !== files[0]).map(([n, v]) => [n, String(v)])), field);
  }
  return appFetch<T>(path, { ...rest, body: form.native() as unknown as BodyInit });
}

/** A guest in a live queue gets the phone's "your turn" message, and the ticket survives closing the app. */
function keepGuestTicket(salonId: string, ticket: { id?: string; guestAccessToken?: string }): void {
  if (!ticket?.id || !ticket.guestAccessToken) return;
  void registerGuestQueuePushDevice(ticket.id, ticket.guestAccessToken);
  void setItem(`fastque_guest_queue_${salonId}`, JSON.stringify({ id: ticket.id, token: ticket.guestAccessToken })).catch(() => {});
}

export async function apiFetchBlob(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const name = /invoice/.test(path) ? 'invoice.pdf' : /csv|export/.test(path) ? 'export.csv' : 'fastque-file';
  const uri = await apiDownloadFile(path, name);
  return { blob: { uri, name, type: '', size: 1 } as unknown as Blob, filename: name };
}

export const tryRefresh = (): Promise<boolean> => appFetch(`auth/${AUTH_PATHS.me}`).then(() => true, () => false);
