import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {
  STYLE_ADVISOR_PATHS, STYLE_GALLERY_CATALOG, STYLE_LOOK_PATHS,
  type StyleAdvisorAllowanceDto, type StyleAdvisorResultDto, type StyleJobDto, type StyleLookDto,
} from '@barbercue/shared';
import { apiDownloadFile, apiFetch, apiFetchResponse, apiUploadImage } from '../lib/api';
import { galleryImageUrl } from '../lib/style-looks-api';
import type { Say } from './say';

export type GalleryLook = (typeof STYLE_GALLERY_CATALOG)[number];
export const lookById = (id: string | undefined): GalleryLook | null => STYLE_GALLERY_CATALOG.find((l) => l.id === id) ?? null;

const BASE = STYLE_ADVISOR_PATHS.styleAdvisor;
const LOOKS = `${BASE}/${STYLE_LOOK_PATHS.looks}`;
/** The largest picture the server takes. */
const MOST = 5 * 1024 * 1024;

// ---------- a photo of the customer ----------
export interface MyPhoto { uri: string; name: string; type: string; /** Only when this runs in a browser. */ file?: Blob }
export type Picked = { photo: MyPhoto } | { problem: 'camera' | 'photos' | 'size' | 'failed' } | null;

export async function takePhoto(from: 'camera' | 'photos'): Promise<Picked> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const picker = require('expo-image-picker') as typeof import('expo-image-picker');
    const allowed = from === 'camera' ? await picker.requestCameraPermissionsAsync() : await picker.requestMediaLibraryPermissionsAsync();
    if (!allowed.granted) return { problem: from };
    const r = from === 'camera'
      ? await picker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6, cameraType: picker.CameraType.front })
      : await picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (r.canceled || !r.assets.length) return null;
    const a = r.assets[0];
    if ((a.fileSize ?? 0) > MOST) return { problem: 'size' };
    return { photo: { uri: a.uri, name: a.fileName ?? 'photo.jpg', type: a.mimeType ?? 'image/jpeg', file: a.file } };
  } catch { return { problem: 'failed' }; }
}
export function photoProblem(problem: 'camera' | 'photos' | 'size' | 'failed', say: Say): string {
  switch (problem) {
    case 'camera': return say('Allow the camera in the phone settings, or choose a photo.', 'फ़ोन की सेटिंग में कैमरे की अनुमति दें, या कोई फ़ोटो चुनें।');
    case 'photos': return say('Allow photos in the phone settings, or take a new one.', 'फ़ोन की सेटिंग में फ़ोटो की अनुमति दें, या नई फ़ोटो खींचें।');
    case 'size': return say('This photo is too large. Choose one below 5 MB.', 'यह फ़ोटो बहुत बड़ी है। 5 MB से छोटी चुनें।');
    default: return say('The photo could not be opened. Please try another one.', 'फ़ोटो नहीं खुल सकी। कोई दूसरी चुनें।');
  }
}

async function send<T>(path: string, photo: MyPhoto, words: Record<string, string>): Promise<T> {
  if (Platform.OS !== 'web') return apiUploadImage<T>(path, photo, words);
  const form = new FormData();
  form.append('image', photo.file ?? (await (await fetch(photo.uri)).blob()), photo.name);
  Object.entries(words).forEach(([k, v]) => form.append(k, v));
  return apiFetch<T>(path, { method: 'POST', body: form });
}

// ---------- making a look ----------
export const allowanceNow = (): Promise<StyleAdvisorAllowanceDto> => apiFetch(`${BASE}/${STYLE_ADVISOR_PATHS.allowance}?queued=1`);
export const jobNow = (id: string): Promise<StyleJobDto> => apiFetch(`${BASE}/jobs/${id}`);
export const drawLooks = (photo: MyPhoto, styleId?: string, prompt?: string): Promise<StyleAdvisorResultDto> =>
  send(`${BASE}/${STYLE_ADVISOR_PATHS.generate}`, photo, { queued: '1', ...(styleId ? { styleId } : {}), ...(prompt ? { prompt } : {}) });

// ---------- the looks a customer keeps ----------
export const myLooks = (): Promise<StyleLookDto[]> => apiFetch<{ looks: StyleLookDto[] }>(LOOKS).then((r) => r.looks);
export const removeLook = (id: string): Promise<unknown> => apiFetch(`${LOOKS}/${id}`, { method: 'DELETE' });
export const showNextTime = (id: string, on: boolean): Promise<StyleLookDto> => apiFetch(`${LOOKS}/${id}/${STYLE_LOOK_PATHS.useNext}`, { method: on ? 'PUT' : 'DELETE' });
export const addLook = (photo: MyPhoto, label: string | null): Promise<StyleLookDto> => send(LOOKS, photo, label ? { label } : {});

/** A picture that is only an address (or is written out inside its address) as a file of this phone. */
async function asPhoto(url: string): Promise<{ photo: MyPhoto; forget: () => void }> {
  const inside = /^data:(image\/(\w+));base64,(.*)$/s.exec(url);
  const end = inside ? (inside[2] === 'jpeg' ? 'jpg' : inside[2]) : 'jpg';
  const photo: MyPhoto = { uri: url, name: `look.${end}`, type: inside?.[1] ?? 'image/jpeg' };
  if (Platform.OS === 'web') return { photo, forget: () => undefined };
  const to = `${FileSystem.cacheDirectory ?? ''}look-${Date.now()}.${end}`;
  if (inside) await FileSystem.writeAsStringAsync(to, inside[3], { encoding: FileSystem.EncodingType.Base64 });
  else {
    const got = await FileSystem.downloadAsync(url, to);
    if (got.status >= 300) throw new Error('The picture could not be read.');
  }
  return { photo: { ...photo, uri: to }, forget: () => { void FileSystem.deleteAsync(to, { idempotent: true }).catch(() => undefined); } };
}
/** Keeps a picture in My looks; the salon sees it with the next booking or place in line. */
export async function showToSalon(url: string, label: string): Promise<void> {
  const { photo, forget } = await asPhoto(url);
  try { await showNextTime((await addLook(photo, label)).id, true); } finally { forget(); }
}
export const showExampleToSalon = (look: GalleryLook): Promise<void> => showToSalon(galleryImageUrl(look.id), look.name);

/** Saved looks are private: each picture is fetched with the customer's own session, once. */
const kept = new Map<string, string>();
export function useLookPicture(id: string): string | null {
  const [uri, setUri] = useState<string | null>(kept.get(id) ?? null);
  useEffect(() => {
    if (kept.has(id)) return undefined;
    let gone = false;
    const path = `${LOOKS}/${id}/${STYLE_LOOK_PATHS.image}`;
    (Platform.OS === 'web' ? apiFetchResponse(path).then((r) => r.blob()).then((b) => URL.createObjectURL(b)) : apiDownloadFile(path, `look-${id}.jpg`))
      .then((got) => { kept.set(id, got); if (!gone) setUri(got); })
      .catch(() => undefined);
    return () => { gone = true; };
  }, [id]);
  return uri;
}
