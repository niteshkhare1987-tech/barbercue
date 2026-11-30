import { strToU8, zipSync } from 'fflate';
import {
  cleanFileName,
  contentDisposition,
  detectCompanyDocumentType,
  zipEntryName,
} from './company-document-file';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const office = (files: Record<string, string>) =>
  Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));

describe('detectCompanyDocumentType', () => {
  it('recognises PDF, JPEG, PNG and WebP from their bytes', () => {
    expect(detectCompanyDocumentType(Buffer.from('%PDF-1.7\n%...'))).toBe('application/pdf');
    expect(detectCompanyDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe('image/jpeg');
    expect(detectCompanyDocumentType(PNG)).toBe('image/png');
    expect(detectCompanyDocumentType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });

  it('recognises DOCX and XLSX by their contents, not just the ZIP header', () => {
    expect(detectCompanyDocumentType(office({ '[Content_Types].xml': '<x/>', 'word/document.xml': '<w/>' }))).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(detectCompanyDocumentType(office({ '[Content_Types].xml': '<x/>', 'xl/workbook.xml': '<w/>' }))).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });

  it('refuses plain ZIPs, macro-enabled Office files, text, SVG and executables', () => {
    expect(detectCompanyDocumentType(office({ 'a.txt': 'hello' }))).toBeNull();
    expect(
      detectCompanyDocumentType(
        office({ '[Content_Types].xml': '<x/>', 'word/document.xml': '<w/>', 'word/vbaProject.bin': 'x' }),
      ),
    ).toBeNull();
    expect(detectCompanyDocumentType(Buffer.from('not really a pdf'))).toBeNull();
    expect(detectCompanyDocumentType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectCompanyDocumentType(Buffer.from('MZ\x90\0\x03\0\0\0\x04\0\0\0'))).toBeNull();
    expect(detectCompanyDocumentType(Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5]))).toBeNull();
  });
});

describe('file names', () => {
  it('drops folders and control characters and forces the detected extension', () => {
    expect(cleanFileName('C:\\fakepath\\..\\Company PAN.exe', 'application/pdf')).toBe('Company PAN.pdf');
    expect(cleanFileName('../../etc/passwd', 'image/png')).toBe('passwd.png');
    expect(cleanFileName('', 'image/jpeg')).toBe('document.jpg');
  });

  it('sends an ASCII fallback and the exact UTF-8 name', () => {
    expect(contentDisposition('attachment', 'बैंक "letter".pdf')).toBe(
      `attachment; filename="____ _letter_.pdf"; filename*=UTF-8''${encodeURIComponent('बैंक "letter".pdf')}`,
    );
  });

  it('keeps ZIP entry names unique', () => {
    const used = new Set<string>();
    expect(zipEntryName(used, 'Miscellaneous', 'Lease.pdf')).toBe('Miscellaneous/Lease.pdf');
    expect(zipEntryName(used, 'Miscellaneous', 'lease.pdf')).toBe('Miscellaneous/lease (2).pdf');
    expect(zipEntryName(used, 'A/B', 'x:y.pdf')).toBe('A_B/x_y.pdf');
  });
});
