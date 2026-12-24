import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  LEGAL_VERSION,
  termsFor,
  type AcceptTermsInput,
  type AuthenticatedUser,
  type TermsDocument,
  type TermsStatusDto,
} from '@barbercue/shared';
import { TERMS } from '@barbercue/shared/dist/legal/documents';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';

const hash = (document: TermsDocument) =>
  createHash('sha256').update(JSON.stringify(TERMS[document])).digest('hex');

@Injectable()
export class LegalService {
  private readonly contentHash: Record<TermsDocument, string> = {
    OWNER_TERMS: hash('OWNER_TERMS'),
    CUSTOMER_TERMS: hash('CUSTOMER_TERMS'),
  };

  constructor(private readonly prisma: PrismaService) {}

  async status(user: AuthenticatedUser): Promise<TermsStatusDto> {
    const document = termsFor(user);
    if (!document) return { document: null, version: null, accepted: true, acceptedAt: null };
    const version = LEGAL_VERSION[document];
    const row = await this.prisma.legalAcceptance.findUnique({
      where: { userId_document_version: { userId: user.id, document, version } },
      select: { acceptedAt: true },
    });
    return { document, version, accepted: !!row, acceptedAt: row?.acceptedAt.toISOString() ?? null };
  }

  /** Safe to repeat: the first acceptance of a version stays as it was. */
  async accept(
    user: AuthenticatedUser,
    input: AcceptTermsInput,
    from: { ip?: string; userAgent?: string },
  ): Promise<TermsStatusDto> {
    const document = termsFor(user);
    if (document !== input.document) {
      throw new AppException('TERMS_NOT_FOR_ACCOUNT', 'These terms are not for this account.', HttpStatus.FORBIDDEN);
    }
    const version = LEGAL_VERSION[document];
    if (input.version !== version) {
      throw new AppException(
        'TERMS_CHANGED',
        'The terms have changed. Please reload and read the new version.',
        HttpStatus.CONFLICT,
        { version },
      );
    }
    await this.prisma.legalAcceptance.createMany({
      data: [{
        userId: user.id,
        document,
        version,
        contentHash: this.contentHash[document],
        language: input.language,
        channel: input.channel,
        ip: from.ip?.slice(0, 64) || null,
        userAgent: from.userAgent?.slice(0, 300) || null,
      }],
      skipDuplicates: true,
    });
    return this.status(user);
  }
}
