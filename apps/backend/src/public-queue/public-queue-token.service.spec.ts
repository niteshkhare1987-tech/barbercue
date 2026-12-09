import { PublicQueueTokenService } from './public-queue-token.service';

interface PrismaMock {
  salon: {
    findUnique: jest.Mock;
    updateMany: jest.Mock;
    findUniqueOrThrow: jest.Mock;
  };
  salonOnboardingApplication: { findUnique: jest.Mock };
}

describe('PublicQueueTokenService', () => {
  let service: PublicQueueTokenService;
  let prisma: PrismaMock;

  beforeEach(() => {
    prisma = {
      salon: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      salonOnboardingApplication: { findUnique: jest.fn() },
    };
    service = new PublicQueueTokenService(prisma as never);
  });

  describe('resolveToken', () => {
    it('returns the salon for a known token', async () => {
      const salon = { id: 's1', name: 'Fresh Cuts', publicQueueToken: 'abc123' };
      prisma.salon.findUnique.mockResolvedValue(salon);
      await expect(service.resolveToken('abc123')).resolves.toBe(salon);
      expect(prisma.salon.findUnique).toHaveBeenCalledWith({ where: { publicQueueToken: 'abc123' } });
    });

    it('returns null for an unknown token, without throwing', async () => {
      prisma.salon.findUnique.mockResolvedValue(null);
      await expect(service.resolveToken('does-not-exist')).resolves.toBeNull();
    });

    it('returns null for an empty token without querying the database', async () => {
      await expect(service.resolveToken('')).resolves.toBeNull();
      expect(prisma.salon.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('resolvePendingApplication', () => {
    it('returns a submitted application whose salon does not exist yet', async () => {
      const app = { salonName: 'Fresh Cuts', status: 'SUBMITTED', salonId: null };
      prisma.salonOnboardingApplication.findUnique.mockResolvedValue(app);
      await expect(service.resolvePendingApplication('tok')).resolves.toBe(app);
      expect(prisma.salonOnboardingApplication.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { publicQueueToken: 'tok' } }),
      );
    });

    it.each([
      ['rejected', { salonName: 'X', status: 'REJECTED', salonId: null }],
      ['already approved (the salon row owns the token)', { salonName: 'X', status: 'APPROVED', salonId: 's1' }],
      ['unknown', null],
    ])('returns null when the application is %s', async (_label, app) => {
      prisma.salonOnboardingApplication.findUnique.mockResolvedValue(app);
      await expect(service.resolvePendingApplication('tok')).resolves.toBeNull();
    });

    it('returns null for an empty token without querying the database', async () => {
      await expect(service.resolvePendingApplication('')).resolves.toBeNull();
      expect(prisma.salonOnboardingApplication.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('getOrCreateToken', () => {
    it('throws SALON_NOT_FOUND for an unknown salon', async () => {
      prisma.salon.findUnique.mockResolvedValue(null);
      await expect(service.getOrCreateToken('missing')).rejects.toMatchObject({ code: 'SALON_NOT_FOUND' });
    });

    it('returns the existing token without generating a new one', async () => {
      prisma.salon.findUnique.mockResolvedValue({ publicQueueToken: 'existing-token' });
      await expect(service.getOrCreateToken('s1')).resolves.toBe('existing-token');
      expect(prisma.salon.updateMany).not.toHaveBeenCalled();
    });

    it('generates and persists a new cryptographically random token when none exists', async () => {
      prisma.salon.findUnique.mockResolvedValue({ publicQueueToken: null });
      prisma.salon.updateMany.mockResolvedValue({ count: 1 });

      const token = await service.getOrCreateToken('s1');

      expect(token).toMatch(/^[0-9a-f]{48}$/); // randomBytes(24).toString('hex')
      expect(prisma.salon.updateMany).toHaveBeenCalledWith({
        where: { id: 's1', publicQueueToken: null },
        data: { publicQueueToken: token },
      });
    });

    it('generates a different token on each call (no fixed/predictable value)', async () => {
      prisma.salon.findUnique.mockResolvedValue({ publicQueueToken: null });
      prisma.salon.updateMany.mockResolvedValue({ count: 1 });

      const a = await service.getOrCreateToken('s1');
      const b = await service.getOrCreateToken('s1');

      expect(a).not.toBe(b);
    });

    it('re-reads and returns the winner\'s token when it loses the race to a concurrent generator', async () => {
      prisma.salon.findUnique.mockResolvedValue({ publicQueueToken: null });
      prisma.salon.updateMany.mockResolvedValue({ count: 0 }); // someone else already claimed it
      prisma.salon.findUniqueOrThrow.mockResolvedValue({ publicQueueToken: 'the-winners-token' });

      await expect(service.getOrCreateToken('s1')).resolves.toBe('the-winners-token');
    });
  });

  describe('buildPublicQueueUrl', () => {
    const ORIGINAL_ENV = { ...process.env };
    afterEach(() => {
      process.env = { ...ORIGINAL_ENV };
    });

    it('uses WEB_BASE_URL when set — never a hard-coded domain', () => {
      process.env.WEB_BASE_URL = 'https://barbercue.example.com';
      expect(service.buildPublicQueueUrl('tok123')).toBe('https://barbercue.example.com/q/tok123');
    });

    it('falls back to localhost only when WEB_BASE_URL is unset (dev default)', () => {
      delete process.env.WEB_BASE_URL;
      expect(service.buildPublicQueueUrl('tok123')).toBe('http://localhost:3001/q/tok123');
    });
  });

  describe('isQueueAvailable', () => {
    it('is available only for an ACTIVE salon that is not closed for today', () => {
      expect(service.isQueueAvailable({ status: 'ACTIVE' as never, isClosedForToday: false })).toBe(true);
      expect(service.isQueueAvailable({ status: 'ACTIVE' as never, isClosedForToday: true })).toBe(false);
      expect(service.isQueueAvailable({ status: 'PENDING' as never, isClosedForToday: false })).toBe(false);
      expect(service.isQueueAvailable({ status: 'SUSPENDED' as never, isClosedForToday: false })).toBe(false);
    });
  });
});
