/**
 * FastQue Pay local demo data, for clicking through the payment flows in a browser with the
 * simulator provider. Synthetic "FastQue Pay Demo" records only.
 *
 * Refuses to run unless DATABASE_URL points at a LOCAL database whose name is PAY_DEMO_SEED_DATABASE
 * (default fastque_pay_qa) and ends in _qa. No passwords are created: browser sessions are minted
 * as refresh tokens and written to PAY_DEMO_SESSION_FILE, which must be outside the repository.
 *
 *   DATABASE_URL=... PAY_DEMO_SESSION_FILE=/path/outside/repo/sessions.json \
 *     npx ts-node --compiler-options '{"module":"CommonJS"}' prisma/seed-pay-demo.ts
 */
import { createHash, randomBytes } from 'crypto';
import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { PrismaClient, type Role } from '@prisma/client';

const allowed = process.env.PAY_DEMO_SEED_DATABASE ?? 'fastque_pay_qa';
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/none');
const dbName = url.pathname.replace(/^\//, '');
if (!['127.0.0.1', 'localhost'].includes(url.hostname) || dbName !== allowed || !dbName.endsWith('_qa')) {
  console.error(`Refusing: seed-pay-demo only runs against a local database named "${allowed}" (must end in _qa).`);
  process.exit(2);
}
const sessionFile = process.env.PAY_DEMO_SESSION_FILE;
const repoRoot = resolve(__dirname, '..', '..', '..');
if (!sessionFile || resolve(sessionFile).toLowerCase().startsWith(repoRoot.toLowerCase())) {
  console.error('Set PAY_DEMO_SESSION_FILE to a path OUTSIDE the repository.');
  process.exit(2);
}

const prisma = new PrismaClient();
const TZ = 'Asia/Kolkata';

async function user(email: string, roles: Array<{ role: Role; salonId?: string | null }>, phone?: string) {
  const u = await prisma.user.upsert({
    where: { email },
    create: { email, status: 'ACTIVE', emailVerifiedAt: new Date(), phone: phone ?? null, phoneVerifiedAt: phone ? new Date() : null },
    update: {},
  });
  for (const r of roles) {
    const exists = await prisma.userRole.findFirst({ where: { userId: u.id, role: r.role, salonId: r.salonId ?? null } });
    if (!exists) await prisma.userRole.create({ data: { userId: u.id, role: r.role, salonId: r.salonId ?? null } });
  }
  return u;
}

async function session(userId: string, audience: 'CUSTOMER' | 'STAFF' | 'ADMIN') {
  const raw = randomBytes(64).toString('hex');
  await prisma.refreshToken.create({
    data: { userId, tokenHash: createHash('sha256').update(raw).digest('hex'), audience, deviceInfo: 'pay-demo-seed', expiresAt: new Date(Date.now() + 2 * 86_400_000) },
  });
  return raw;
}

async function main() {
  const city =
    (await prisma.city.findFirst({ where: { slug: 'pay-demo-city' } })) ??
    (await prisma.city.create({ data: { name: 'Noida', slug: 'pay-demo-city', countryCode: 'IN', state: 'Uttar Pradesh', country: 'India' } }));
  const owner = await user('pay-demo-owner@example.test', []);
  const existing = await prisma.salon.findFirst({ where: { slug: 'fastque-pay-demo-salon' } });
  const salon =
    existing ??
    (await prisma.salon.create({
      data: { ownerUserId: owner.id, name: 'FastQue Pay Demo Salon', slug: 'fastque-pay-demo-salon', cityId: city.id, addressLine: 'Demo Road, Sector 18', status: 'ACTIVE', timezone: TZ, currency: 'INR', serviceBufferMinutes: 0, queueAutoAssignEnabled: false },
    }));
  await user(owner.email!, [{ role: 'SALON_OWNER', salonId: salon.id }]);
  if (!existing) {
    await prisma.operatingHours.createMany({ data: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ salonId: salon.id, dayOfWeek: d, openTime: '00:00', closeTime: '23:59' })) });
    for (const label of ['Chair 1', 'Chair 2']) await prisma.chair.create({ data: { salonId: salon.id, label } });
    const haircut = await prisma.service.create({ data: { salonId: salon.id, name: 'Demo Haircut', price: '400.00', durationMinutes: 30 } });
    for (const label of ['one', 'two']) {
      const s = await user(`pay-demo-stylist-${label}@example.test`, [{ role: 'SALON_STAFF', salonId: salon.id }]);
      await prisma.salonStaff.create({ data: { salonId: salon.id, userId: s.id, displayName: `Demo Stylist ${label}`, roleInSalon: 'BARBER', status: 'ACTIVE', services: { create: [{ serviceId: haircut.id }] } } });
    }
  }
  await prisma.salonPaymentPolicy.upsert({
    where: { salonId: salon.id },
    create: { salonId: salon.id, prepaymentRequirement: 'PARTIAL', prepaymentPercentage: 25, gatewayEnabled: true },
    update: { prepaymentRequirement: 'PARTIAL', prepaymentPercentage: 25, gatewayEnabled: true },
  });
  const customer = await user('pay-demo-customer@example.test', [{ role: 'CUSTOMER' }], '+919000000101');
  const admin = await user('pay-demo-admin@example.test', [{ role: 'PLATFORM_ADMIN' }]);
  const approver = await user('pay-demo-cofounder@example.test', [{ role: 'CO_FOUNDER' }]);
  if (!(await prisma.customerPremiumPlan.findUnique({ where: { id: 'pay-demo-plan' } })))
    await prisma.customerPremiumPlan.create({ data: { id: 'pay-demo-plan', name: 'Demo Premium', priceInr: '299.00', aiCreditsPerYear: 5 } });

  const sessions = {
    note: 'Local QA sessions for fastque_pay_qa only. Never commit. Cookie: barbercue_refresh_token (path /).',
    customer: await session(customer.id, 'CUSTOMER'),
    owner: await session(owner.id, 'STAFF'),
    admin: await session(admin.id, 'ADMIN'),
    cofounder: await session(approver.id, 'ADMIN'),
    salonId: salon.id,
  };
  writeFileSync(sessionFile!, JSON.stringify(sessions, null, 2));
  console.log(`Seeded FastQue Pay demo salon ${salon.id}; sessions written outside the repo.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
