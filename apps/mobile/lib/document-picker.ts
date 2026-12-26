import type * as DocumentPickerModule from 'expo-document-picker';
import { hasExpoNativeModule } from './native-availability';

/** Loaded only on an app build that contains the native picker; older installs simply do not offer PDF. */
function load(): typeof DocumentPickerModule | null {
  if (!hasExpoNativeModule('ExpoDocumentPicker')) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-document-picker') as typeof DocumentPickerModule;
  } catch {
    return null;
  }
}
export const canPickPdf = (): boolean => load() !== null;

/** An Excel or CSV file, copied into the app's cache. */
export async function pickSpreadsheet(): Promise<{ uri: string; name: string; type: string } | null> {
  const picker = load();
  if (!picker) throw new Error('This app version cannot open files. Update the app from the store.');
  const r = await picker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', '*/*'], copyToCacheDirectory: true, multiple: false });
  const f = r.canceled ? undefined : r.assets?.[0];
  return f ? { uri: f.uri, name: f.name || 'stock.xlsx', type: f.mimeType || 'application/octet-stream' } : null;
}

export async function pickPdf(): Promise<{ uri: string; name: string; type: string } | null> {
  const picker = load();
  if (!picker) throw new Error('This app version cannot open files. Update the app from the store.');
  const r = await picker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true, multiple: false });
  const f = r.canceled ? undefined : r.assets?.[0];
  return f ? { uri: f.uri, name: f.name || 'document.pdf', type: 'application/pdf' } : null;
}
