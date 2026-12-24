import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { safeFileName } from '../lib/api';
import { base64 } from './svg';
import type { FilePick } from './dom';

/** A file made or fetched by a page ("Download PDF", "Export CSV"): hands it to the phone's share sheet. */
export async function shareFile(source: unknown, name: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const target = `${FileSystem.cacheDirectory ?? ''}${safeFileName(name)}`;
  if (typeof source === 'string') {
    if (source.startsWith('data:')) {
      const [head, body] = [source.slice(0, source.indexOf(',')), source.slice(source.indexOf(',') + 1)];
      await FileSystem.writeAsStringAsync(target, /;base64/.test(head) ? body : decodeURIComponent(body), { encoding: /;base64/.test(head) ? 'base64' : 'utf8' });
    } else if (source.startsWith('http')) await FileSystem.downloadAsync(source, target);
    else if (source !== target) await FileSystem.copyAsync({ from: source, to: target });
  } else await FileSystem.writeAsStringAsync(target, base64(await bytesOf(source as Blob)), { encoding: 'base64' });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(target, { dialogTitle: name });
}

function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => fail(new Error('Could not read the file.'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function readFile(file: FilePick, how: 'text' | 'data' | 'bytes'): Promise<string | ArrayBuffer> {
  if (how === 'text') return FileSystem.readAsStringAsync(file.uri);
  if (how === 'bytes') return (await fetch(file.uri)).arrayBuffer();
  return `data:${file.type};base64,${await FileSystem.readAsStringAsync(file.uri, { encoding: 'base64' })}`;
}
