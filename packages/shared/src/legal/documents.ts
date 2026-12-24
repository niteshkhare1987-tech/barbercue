// The wording. Not exported from the main package, so an app or page that only needs to know
// *whether* terms were accepted does not carry some 60 KB of text.
import { CUSTOMER_TERMS } from './customer-terms';
import type { LegalDocument, TermsDocument } from './meta';
import { OWNER_TERMS } from './owner-terms';

export { CUSTOMER_TERMS, OWNER_TERMS };
export * from './policies';
export * from './privacy';

export const TERMS: Record<TermsDocument, LegalDocument> = { OWNER_TERMS, CUSTOMER_TERMS };
