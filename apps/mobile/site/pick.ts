import { Platform } from 'react-native';
import type { FilePick } from './dom';

/** <input type="file">: the phone's camera, photo library or file list, by what the page accepts. */
export async function pickFiles({ accept, multiple, capture }: { accept: string; multiple: boolean; capture?: string | boolean }): Promise<FilePick[]> {
  const wants = accept.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);
  const pictures = wants.some((a) => a.startsWith('image/') || /^\.(jpe?g|png|webp|heic)$/.test(a));
  const videos = wants.some((a) => a.startsWith('video/') || /^\.(mp4|mov|webm)$/.test(a));
  const other = !wants.length || wants.some((a) => !a.startsWith('image/') && !a.startsWith('video/') && !/^\.(jpe?g|png|webp|heic|mp4|mov|webm)$/.test(a));
  /* eslint-disable @typescript-eslint/no-require-imports */
  if (Platform.OS === 'web') return pickInBrowser(accept, multiple);
  if (!other && (pictures || videos)) {
    const picker = require('expo-image-picker') as typeof import('expo-image-picker');
    const mediaTypes: Array<'images' | 'videos'> = [...(pictures ? ['images' as const] : []), ...(videos ? ['videos' as const] : [])];
    if (capture) {
      const allowed = await picker.requestCameraPermissionsAsync();
      if (!allowed.granted) return [];
      const shot = await picker.launchCameraAsync({ mediaTypes, quality: 0.9, cameraType: capture === 'user' ? picker.CameraType.front : picker.CameraType.back });
      return shot.canceled ? [] : shot.assets.map(fromAsset);
    }
    const chosen = await picker.launchImageLibraryAsync({ mediaTypes, quality: 0.9, allowsMultipleSelection: multiple });
    return chosen.canceled ? [] : chosen.assets.map(fromAsset);
  }
  const { hasExpoNativeModule } = require('../lib/native-availability') as typeof import('../lib/native-availability');
  if (!hasExpoNativeModule('ExpoDocumentPicker')) return [];
  const documents = require('expo-document-picker') as typeof import('expo-document-picker');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const types = wants.filter((a) => a.includes('/'));
  const chosen = await documents.getDocumentAsync({ multiple, copyToCacheDirectory: true, type: types.length ? types : '*/*' });
  return chosen.canceled ? [] : chosen.assets.map((a) => asFile({ uri: a.uri, name: a.name, type: a.mimeType ?? 'application/octet-stream', size: a.size ?? 0 }));
}

const fromAsset = (a: import('expo-image-picker').ImagePickerAsset): FilePick => {
  const end = /\.(\w{2,5})(?:\?|$)/.exec(a.uri)?.[1]?.toLowerCase() ?? (a.type === 'video' ? 'mp4' : 'jpg');
  return asFile({ uri: a.uri, name: a.fileName ?? `photo.${end}`, type: a.mimeType ?? (a.type === 'video' ? 'video/mp4' : `image/${end === 'jpg' ? 'jpeg' : end}`), size: a.fileSize ?? 0 });
};

/** Pages also read files themselves: `await file.text()`, `await file.arrayBuffer()`. */
export function asFile(file: FilePick): FilePick {
  return Object.assign(file, {
    lastModified: Date.now(),
    text: () => fetch(file.uri).then((r) => r.text()),
    arrayBuffer: () => fetch(file.uri).then((r) => r.arrayBuffer()),
    slice: () => file,
  });
}

function pickInBrowser(accept: string, multiple: boolean): Promise<FilePick[]> {
  const g = globalThis as unknown as { document: { createElement: (t: string) => Record<string, unknown> & { click: () => void } } };
  return new Promise((done) => {
    const input = g.document.createElement('input');
    Object.assign(input, { type: 'file', accept, multiple, onchange: () => done([...((input.files as unknown as File[]) ?? [])].map((f) => Object.assign(f, { uri: URL.createObjectURL(f) }) as unknown as FilePick)) });
    input.click();
  });
}
