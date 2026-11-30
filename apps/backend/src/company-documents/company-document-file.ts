import { unzipSync } from 'fflate';
import type { CompanyDocumentMimeType } from '@barbercue/shared';

const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Decides what an uploaded company document really is from its bytes. The file name and the browser's
 * Content-Type are attacker-controlled and never consulted. Office files are ZIP containers, so a DOCX
 * must contain word/document.xml and an XLSX xl/workbook.xml; macro-enabled files (a vbaProject.bin
 * inside) are refused. Only the ZIP directory is read: nothing is decompressed.
 */
export function detectCompanyDocumentType(
  buffer: Buffer,
): CompanyDocumentMimeType | null {
  if (buffer.length < 8) return null;
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-')
    return 'application/pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return 'image/jpeg';
  if (
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  if (
    buffer.length >= 12 &&
    buffer.toString('latin1', 0, 4) === 'RIFF' &&
    buffer.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  if (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  )
    return officeType(buffer);
  return null;
}

function officeType(buffer: Buffer): CompanyDocumentMimeType | null {
  const names: string[] = [];
  try {
    unzipSync(buffer, {
      filter: (file) => {
        names.push(file.name);
        return false;
      },
    });
  } catch {
    return null;
  }
  if (names.some((n) => /vbaProject\.bin$/i.test(n))) return null;
  if (!names.includes('[Content_Types].xml')) return null;
  if (names.includes('word/document.xml')) return DOCX;
  if (names.includes('xl/workbook.xml')) return XLSX;
  return null;
}

export function extensionFor(mime: string): string {
  switch (mime) {
    case 'application/pdf':
      return 'pdf';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case DOCX:
      return 'docx';
    case XLSX:
      return 'xlsx';
    default:
      return 'bin';
  }
}

/**
 * A display name safe to store and to put in a ZIP: no folders, no control characters, and the
 * extension always matches the detected type (a PDF named "x.exe" is stored as "x.pdf").
 */
export function cleanFileName(
  original: string | undefined,
  mime: string,
): string {
  const ext = extensionFor(mime);
  const base = (original ?? '')
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/\.[^.]*$/, '')
    .trim()
    .slice(0, 150);
  return `${base || 'document'}.${ext}`;
}

/** A Content-Disposition value: an ASCII fallback first, then the exact UTF-8 name (RFC 6266/5987). */
export function contentDisposition(
  kind: 'inline' | 'attachment',
  fileName: string,
): string {
  const ascii = fileName.replace(/[^\w.\- ()]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Folder/file names inside the ZIP: unique, and without characters Windows refuses. */
export function zipEntryName(
  used: Set<string>,
  folder: string,
  file: string,
): string {
  const safe = (s: string) =>
    // eslint-disable-next-line no-control-regex
    s.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_').trim() || 'document';
  const dir = safe(folder);
  const dot = file.lastIndexOf('.');
  const stem = safe(dot > 0 ? file.slice(0, dot) : file);
  const ext = dot > 0 ? file.slice(dot) : '';
  let name = `${dir}/${stem}${ext}`;
  for (let n = 2; used.has(name.toLowerCase()); n++)
    name = `${dir}/${stem} (${n})${ext}`;
  used.add(name.toLowerCase());
  return name;
}
