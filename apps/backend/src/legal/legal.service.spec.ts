import { LEGAL_VERSION, Role, SessionAudience, type AuthenticatedUser } from '@barbercue/shared';
import { LegalService } from './legal.service';

const owner = { id: 'o1', audience: SessionAudience.STAFF, roles: [Role.SALON_OWNER] } as AuthenticatedUser;
const customer = { id: 'c1', audience: SessionAudience.CUSTOMER, roles: [Role.CUSTOMER] } as AuthenticatedUser;

function make() {
  const rows: Array<Record<string, unknown>> = [];
  const prisma = {
    legalAcceptance: {
      findUnique: jest.fn(({ where }) => {
        const k = where.userId_document_version;
        return Promise.resolve(rows.find((r) => r.userId === k.userId && r.document === k.document && r.version === k.version) ?? null);
      }),
      createMany: jest.fn(({ data }) => {
        const [d] = data;
        if (!rows.some((r) => r.userId === d.userId && r.document === d.document && r.version === d.version)) rows.push({ ...d, acceptedAt: new Date(1000 * (rows.length + 1)) });
        return Promise.resolve({ count: 1 });
      }),
    },
  };
  return { svc: new LegalService(prisma as never), rows };
}
const input = (document: 'OWNER_TERMS' | 'CUSTOMER_TERMS', version: string = LEGAL_VERSION[document]) => ({ document, version, language: 'EN', channel: 'WEB' }) as const;

describe('LegalService', () => {
  it('asks an owner for the shop terms and a customer for the customer terms', async () => {
    const { svc } = make();
    expect(await svc.status(owner)).toMatchObject({ document: 'OWNER_TERMS', accepted: false });
    expect(await svc.status(customer)).toMatchObject({ document: 'CUSTOMER_TERMS', accepted: false });
  });

  it.each([
    ['shop staff', SessionAudience.STAFF, Role.SALON_STAFF],
    ['a FastQue employee', SessionAudience.EMPLOYEE, Role.FIELD_EXECUTIVE],
    ['the FastQue team', SessionAudience.ADMIN, Role.PLATFORM_ADMIN],
  ])('asks %s for nothing', async (_who, audience, role) => {
    const { svc } = make();
    expect(await svc.status({ id: 'x', audience, roles: [role] } as AuthenticatedUser)).toEqual({ document: null, version: null, accepted: true, acceptedAt: null });
  });

  it('keeps the wording, the language, the device and the first time', async () => {
    const { svc, rows } = make();
    const first = await svc.accept(owner, input('OWNER_TERMS'), { ip: '1.2.3.4', userAgent: 'x'.repeat(500) });
    const again = await svc.accept(owner, input('OWNER_TERMS'), { ip: '9.9.9.9' });
    expect(first).toMatchObject({ accepted: true, version: LEGAL_VERSION.OWNER_TERMS });
    expect(again.acceptedAt).toBe(first.acceptedAt);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: 'o1', ip: '1.2.3.4', language: 'EN', channel: 'WEB' });
    expect(rows[0].contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0].userAgent).toHaveLength(300);
  });

  it('refuses another account type\'s terms and an old version', async () => {
    const { svc, rows } = make();
    await expect(svc.accept(customer, input('OWNER_TERMS'), {})).rejects.toMatchObject({ code: 'TERMS_NOT_FOR_ACCOUNT' });
    await expect(svc.accept(owner, input('OWNER_TERMS', '2020-01-01'), {})).rejects.toMatchObject({ code: 'TERMS_CHANGED' });
    expect(rows).toHaveLength(0);
  });
});
