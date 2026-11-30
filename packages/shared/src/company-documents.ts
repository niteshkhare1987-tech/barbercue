import { z } from "zod";
import { Role } from "./enums";

// Company Documents (admin portal): FastQue's own statutory and banking papers — AOA, MOA, PAN, TAN,
// GST, bank details and so on — one box per document, plus a Miscellaneous box for everything else.
// Rules kept everywhere:
// - Files live only in private object storage and are served only through authenticated admin routes.
// - Replacing a file adds a new version; old versions are kept and stay downloadable.
// - Removing a document archives it (it leaves the box) but never destroys the stored files.
// - Every upload, replace, removal and download writes an audit log entry.

export const COMPANY_DOCUMENT_PATHS = {
  /** admin/company-documents/... */
  root: "admin/company-documents",
  slots: "slots",
  misc: "misc",
  documents: "documents",
  versions: "versions",
  file: "file",
  downloadAll: "download-all",
} as const;

/**
 * Sensitive company papers (bank account, PAN, signatory resolutions): only the platform admin and
 * co-founders may see or change them. PLATFORM_VIEWER is a read-only analytics role and is deliberately
 * left out, as are HR and Sales.
 */
export const COMPANY_DOCUMENT_ROLES: readonly Role[] = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER];

export function canManageCompanyDocuments(roles: readonly Role[]): boolean {
  return roles.some((r) => COMPANY_DOCUMENT_ROLES.includes(r));
}

export const COMPANY_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

export const COMPANY_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
] as const;
export type CompanyDocumentMimeType = (typeof COMPANY_DOCUMENT_MIME_TYPES)[number];

/** What the file picker offers; the server still decides from the file's bytes. */
export const COMPANY_DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx";

/** Types a browser can show inline (the rest are download-only). */
export const COMPANY_DOCUMENT_PREVIEWABLE: readonly string[] = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export const COMPANY_DOCUMENT_SLOTS = [
  { type: "AOA", label: "Articles of Association (AOA)", hint: "The company's internal rules, as filed with the RoC." },
  { type: "MOA", label: "Memorandum of Association (MOA)", hint: "Objects and capital clause, as filed with the RoC." },
  { type: "INCORPORATION_CERTIFICATE", label: "Certificate of Incorporation", hint: "Issued by the Registrar of Companies, shows the CIN." },
  { type: "PAN", label: "Company PAN", hint: "PAN card or PAN allotment letter of the company." },
  { type: "TAN", label: "TAN", hint: "Tax deduction account number allotment letter." },
  { type: "GST_CERTIFICATE", label: "GST registration certificate", hint: "Form GST REG-06 for each registered state." },
  { type: "BANK_DETAILS", label: "Bank details / cancelled cheque", hint: "Cancelled cheque or bank letter with account number and IFSC." },
  { type: "MSME_UDYAM", label: "MSME / Udyam registration", hint: "Udyam registration certificate." },
  { type: "SHOPS_ESTABLISHMENT", label: "Shops & Establishment licence", hint: "State Shops & Establishment registration." },
  { type: "STARTUP_INDIA", label: "Startup India (DPIIT) recognition", hint: "DPIIT certificate of recognition." },
  { type: "BOARD_RESOLUTION", label: "Board resolution (authorised signatory)", hint: "Latest resolution naming who may sign for the company." },
  { type: "PROFESSIONAL_TAX", label: "Professional Tax registration", hint: "PT enrolment / registration certificate, where applicable." },
  { type: "IEC", label: "Import Export Code (IEC)", hint: "DGFT IEC certificate, if the company has one." },
] as const;

export type CompanyDocumentSlotType = (typeof COMPANY_DOCUMENT_SLOTS)[number]["type"];
export const COMPANY_DOCUMENT_SLOT_TYPES = COMPANY_DOCUMENT_SLOTS.map((s) => s.type) as unknown as readonly [
  CompanyDocumentSlotType,
  ...CompanyDocumentSlotType[],
];
/** Stored `type` of Miscellaneous documents (any number of them, each with its own title). */
export const COMPANY_DOCUMENT_MISC = "MISC" as const;

export const companyDocumentSlotTypeSchema = z.enum(COMPANY_DOCUMENT_SLOT_TYPES);
export const companyDocumentMiscTitleSchema = z.object({
  title: z.string().trim().min(1, "Give this document a title.").max(120, "Keep the title under 120 characters."),
});
export type CompanyDocumentMiscTitleInput = z.infer<typeof companyDocumentMiscTitleSchema>;

export interface CompanyDocumentVersionDto {
  id: string;
  version: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: { id: string; name: string } | null;
}

export interface CompanyDocumentDto {
  id: string;
  type: CompanyDocumentSlotType | typeof COMPANY_DOCUMENT_MISC;
  title: string | null;
  /** Latest version (what the box shows). */
  current: CompanyDocumentVersionDto;
  /** Earlier versions of this document, newest first. */
  previous: CompanyDocumentVersionDto[];
}

export interface CompanyDocumentArchivedDto {
  id: string;
  title: string | null;
  removedAt: string;
  removedBy: { id: string; name: string } | null;
  versions: CompanyDocumentVersionDto[];
}

export interface CompanyDocumentSlotDto {
  type: CompanyDocumentSlotType;
  label: string;
  hint: string;
  document: CompanyDocumentDto | null;
  /** Documents that were in this box and were removed (files kept). */
  archived: CompanyDocumentArchivedDto[];
}

export interface CompanyDocumentsOverviewDto {
  storageConfigured: boolean;
  slots: CompanyDocumentSlotDto[];
  miscellaneous: CompanyDocumentDto[];
  archivedMiscellaneous: CompanyDocumentArchivedDto[];
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
