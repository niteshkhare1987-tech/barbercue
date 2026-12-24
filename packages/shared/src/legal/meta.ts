import { z } from 'zod';
import { Language, Role, SessionAudience } from '../enums';
import { toHinglish } from '../i18n';

/**
 * Terms and policies. This file is small and part of the main package; the wording itself is in the
 * files beside it and is loaded only where it is read (`@barbercue/shared/dist/legal/documents`).
 *
 * Changing the meaning of a text that people accept needs a new version here: everyone is then asked
 * once more. Correcting a spelling mistake does not.
 */
export const LEGAL_VERSION = {
  OWNER_TERMS: '2026-12-25',
  CUSTOMER_TERMS: '2026-12-25',
} as const;
export type TermsDocument = keyof typeof LEGAL_VERSION;

export const LEGAL_PATHS = { root: 'legal', terms: 'terms', accept: 'accept' } as const;
/** The page of each text on fastque.com. */
export const TERMS_PAGE: Record<TermsDocument, string> = { OWNER_TERMS: '/business-terms', CUSTOMER_TERMS: '/terms' };

/** What the acceptance page sends. The server decides itself which document the account needs. */
export const acceptTermsSchema = z.object({
  document: z.enum(['OWNER_TERMS', 'CUSTOMER_TERMS']),
  version: z.string().max(20),
  /** The language the person read it in. */
  language: z.nativeEnum(Language),
  channel: z.enum(['WEB', 'ANDROID', 'IOS']),
});
export type AcceptTermsInput = z.infer<typeof acceptTermsSchema>;

export interface TermsStatusDto {
  /** null: this account is not asked to accept anything (staff, FastQue's own team). */
  document: TermsDocument | null;
  version: string | null;
  accepted: boolean;
  acceptedAt: string | null;
}

/** Which terms a signed-in person accepts: shop owners their own, customers theirs, nobody else any. */
export function termsFor(user: { audience?: SessionAudience | string | null; roles?: readonly (Role | string)[] | null } | null | undefined): TermsDocument | null {
  const roles = user?.roles ?? [];
  if (user?.audience === SessionAudience.STAFF && roles.includes(Role.SALON_OWNER)) return 'OWNER_TERMS';
  if (user?.audience === SessionAudience.CUSTOMER && roles.includes(Role.CUSTOMER)) return 'CUSTOMER_TERMS';
  return null;
}

/** English first, then Hindi. Hinglish is made from the Hindi (i18n/hinglish.ts). */
export type LegalText = readonly [english: string, hindi: string];
export type LegalBlock = LegalText | { readonly list: readonly LegalText[] } | { readonly heading: LegalText } | { readonly cookieChoice: true };
export interface LegalSection {
  readonly id: string;
  readonly title: LegalText;
  readonly body: readonly LegalBlock[];
}
export interface LegalDocument {
  readonly path: string;
  /** Day of the last change, yyyy-mm-dd. */
  readonly updated: string;
  readonly title: LegalText;
  readonly lead: LegalText;
  /** The most important points in a few plain sentences. */
  readonly short: readonly LegalText[];
  readonly sections: readonly LegalSection[];
}

export const legalText = ([english, hindi]: LegalText, language: string | null | undefined): string =>
  language === Language.HI ? hindi : language === Language.HINGLISH ? toHinglish(hindi) : english;

/**
 * Who runs FastQue. The consumer rules also want the registered address, a phone number and the name
 * of the grievance officer on the website; fill them in here when the company supplies them and every
 * page shows them. Never put a guess here.
 */
export const COMPANY_DETAILS: {
  legalName: string; email: string; website: string;
  address: string | null; phone: string | null; cin: string | null; gstin: string | null; grievanceOfficer: string | null;
} = {
  legalName: 'FastQue Digital Technology Private Limited',
  email: 'support@fastque.com',
  website: 'fastque.com',
  address: null,
  phone: null,
  cin: null,
  gstin: null,
  grievanceOfficer: null,
};
