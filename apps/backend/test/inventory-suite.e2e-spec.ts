import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  INVENTORY_REPORT_KEYS,
  Role,
  SalonStatus,
  SessionAudience,
  UserStatus,
  addDays,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';

process.env.JWT_ACCESS_SECRET ??=
  'inventory-e2e-only-jwt-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??=
  'inventory-e2e-only-encryption-secret-not-production';

let disposable = false;
try {
  const url = new URL(process.env.DATABASE_URL ?? '');
  disposable =
    ['127.0.0.1', 'localhost'].includes(url.hostname) &&
    ['owner_ops_chain', 'inventory_certification'].includes(
      decodeURIComponent(url.pathname.slice(1)),
    );
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;

/** The unified inventory, end to end on a disposable local PostgreSQL only. */
maybe('Unified inventory (authenticated disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  const ids: Record<string, string> = {};
  const tok: Record<string, string> = {};
  const today = new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);

  type Method = 'get' | 'post' | 'put' | 'patch';
  const api = (method: Method, path: string, who: string, key?: string) => {
    const req = request(app.getHttpServer())
      [method](`/api/v1/${path}`)
      .set('Authorization', `Bearer ${tok[who]}`);
    if (key) req.set('Idempotency-Key', key);
    return req;
  };
  const inv = (salon = 'one') => `dashboard/salons/${ids[salon]}/inventory`;
  const all = 'dashboard/inventory';
  const key = () => randomUUID();
  const product = (id: string) =>
    prisma.inventoryProduct.findUniqueOrThrow({ where: { id } });
  const stock = async (id: string) => Number((await product(id)).stockOnHand);
  const movements = (id: string) =>
    prisma.inventoryMovement.count({ where: { productId: id } });
  /** Batches must always add up to the stock. */
  const consistent = async (id: string) => {
    const batches = await prisma.inventoryBatch.aggregate({
      where: { productId: id },
      _sum: { remaining: true },
    });
    expect(Number(batches._sum.remaining ?? 0)).toBe(await stock(id));
  };
  const add = async (body: object, who = 'owner', salon = 'one') => {
    const res = await api('post', `${inv(salon)}/quick-add`, who, key())
      .send({
        unit: 'EACH',
        usage: 'PROFESSIONAL',
        quantity: 0,
        costUnknown: false,
        ...body,
      })
      .expect(201);
    return res.body.product.id as string;
  };

  beforeAll(async () => {
    const ref = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const tokens = app.get(TokenService);
    const city = await prisma.city.findFirstOrThrow({});
    const person = async (label: string, role: Role) => {
      const u = await prisma.user.create({
        data: {
          email: `suite-${run}-${label}@example.test`,
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
        },
      });
      ids[label] = u.id;
      tok[label] = tokens.signAccessToken(u.id, [role], SessionAudience.STAFF);
      return u.id;
    };
    const salon = async (label: string, ownerUserId: string) => {
      const s = await prisma.salon.create({
        data: {
          ownerUserId,
          name: `Suite ${label} ${run}`,
          slug: `suite-${label}-${run}`,
          cityId: city.id,
          addressLine: 'Disposable address',
          status: SalonStatus.ACTIVE,
          timezone: 'Asia/Kolkata',
          currency: 'INR',
        },
      });
      ids[label] = s.id;
      await prisma.userRole.create({
        data: { userId: ownerUserId, role: Role.SALON_OWNER, salonId: s.id },
      });
    };
    const owner = await person('owner', Role.SALON_OWNER);
    await salon('one', owner);
    await salon('two', owner);
    await salon('foreign', await person('stranger', Role.SALON_OWNER));
    for (const [label, roleInSalon] of [
      ['manager', 'MANAGER'],
      ['barber', 'BARBER'],
    ] as const) {
      const id = await person(label, Role.SALON_STAFF);
      await prisma.userRole.create({
        data: { userId: id, role: Role.SALON_STAFF, salonId: ids.one },
      });
      ids[`${label}Staff`] = (
        await prisma.salonStaff.create({
          data: {
            salonId: ids.one,
            userId: id,
            displayName: `Suite ${label}`,
            roleInSalon,
          },
        })
      ).id;
    }
    ids.chair = (
      await prisma.chair.create({ data: { salonId: ids.one, label: 'S1' } })
    ).id;
    ids.facial = (
      await prisma.service.create({
        data: {
          salonId: ids.one,
          name: 'Gold Facial',
          durationMinutes: 45,
          price: '900.00',
        },
      })
    ).id;
  });
  afterAll(async () => {
    await app?.close();
  });

  describe('who may do what', () => {
    it('lets owners and managers in, keeps barbers and strangers out, and never crosses branches', async () => {
      const mine = await api('get', `${all}/branches`, 'owner').expect(200);
      expect(mine.body.map((b: { id: string }) => b.id).sort()).toEqual(
        [ids.one, ids.two].sort(),
      );
      const managed = await api('get', `${all}/branches`, 'manager').expect(
        200,
      );
      expect(managed.body).toEqual([
        expect.objectContaining({ id: ids.one, role: 'MANAGER' }),
      ]);
      for (const path of ['purchases', 'counts', 'approvals', 'replenishment'])
        for (const who of ['barber', 'stranger'])
          await api('get', `${inv()}/${path}`, who).expect(403);
      await api('get', `${inv('two')}/purchases`, 'manager').expect(403);
      await api('get', `${all}/overview?salonId=${ids.one}`, 'stranger').expect(
        403,
      );
      await request(app.getHttpServer())
        .get(`/api/v1/${all}/overview`)
        .expect(401);
      // Another shop's product is not found through one's own shop.
      const theirs = await add({ name: 'Foreign wax' }, 'stranger', 'foreign');
      await api('get', `${inv()}/products/${theirs}/detail`, 'owner').expect(
        404,
      );
      await api(
        'post',
        `${inv()}/products/${theirs}/stock-actions`,
        'owner',
        key(),
      )
        .send({ kind: 'CONSUMPTION', quantity: 1 })
        .expect(404);
    });

    it('sends a manager’s write-off to the owner and applies it once on approval', async () => {
      const id = await add({ name: 'Approval oil', quantity: 10, unitCost: 5 });
      const k = key();
      const body = { kind: 'WASTAGE', quantity: 3, reason: 'Spilled' };
      const path = `${inv()}/products/${id}/stock-actions`;
      const asked = await api('post', path, 'manager', k)
        .send(body)
        .expect(201);
      expect(asked.body.status).toBe('PENDING_APPROVAL');
      await api('post', path, 'manager', k).send(body).expect(201);
      expect(await stock(id)).toBe(10);
      expect(
        await prisma.inventoryApproval.count({ where: { productId: id } }),
      ).toBe(1);
      const decide = `${inv()}/approvals/${asked.body.approval.id}/decision`;
      await api('post', decide, 'manager').send({ approve: true }).expect(403);
      await Promise.all(
        [1, 2, 3].map(() =>
          api('post', decide, 'owner').send({ approve: true }).expect(200),
        ),
      );
      expect(await stock(id)).toBe(7);
      await api('post', decide, 'owner').send({ approve: false }).expect(409);
      // The older movements endpoint must not be a way around the approval.
      await api('post', `${inv()}/products/${id}/movements`, 'manager', key())
        .send({
          kind: 'ADJUSTMENT',
          quantity: 1,
          adjustmentDirection: 'DECREASE',
          reason: 'x y z',
        })
        .expect(403);
      // Ordinary use needs no approval; a barber may not touch the shelf at all.
      await api('post', path, 'manager', key())
        .send({ kind: 'CONSUMPTION', quantity: 1 })
        .expect(201);
      await api('post', path, 'barber', key())
        .send({ kind: 'CONSUMPTION', quantity: 1 })
        .expect(403);
      expect(await stock(id)).toBe(6);
      await consistent(id);
    });
  });

  describe('adding products', () => {
    it('adds by hand once, however often the request is repeated', async () => {
      const k = key();
      const body = {
        name: 'Argan serum',
        unit: 'BOTTLE',
        usage: 'BOTH',
        quantity: 4,
        unitCost: 250,
        sellingPrice: 400,
        categoryName: 'Hair',
        supplierName: 'Suite Traders',
        invoiceNumber: 'INV-7',
        batchNumber: 'B1',
        expiryDate: addDays(today, 200),
        reorderThreshold: 2,
      };
      const results = await Promise.all(
        [1, 2, 3, 4].map(() =>
          api('post', `${inv()}/quick-add`, 'owner', k).send(body),
        ),
      );
      expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
      const productIds = new Set(results.map((r) => r.body.product.id));
      expect(productIds.size).toBe(1);
      const id = [...productIds][0] as string;
      expect(await stock(id)).toBe(4);
      expect(await movements(id)).toBe(1);
      await api('post', `${inv()}/quick-add`, 'owner', k)
        .send({ ...body, quantity: 5 })
        .expect(409);
      const d = await api(
        'get',
        `${inv()}/products/${id}/detail`,
        'owner',
      ).expect(200);
      expect(d.body.grossProfit).toEqual({ amount: '150.00', percent: 37.5 });
      expect(d.body.lastPurchase).toMatchObject({
        supplierName: 'Suite Traders',
        invoiceNumber: 'INV-7',
      });
      expect(d.body.batches[0]).toMatchObject({ batchNumber: 'B1' });
    });

    it('finds duplicates by name, spelling, SKU and barcode', async () => {
      const id = await add({
        name: 'Loreal Shampoo 500 ml',
        sku: 'lor-500',
        barcode: '4006381333931',
      });
      const find = async (q: string) =>
        (
          await api('get', `${inv()}/duplicates?${q}`, 'owner').expect(200)
        ).body.map((d: { id: string; match: string }) => [d.id, d.match]);
      expect(await find('barcode=4006381333931')).toEqual([[id, 'BARCODE']]);
      expect(await find('sku=LOR-500')).toEqual([[id, 'SKU']]);
      expect(await find('name=shampoo%20loreal%20500%20ml')).toEqual([
        [id, 'NAME'],
      ]);
      expect(await find('name=Lorael%20Shampoo%20500%20ml')).toEqual([
        [id, 'SIMILAR'],
      ]);
      expect(await find('name=Loreal%20Shampoo%20200%20ml')).toEqual([]);
      const again = await api('post', `${inv()}/quick-add`, 'owner', key())
        .send({
          name: 'Another name',
          unit: 'EACH',
          usage: 'PROFESSIONAL',
          quantity: 0,
          barcode: '4006381333931',
        })
        .expect(409);
      expect(again.body.error.code).toBe('INVENTORY_DUPLICATE_PRODUCT');
      await api('post', `${inv()}/quick-add`, 'owner', key())
        .send({
          name: 'Bad code',
          unit: 'EACH',
          usage: 'PROFESSIONAL',
          quantity: 0,
          barcode: '4006381333930',
        })
        .expect(400);
      // Two phones adding the same thing at the same moment: one wins.
      const race = await Promise.all(
        [1, 2].map(() =>
          api('post', `${inv()}/quick-add`, 'owner', key()).send({
            name: 'Race cream',
            unit: 'EACH',
            usage: 'PROFESSIONAL',
            quantity: 1,
            unitCost: 1,
          }),
        ),
      );
      expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    });

    it('keeps an unknown cost unknown until the owner fills it in, once', async () => {
      await api('post', `${inv()}/quick-add`, 'owner', key())
        .send({ name: 'No cost', unit: 'EACH', usage: 'RETAIL', quantity: 3 })
        .expect(400);
      const id = await add({
        name: 'Mystery gel',
        quantity: 3,
        costUnknown: true,
      });
      expect((await product(id)).costUnknown).toBe(true);
      const set = (who: string) =>
        api('put', `${inv()}/products/${id}/cost`, who).send({ unitCost: 40 });
      await set('manager').expect(403);
      await set('owner').expect(200);
      await set('owner').expect(409);
      expect(Number((await product(id)).averageUnitCost)).toBe(40);
      expect(await stock(id)).toBe(3);
    });

    it('keeps the full price of a box that does not divide evenly, once per request', async () => {
      const id = await add({ name: 'Box of three', quantity: 0 });
      const k = key();
      for (let i = 0; i < 2; i++)
        await api('post', `${inv()}/products/${id}/movements`, 'owner', k)
          .send({ kind: 'PURCHASE', quantity: 3, unitCost: 33.3333 })
          .expect((r) => expect(r.status).toBeLessThan(300));
      expect(await stock(id)).toBe(3);
      expect(Number((await product(id)).averageUnitCost)).toBe(33.3333);
    });

    it('edits details without ever touching the stock', async () => {
      const id = await add({ name: 'Edit me', quantity: 5, unitCost: 10 });
      const path = `${inv()}/products/${id}/detail`;
      await api('patch', path, 'manager')
        .send({ brand: 'Acme', reorderThreshold: 3, sellingPrice: 25 })
        .expect(200);
      await api('patch', path, 'owner').send({ stockOnHand: 99 }).expect(400);
      expect(await stock(id)).toBe(5);
      expect((await product(id)).brand).toBe('Acme');
    });

    it('previews and imports a file, reporting bad rows and importing twice only once', async () => {
      const csv = [
        'Name,Unit,Quantity,Unit cost,Usage,Expiry,Colour',
        `Import wax ${run},kg,2.5,300,Salon,31/12/2030,red`,
        `Import oil ${run},ml,500,,Both,,`,
        ',pcs,1,5,Salon,,',
        `Import bad ${run},pcs,many,5,Salon,,`,
        `Import wax ${run},kg,1,300,Salon,,`,
        'Edit me,pcs,9,5,Salon,,',
      ].join('\n');
      const file = Buffer.from(csv);
      const preview = await api(
        'post',
        `${inv()}/stock-import/preview`,
        'manager',
      )
        .attach('file', file, 'stock.csv')
        .expect(200);
      expect(preview.body.totals).toEqual({ create: 2, exists: 1, error: 3 });
      expect(preview.body.ignoredColumns).toEqual(['Colour']);
      expect(preview.body.rows[0]).toMatchObject({
        unit: 'KILOGRAM',
        quantity: 2.5,
        action: 'CREATE',
      });
      const commit = (fileHash: string) =>
        api('post', `${inv()}/stock-import/commit`, 'manager')
          .field('fileHash', fileHash)
          .attach('file', file, 'stock.csv');
      await commit('wrong').expect(409);
      const done = await commit(preview.body.fileHash).expect(200);
      expect(done.body).toMatchObject({ created: 2, failed: [] });
      const twice = await commit(preview.body.fileHash).expect(200);
      expect(twice.body.created).toBe(0);
      const wax = await prisma.inventoryProduct.findFirstOrThrow({
        where: { salonId: ids.one, name: `Import wax ${run}` },
      });
      expect(Number(wax.stockOnHand)).toBe(2.5);
      await consistent(wax.id);
      expect(
        await stock(
          (
            await prisma.inventoryProduct.findFirstOrThrow({
              where: { salonId: ids.one, name: 'Edit me' },
            })
          ).id,
        ),
      ).toBe(5);
    });

    it('reads an invoice photo into a draft and saves nothing', async () => {
      const before = await prisma.inventoryProduct.count();
      const lines = [
        'SHREE BEAUTY SUPPLY',
        'Invoice No: SB-1042',
        'Date: 05/11/2026',
        'Gold Facial Kit 12 450.00 5400.00',
        'Hair Spa Cream 6 320.00 1920.00',
        'Grand Total 7320.00',
      ];
      const png = await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="700"><rect width="100%" height="100%" fill="white"/>${lines
            .map(
              (l, i) =>
                `<text x="60" y="${100 + i * 95}" font-family="Arial, DejaVu Sans, sans-serif" font-size="46">${l}</text>`,
            )
            .join('')}</svg>`,
        ),
      )
        .png()
        .toBuffer();
      const draft = await api('post', `${inv()}/invoice-draft`, 'manager')
        .attach('file', png, 'invoice.png')
        .expect(200);
      expect(draft.body).toMatchObject({
        invoiceNumber: 'SB-1042',
        invoiceDate: '2026-11-05',
        total: 7320,
      });
      expect(draft.body.lines[0]).toMatchObject({
        name: 'Gold Facial Kit',
        quantity: 12,
        unitPrice: 450,
        checked: true,
      });
      expect(await prisma.inventoryProduct.count()).toBe(before);
      await api('post', `${inv()}/invoice-draft`, 'manager')
        .attach('file', Buffer.from('not a picture'), 'x.png')
        .expect(400);
    }, 60000);
  });

  describe('purchases', () => {
    it('turns 2 boxes of 6 kits into 12 kits, received in parts, once per request', async () => {
      const id = await add({ name: 'Gold kit', unit: 'KIT' });
      const supplier = await api('post', `${inv()}/suppliers`, 'owner')
        .send({ name: `Kit House ${run}`, phone: '9876543210' })
        .expect(201);
      const k = key();
      const body = {
        supplierId: supplier.body.id,
        status: 'ORDERED',
        invoiceNumber: 'KH-1',
        lines: [
          {
            productId: id,
            purchaseUnitName: 'Box',
            purchaseQuantity: 2,
            unitsPerPurchaseUnit: 6,
            purchaseUnitPrice: 600,
            gstRatePercent: 18,
          },
        ],
      };
      const [a, b] = await Promise.all(
        [1, 2].map(() =>
          api('post', `${inv()}/purchases`, 'manager', k).send(body),
        ),
      );
      const po = a.body.purchase ?? a.body;
      expect((b.body.purchase ?? b.body).id).toBe(po.id);
      expect(po.total).toBe('1416.00');
      expect(po.items[0].quantity).toBe('12.000');
      // An order is not stock and owes nothing.
      expect(await stock(id)).toBe(0);
      expect(po.outstanding).toBe('0.00');
      const itemId = po.items[0].id as string;
      const receive = (rk: string, quantity: number) =>
        api('post', `${inv()}/purchases/${po.id}/receive`, 'manager', rk).send({
          lines: [{ itemId, quantity, expiryDate: addDays(today, 90) }],
        });
      const rk = key();
      const parts = await Promise.all([1, 2, 3].map(() => receive(rk, 5)));
      expect(parts.every((r) => r.status === 201)).toBe(true);
      expect(await stock(id)).toBe(5);
      const get = async () => {
        const r = await api(
          'get',
          `${inv()}/purchases/${po.id}`,
          'owner',
        ).expect(200);
        return r.body as {
          status: string;
          outstanding: string;
          paid: string;
          returned: string;
        };
      };
      expect((await get()).status).toBe('PARTIALLY_RECEIVED');
      await receive(key(), 8).expect(409);
      await receive(key(), 7).expect(201);
      expect(await stock(id)).toBe(12);
      expect((await get()).status).toBe('RECEIVED');
      expect(Number((await product(id)).averageUnitCost)).toBe(118);
      expect((await get()).outstanding).toBe('1416.00');

      const pay = (pk: string, amount: number) =>
        api('post', `${inv()}/purchases/${po.id}/payments`, 'owner', pk).send({
          amount,
          method: 'UPI',
        });
      const pk = key();
      await Promise.all([pay(pk, 1000), pay(pk, 1000)]);
      expect((await get()).outstanding).toBe('416.00');
      await pay(key(), 5000).expect(409);
      const back = {
        lines: [{ itemId, quantity: 2 }],
        reason: 'Torn packets',
      };
      await api('post', `${inv()}/purchases/${po.id}/returns`, 'owner', key())
        .send(back)
        .expect(201);
      expect(await stock(id)).toBe(10);
      expect((await get()).outstanding).toBe('180.00');
      await consistent(id);

      const file = await api(
        'post',
        `${inv()}/purchases/${po.id}/attachments`,
        'owner',
      ).attach('file', Buffer.from('%PDF-1.4 test %%EOF'), 'bill.pdf');
      expect([201, 503]).toContain(file.status);
      const s = await api(
        'get',
        `${inv()}/suppliers/${supplier.body.id}/summary`,
        'owner',
      ).expect(200);
      expect(s.body.outstanding).toBe('180.00');
      expect(s.body.priceHistory[0].unitCost).toBe('118.00');
      const o = await api(
        'get',
        `${all}/overview?salonId=${ids.one}`,
        'owner',
      ).expect(200);
      expect(o.body.attention).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'PAYMENT', amount: '180.00' }),
        ]),
      );
    });

    it('receives a direct delivery straight away and refuses another shop’s supplier', async () => {
      const id = await add({ name: 'Direct foil' });
      const line = {
        productId: id,
        purchaseQuantity: 3,
        purchaseUnitPrice: 20,
      };
      const r = await api('post', `${inv()}/purchases`, 'owner', key())
        .send({ status: 'RECEIVED', lines: [line] })
        .expect(201);
      expect((r.body.purchase ?? r.body).status).toBe('RECEIVED');
      expect(await stock(id)).toBe(3);
      const foreign = await prisma.inventorySupplier.create({
        data: { salonId: ids.foreign, name: 'F', normalizedName: 'f' },
      });
      await api('post', `${inv()}/purchases`, 'owner', key())
        .send({ status: 'ORDERED', supplierId: foreign.id, lines: [line] })
        .expect(404);
    });
  });

  describe('expiry, write-offs and concurrency', () => {
    it('uses the earliest expiry first, never uses expired stock, and writes it off by batch', async () => {
      const id = await add({
        name: 'Peel mask',
        quantity: 4,
        unitCost: 10,
        expiryDate: addDays(today, 40),
      });
      const buy = (quantity: number, days: number) =>
        api('post', `${inv()}/purchases`, 'owner', key())
          .send({
            status: 'RECEIVED',
            lines: [
              {
                productId: id,
                purchaseQuantity: quantity,
                purchaseUnitPrice: 10,
                expiryDate: addDays(today, days),
              },
            ],
          })
          .expect(201);
      await buy(3, 10);
      await buy(2, -5);
      const path = `${inv()}/products/${id}`;
      const detail = async () =>
        (await api('get', `${path}/detail`, 'owner').expect(200)).body;
      let d = await detail();
      expect(d.row).toMatchObject({
        stockOnHand: '9.000',
        usableStock: '7.000',
        expiredStock: '2.000',
      });
      await api('post', `${path}/stock-actions`, 'owner', key())
        .send({ kind: 'CONSUMPTION', quantity: 4 })
        .expect(201);
      d = await detail();
      const left = Object.fromEntries(
        d.batches.map((b: { useBy: string; remaining: string }) => [
          b.useBy,
          b.remaining,
        ]),
      );
      expect(left).toEqual({
        [addDays(today, -5)]: '2.000',
        [addDays(today, 40)]: '3.000',
      });
      await api('post', `${path}/stock-actions`, 'owner', key())
        .send({ kind: 'CONSUMPTION', quantity: 4 })
        .expect(409);
      const expired = d.batches.find((b: { expired: boolean }) => b.expired);
      await api('post', `${path}/stock-actions`, 'owner', key())
        .send({
          kind: 'EXPIRY',
          quantity: 2,
          reason: 'Past date',
          batchId: expired.id,
        })
        .expect(201);
      expect(await stock(id)).toBe(3);
      await consistent(id);
      // Opening one jar splits its batch and shortens only that jar's life.
      await api('patch', `${path}/detail`, 'owner')
        .send({ shelfLifeAfterOpeningDays: 7 })
        .expect(200);
      const batch = (await detail()).batches[0];
      const after = await api('patch', `${inv()}/batches/${batch.id}`, 'owner')
        .send({ openedOn: today, openedQuantity: 1 })
        .expect(200);
      expect(
        after.body.map((b: { useBy: string; remaining: string }) => [
          b.useBy,
          b.remaining,
        ]),
      ).toEqual([
        [addDays(today, 7), '1.000'],
        [addDays(today, 40), '2.000'],
      ]);
      await consistent(id);
    });

    it('never goes below zero when many people take stock at once', async () => {
      const id = await add({ name: 'Rush gel', quantity: 5, unitCost: 1 });
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          api('post', `${inv()}/products/${id}/stock-actions`, 'owner', key())
            .send({ kind: 'CONSUMPTION', quantity: 1 })
            .then((r) => r.status),
        ),
      );
      expect(results.filter((s) => s === 201)).toHaveLength(5);
      expect(results.filter((s) => s === 409)).toHaveLength(7);
      expect(await stock(id)).toBe(0);
      await consistent(id);
      // The same tap sent again while the first is still running counts once.
      const again = await add({ name: 'Tap gel', quantity: 5, unitCost: 1 });
      const k = key();
      await Promise.all(
        Array.from({ length: 6 }, () =>
          api('post', `${inv()}/products/${again}/stock-actions`, 'owner', k)
            .send({ kind: 'CONSUMPTION', quantity: 2 })
            .expect(201),
        ),
      );
      expect(await stock(again)).toBe(3);
    });
  });

  describe('services', () => {
    it('deducts a recipe once, keeps its version, and returns nothing that was used up', async () => {
      const category = await api('post', `${inv()}/categories`, 'owner')
        .send({ name: `Facial ${run}` })
        .expect(201);
      const id = await add({
        name: 'Facial pack',
        quantity: 10,
        unitCost: 50,
        categoryId: category.body.id,
      });
      const recipe = (quantity: number) =>
        api('put', `${inv()}/service-recipes/${ids.facial}`, 'owner')
          .send({
            lines: [
              {
                inventoryCategoryId: category.body.id,
                quantity,
                unit: 'EACH',
                defaultProductId: id,
                autoDeduct: true,
              },
            ],
          })
          .expect(200);
      await recipe(1);
      const entry = await prisma.queueEntry.create({
        data: {
          salonId: ids.one,
          serviceId: ids.facial,
          source: 'WALK_IN',
          tokenNumber: 901,
          status: 'IN_SERVICE',
          contactName: 'Suite customer',
          assignedStaffId: ids.barberStaff,
          assignedChairId: ids.chair,
          serviceStartedAt: new Date(),
        },
      });
      const session = await prisma.serviceSession.create({
        data: {
          queueEntryId: entry.id,
          staffId: ids.barberStaff,
          chairId: ids.chair,
          serviceId: ids.facial,
        },
      });
      const done = await Promise.all(
        [1, 2].map(() =>
          api(
            'post',
            `dashboard/service-sessions/${session.id}/complete`,
            'barber',
          ).send({}),
        ),
      );
      expect(done.some((r) => r.status < 300)).toBe(true);
      // The deduction follows completion; wait for it, then a little longer for a wrong second one.
      for (let i = 0; i < 50 && (await stock(id)) === 10; i += 1)
        await new Promise((r) => setTimeout(r, 100));
      await new Promise((r) => setTimeout(r, 300));
      expect(await stock(id)).toBe(9);
      const usage = await prisma.serviceUsage.findFirstOrThrow({
        where: { queueEntryId: entry.id },
        include: { recipeVersion: true },
      });
      const version = usage.recipeVersionId;
      expect(version).toBeTruthy();
      await recipe(3);
      expect(
        (
          await prisma.serviceUsage.findUniqueOrThrow({
            where: { id: usage.id },
          })
        ).recipeVersionId,
      ).toBe(version);
      await api('post', `${inv()}/service-usage/${usage.id}/reverse`, 'owner')
        .send({ reason: 'Customer was refunded', restoreStock: false })
        .expect(200);
      expect(await stock(id)).toBe(9);
      const report = await api(
        'get',
        `${all}/reports/services?salonId=${ids.one}`,
        'owner',
      ).expect(200);
      expect(report.body.rows[0]).toMatchObject({
        service: 'Gold Facial',
        times: 1,
        cost: '50.00',
        income: '900.00',
        profit: '850.00',
      });
      const plan = await api('get', `${inv()}/replenishment`, 'owner').expect(
        200,
      );
      expect(plan.body.capacity).toEqual([
        expect.objectContaining({ serviceId: ids.facial, possible: 3 }),
      ]);
    });
  });

  describe('counter sales', () => {
    it('sells once, refuses salon-only stock, and restocks only what the shop says', async () => {
      const id = await add({
        name: 'Retail wax',
        usage: 'RETAIL',
        quantity: 10,
        unitCost: 60,
        sellingPrice: 100,
      });
      const pro = await add({ name: 'Salon only', quantity: 5, unitCost: 1 });
      const sell = (k: string, productId: string, quantity: number) =>
        api('post', `${inv()}/retail-sales`, 'manager', k).send({
          lines: [{ productId, quantity, unitPrice: 100 }],
          paymentMethod: 'CASH',
        });
      await sell(key(), pro, 1).expect(409);
      await sell(key(), id, 11).expect(409);
      const k = key();
      const [a] = await Promise.all([sell(k, id, 4), sell(k, id, 4)]);
      expect(a.status).toBe(201);
      expect(await stock(id)).toBe(6);
      const sale = a.body.sale;
      expect(sale.total).toBe('400.00');
      const itemId = sale.items[0].id as string;
      const giveBack = (
        rk: string,
        quantity: number,
        restock: boolean,
        refundAmount: number,
      ) =>
        api(
          'post',
          `${inv()}/retail-sales/${sale.id}/returns`,
          'manager',
          rk,
        ).send({
          lines: [{ itemId, quantity, restock }],
          refundAmount,
          reason: 'Changed mind',
        });
      await giveBack(key(), 1, false, 100).expect(201);
      expect(await stock(id)).toBe(6);
      const rk = key();
      await Promise.all([
        giveBack(rk, 1, true, 100),
        giveBack(rk, 1, true, 100),
      ]);
      expect(await stock(id)).toBe(7);
      await giveBack(key(), 3, true, 0).expect(409);
      await giveBack(key(), 1, true, 201).expect(409);
      await consistent(id);
      const r = await api(
        'get',
        `${all}/reports/retail?salonId=${ids.one}`,
        'owner',
      ).expect(200);
      expect(
        r.body.rows.find(
          (x: { product: string }) => x.product === 'Retail wax',
        ),
      ).toMatchObject({
        quantity: '2.000',
        sales: '200.00',
        cost: '180.00',
        profit: '20.00',
      });
    });
  });

  describe('counting', () => {
    it('needs a reason, waits for the owner, and posts only the difference found', async () => {
      const id = await add({ name: 'Count me', quantity: 10, unitCost: 20 });
      const lines = [{ productId: id, countedQuantity: 8 }];
      const made = await api('post', `${inv()}/counts`, 'manager', key())
        .send({ lines })
        .expect(201);
      const path = `${inv()}/counts/${made.body.count.id}`;
      await api('post', `${path}/submit`, 'manager').expect(400);
      await api('put', path, 'manager')
        .send({ lines: [{ ...lines[0], reason: 'Two missing' }] })
        .expect(200);
      await api('post', `${path}/submit`, 'manager').expect(200);
      expect(await stock(id)).toBe(10);
      await api('post', `${path}/approve`, 'manager').expect(403);
      // Sold between counting and approval: that sale must not be counted as missing too.
      await api('post', `${inv()}/products/${id}/stock-actions`, 'owner', key())
        .send({ kind: 'CONSUMPTION', quantity: 3 })
        .expect(201);
      await Promise.all(
        [1, 2].map(() => api('post', `${path}/approve`, 'owner').expect(200)),
      );
      expect(await stock(id)).toBe(5);
      await consistent(id);
      const r = await api(
        'get',
        `${all}/reports/reconciliation?salonId=${ids.one}`,
        'owner',
      ).expect(200);
      expect(r.body.rows[0]).toMatchObject({
        product: 'Count me',
        kind: 'COUNT',
        difference: '-2.000',
        value: '-40.00',
        reason: 'Two missing',
      });
    });
  });

  describe('branches', () => {
    it('moves stock only on dispatch and receipt, with batches, shortages and cancellation', async () => {
      const id = await add({
        name: 'Travel cream',
        quantity: 10,
        unitCost: 30,
        expiryDate: addDays(today, 60),
      });
      const send = (who: string, toSalonId: string, k = key()) =>
        api('post', `${inv()}/branch-transfers`, who, k).send({
          toSalonId,
          lines: [{ productId: id, quantity: 4 }],
        });
      await send('owner', ids.foreign).expect(403);
      await send('manager', ids.two).expect(403);
      await send('owner', ids.one).expect(400);
      const k = key();
      const [a] = await Promise.all([
        send('owner', ids.two, k),
        send('owner', ids.two, k),
      ]);
      expect(a.status).toBe(201);
      expect(await stock(id)).toBe(6);
      const t = a.body.transfer;
      const twin = await prisma.inventoryProduct.findFirstOrThrow({
        where: { salonId: ids.two, name: 'Travel cream' },
      });
      expect(await stock(twin.id)).toBe(0);
      const receive = (rk: string, body: object, salon = 'two') =>
        api(
          'post',
          `${inv(salon)}/branch-transfers/${t.id}/receive`,
          'owner',
          rk,
        ).send(body);
      const itemId = t.items[0].id as string;
      // Only the receiving branch receives.
      await receive(key(), { lines: [{ itemId, quantity: 1 }] }, 'one').expect(
        404,
      );
      const rk = key();
      await Promise.all(
        [1, 2].map(() =>
          receive(rk, { lines: [{ itemId, quantity: 3 }] }).expect(200),
        ),
      );
      expect(await stock(twin.id)).toBe(3);
      await receive(key(), { lines: [{ itemId, quantity: 2 }] }).expect(409);
      await receive(key(), {
        lines: [{ itemId, quantity: 0 }],
        close: true,
      }).expect(400);
      await receive(key(), {
        lines: [{ itemId, quantity: 0, discrepancyReason: 'Broken jar' }],
        close: true,
      }).expect(200);
      expect(
        (
          await prisma.inventoryBatch.findFirstOrThrow({
            where: { productId: twin.id },
          })
        ).expiryDate
          ?.toISOString()
          .slice(0, 10),
      ).toBe(addDays(today, 60));
      expect(Number((await product(twin.id)).averageUnitCost)).toBe(30);
      const losses = await api(
        'get',
        `${all}/reports/losses?salonId=${ids.one}`,
        'owner',
      ).expect(200);
      expect(losses.body.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'TRANSFER_SHORT', cost: '30.00' }),
        ]),
      );
      const second = await send('owner', ids.two).expect(201);
      expect(await stock(id)).toBe(2);
      await Promise.all(
        [1, 2].map(() =>
          api(
            'post',
            `${inv()}/branch-transfers/${second.body.transfer.id}/cancel`,
            'owner',
          ).expect(200),
        ),
      );
      expect(await stock(id)).toBe(6);
      await consistent(id);
      await consistent(twin.id);
      const d = await api(
        'get',
        `${inv()}/products/${id}/detail`,
        'owner',
      ).expect(200);
      expect(d.body.branchStock).toEqual([
        expect.objectContaining({ salonId: ids.two, stockOnHand: '3.000' }),
      ]);
    });
  });

  describe('overview, activity and reports', () => {
    it('adds up to the ledger and filters by what was asked', async () => {
      const [{ value }] = await prisma.$queryRaw<Array<{ value: string }>>`
        SELECT ROUND(SUM(ROUND("stockOnHand" * "averageUnitCost", 2)), 2)::text AS "value"
        FROM "inventory_products" WHERE "salonId" = ${ids.one}`;
      const o = await api(
        'get',
        `${all}/overview?salonId=${ids.one}`,
        'manager',
      ).expect(200);
      expect(o.body.stockValue).toBe(value);
      const both = await api('get', `${all}/overview`, 'owner').expect(200);
      expect(Number(both.body.stockValue)).toBeCloseTo(Number(value) + 90, 2);
      const v = await api(
        'get',
        `${all}/reports/valuation?salonId=${ids.one}`,
        'owner',
      ).expect(200);
      expect(v.body.totals.value).toBe(value);
      for (const status of ['LOW', 'OUT', 'EXPIRING', 'EXPIRED']) {
        const list = await api(
          'get',
          `${all}/stock?salonId=${ids.one}&status=${status}&limit=100`,
          'owner',
        ).expect(200);
        expect(list.body.total).toBe(list.body.counts[status]);
        expect(list.body.items).toHaveLength(list.body.total);
      }
      const sold = await api(
        'get',
        `${all}/activity?salonId=${ids.one}&group=SOLD`,
        'owner',
      ).expect(200);
      expect(sold.body.items).toEqual([
        expect.objectContaining({ kind: 'SALE', productName: 'Retail wax' }),
      ]);
    });

    it('gives every report as a table, Excel and PDF, and says so when there is nothing', async () => {
      for (const k of INVENTORY_REPORT_KEYS) {
        const r = await api('get', `${all}/reports/${k}`, 'owner').expect(200);
        expect(r.body.key).toBe(k);
        for (const [format, magic] of [
          ['xlsx', 'PK'],
          ['pdf', '%PDF'],
        ]) {
          const file = await api(
            'get',
            `${all}/reports/${k}/export?format=${format}&language=hi`,
            'owner',
          )
            .buffer(true)
            .parse((res, done) => {
              const parts: Buffer[] = [];
              res.on('data', (c: Buffer) => parts.push(c));
              res.on('end', () => done(null, Buffer.concat(parts)));
            })
            .expect(200);
          expect(
            (file.body as Buffer).subarray(0, magic.length).toString('latin1'),
          ).toBe(magic);
        }
      }
      const empty = await api(
        'get',
        `${all}/reports/fast-movers?from=2020-01-01&to=2020-01-31`,
        'owner',
      ).expect(200);
      expect(empty.body).toMatchObject({
        rows: [],
        notes: ['INSUFFICIENT_DATA'],
      });
      await api('get', `${all}/reports/nonsense`, 'owner').expect(400);
      await api(
        'get',
        `${all}/reports/valuation?salonId=${ids.one}`,
        'barber',
      ).expect(403);
    }, 60000);
  });
});
