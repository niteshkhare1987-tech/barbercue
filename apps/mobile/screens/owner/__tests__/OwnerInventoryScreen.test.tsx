import React from 'react';
import { Alert } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { InventoryUnit } from '@barbercue/shared';
import OwnerInventoryScreen from '../OwnerInventoryScreen';
import OwnerInventoryPageScreen from '../OwnerInventoryPageScreen';
import type { InventoryPageParams } from '../../../navigation/inventory-pages';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback]),
  useIsFocused: () => true,
  StackActions: { push: (name: string, params: unknown) => ({ push: name, params }), replace: (name: string, params: unknown) => ({ replace: name, params }) },
}));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../../../lib/salon-context', () => ({ useSalon: () => ({ selectedSalonId: 'salon-1' }) }));
jest.mock('../../../lib/language-context', () => ({ useLanguage: () => ({ language: mockLanguage }) }));
jest.mock('../../../lib/api', () => ({
  apiFetch: jest.fn(),
  apiUploadImage: jest.fn(),
  apiDownloadFile: jest.fn(),
  ApiError: class ApiError extends Error { constructor(...args: [number, { error: { message: string } }]) { super(args[1].error.message); Object.assign(this, args[1].error); } },
}));
let mockKeys = 0;
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: jest.fn(() => `key-${++mockKeys}`) }));
let mockLanguage = 'EN';

const { apiFetch, apiUploadImage, ApiError } = jest.requireMock('../../../lib/api') as { apiFetch: jest.Mock; apiUploadImage: jest.Mock; ApiError: new (s: number, b: object) => Error };
const branch = (id = 'salon-1', role = 'OWNER') => ({ id, name: id === 'salon-1' ? 'First shop' : 'Second shop', currency: 'INR', role });
const row = (over: object = {}) => ({ id: 'product-1', salonId: 'salon-1', salonName: 'First shop', name: 'Synthetic shampoo', brand: null, sku: null, barcode: null, imageUrl: null, category: null, supplier: null, usage: 'BOTH', unit: 'EACH', customUnitName: null, stockOnHand: '3', usableStock: '3', expiredStock: '0', reorderThreshold: '1', level: 'OK', nextExpiry: null, expiringSoon: false, averageUnitCost: '2.00', costUnknown: false, value: '6.00', sellingPrice: '5.00', isActive: true, ...over });
const product = { id: 'product-1', salonId: 'salon-1', name: 'Synthetic shampoo', sku: null, unit: 'EACH', stockOnHand: '3', averageUnitCost: '2.00', reorderThreshold: '1', isLowStock: false, isActive: true, category: null, supplier: null, usage: 'BOTH', updatedAt: '2026-11-04T00:00:00.000Z' };
const overview = { branches: [branch()], currency: 'INR', stockValue: '6.00', unknownCostProducts: 0, totals: { products: 1, low: 0, out: 0, expiring: 0, expired: 0 }, attention: [], purchaseList: [], recent: [] };
const list = (items: object[]) => ({ items, total: items.length, counts: { ALL: items.length, LOW: 0, OUT: 0, EXPIRING: 0, EXPIRED: 0 }, categories: [], brands: [], suppliers: [] });

let branches: object[];
let answers: [RegExp, unknown][];
const calls = (part: string) => apiFetch.mock.calls.filter(([p, o]) => String(p).includes(part) && o?.method && o.method !== 'GET');
beforeEach(() => {
  jest.clearAllMocks();
  mockLanguage = 'EN';
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  branches = [branch()];
  answers = [];
  apiFetch.mockImplementation((path: string) => {
    const hit = answers.find(([re]) => re.test(path));
    if (hit) return typeof hit[1] === 'function' ? (hit[1] as (p: string) => unknown)(path) : Promise.resolve(hit[1]);
    if (path === 'dashboard/inventory/branches') return Promise.resolve(branches);
    if (path.startsWith('dashboard/inventory/overview')) return Promise.resolve(overview);
    if (path.startsWith('dashboard/inventory/stock')) return Promise.resolve(list([row()]));
    if (path.startsWith('dashboard/inventory/activity')) return Promise.resolve({ items: [], hasMore: false, actors: [] });
    if (path.includes('/duplicates')) return Promise.resolve([]);
    if (path.endsWith('/products/product-1')) return Promise.resolve(product);
    return Promise.resolve({ items: [], hasMore: false, nextCursor: null });
  });
});
afterEach(() => jest.restoreAllMocks());

const nav = () => ({ navigate: jest.fn(), goBack: jest.fn(), canGoBack: () => true, dispatch: jest.fn(), setParams: jest.fn(), getParent: () => ({ navigate: jest.fn() }) });
const home = async (params?: object) => { const navigation = nav(); return { navigation, ...(await render(<OwnerInventoryScreen navigation={navigation as never} route={{ key: 'k', name: 'OwnerInventory', params } as never} />)) }; };
const open = async (params: InventoryPageParams) => { const navigation = nav(); return { navigation, ...(await render(<OwnerInventoryPageScreen navigation={navigation as never} route={{ key: 'k', name: 'OwnerInventoryPage', params: { salonId: 'salon-1', ...params } } as never} />)) }; };

describe('Inventory home', () => {
  it('shows the figures of the chosen shop and opens the filtered products behind a tile', async () => {
    const v = await home();
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('dashboard/inventory/overview?salonId=salon-1'));
    await waitFor(() => expect(v.getByText(/₹\s?6(\.00)?$/)).toBeTruthy());
    await fireEvent.press(v.getByLabelText(/Low stock/));
    await waitFor(() => expect(apiFetch.mock.calls.some(([p]) => /inventory\/stock\?.*status=LOW/.test(p))).toBe(true));
  });

  it('keeps every section of the module within reach', async () => {
    const v = await home();
    await waitFor(() => expect(v.getByText('Manage')).toBeTruthy());
    for (const name of ['Overview', 'Products', 'Activity', 'Scan barcode', 'Add product', 'Purchases', 'Stock count', 'Categories', 'Suppliers', 'Service recipes', 'Product usage', 'Predictions', 'Reports', 'Wastage & returns', 'Retail sales']) expect(v.getAllByText(name).length).toBeGreaterThan(0);
    expect(v.queryByText('Transfers')).toBeNull(); // one shop has nowhere to send stock
    expect(v.queryByText('All branches')).toBeNull();
    await fireEvent.press(v.getByText('Service recipes'));
    expect(v.navigation.navigate).toHaveBeenCalledWith({ name: 'OwnerInventoryPage', params: { page: 'recipes', salonId: 'salon-1' }, merge: false });
  });

  it('offers branches and transfers only to someone with several', async () => {
    branches = [branch(), branch('salon-2')];
    const v = await home();
    await waitFor(() => expect(v.getByText('Transfers')).toBeTruthy());
    await fireEvent.press(v.getByText('All branches'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('dashboard/inventory/overview'));
  });

  it('opens on low stock when it comes from the low-stock alert', async () => {
    const v = await home({ lowStock: true });
    await waitFor(() => expect(apiFetch.mock.calls.some(([p]) => /inventory\/stock\?.*status=LOW/.test(p))).toBe(true));
    expect(v.navigation.setParams).toHaveBeenCalledWith({ lowStock: undefined });
  });

  it('says so when the connection fails, and tries again on request', async () => {
    let fail = true;
    answers = [[/inventory\/overview/, () => (fail ? Promise.reject(new TypeError('Network request failed')) : Promise.resolve(overview))]];
    const v = await home();
    await waitFor(() => expect(v.getByText(/Could not reach FastQue/)).toBeTruthy());
    fail = false;
    await fireEvent.press(v.getByText('Try again'));
    await waitFor(() => expect(v.getByText(/₹\s?6(\.00)?$/)).toBeTruthy());
  });

  it('is in Hindi for a Hindi reader', async () => {
    mockLanguage = 'HI';
    const v = await home();
    await waitFor(() => expect(v.getByText('सप्लायर')).toBeTruthy());
    expect(v.getByText('इन्वेंटरी')).toBeTruthy();
  });

  it('records a purchase from the Restock button once, with one key', async () => {
    let tries = 0;
    answers = [[/products\/product-1\/movements$/, () => (++tries === 1 ? Promise.reject(new TypeError('Network request failed')) : Promise.resolve({}))]];
    const v = await home({ tab: 'products' });
    await waitFor(() => expect(v.getByText('Synthetic shampoo')).toBeTruthy());
    await fireEvent.press(v.getByText('Restock'));
    await fireEvent.changeText(v.getByTestId('restock-quantity'), '2');
    await fireEvent.changeText(v.getByTestId('restock-cost'), '3');
    await fireEvent.press(v.getByTestId('restock-save'));
    await waitFor(() => expect(v.getByText(/Could not reach FastQue/)).toBeTruthy());
    await fireEvent.press(v.getByTestId('restock-save'));
    await waitFor(() => expect(calls('/movements')).toHaveLength(2));
    const [first, second] = calls('/movements');
    expect(first[0]).toBe('dashboard/salons/salon-1/inventory/products/product-1/movements');
    expect(JSON.parse(first[1].body)).toEqual({ kind: 'PURCHASE', quantity: 2, unitCost: 3 });
    expect(second[1].headers['Idempotency-Key']).toBe(first[1].headers['Idempotency-Key']);
    expect(second[1].body).toBe(first[1].body);
  });
});

describe('Adding products', () => {
  const saved = { product: { ...product, id: 'new-1' }, created: true };
  it('saves a product with no stock yet', async () => {
    answers = [[/quick-add$/, saved]];
    const v = await open({ page: 'add' });
    await waitFor(() => expect(v.getByTestId('add-name')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('add-name'), 'Synthetic shampoo');
    await fireEvent.press(v.getByTestId('add-save'));
    await waitFor(() => expect(calls('/quick-add')).toHaveLength(1));
    expect(JSON.parse(calls('/quick-add')[0][1].body)).toMatchObject({ name: 'Synthetic shampoo', unit: InventoryUnit.EACH, quantity: 0, unitCost: null, costUnknown: false, reorderThreshold: 0 });
    await waitFor(() => expect(v.navigation.dispatch).toHaveBeenCalledWith({ replace: 'OwnerInventoryPage', params: { page: 'product', productId: 'new-1', salonId: 'salon-1' } }));
  });

  it('turns 2 boxes of 6 into 12 and shares the box price', async () => {
    answers = [[/quick-add$/, saved]];
    const v = await open({ page: 'add' });
    await waitFor(() => expect(v.getByTestId('add-name')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('add-name'), 'Facial kit');
    await fireEvent.press(v.getByText('Buying in boxes or packs'));
    await fireEvent.changeText(v.getByTestId('add-per-pack'), '6');
    await fireEvent.changeText(v.getByTestId('add-quantity'), '2');
    await fireEvent.changeText(v.getByTestId('add-cost'), '3000');
    expect(v.getByText('= 12 pcs')).toBeTruthy();
    await fireEvent.press(v.getByTestId('add-save'));
    await waitFor(() => expect(calls('/quick-add')).toHaveLength(1));
    expect(JSON.parse(calls('/quick-add')[0][1].body)).toMatchObject({ quantity: 12, unitCost: 500, unitsPerPurchaseUnit: 6 });
  });

  it('asks for the cost instead of guessing it', async () => {
    const v = await open({ page: 'add' });
    await waitFor(() => expect(v.getByTestId('add-name')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('add-name'), 'Serum');
    await fireEvent.changeText(v.getByTestId('add-quantity'), '4');
    await fireEvent.press(v.getByTestId('add-save'));
    await waitFor(() => expect(v.getByText(/Enter the purchase cost/)).toBeTruthy());
    expect(calls('/quick-add')).toHaveLength(0);
  });

  it('shows the product they already have when the server finds a duplicate', async () => {
    const twin = { id: 'product-1', name: 'Synthetic shampoo', brand: null, sku: null, stockOnHand: '3', unit: 'EACH', customUnitName: null, imageUrl: null, match: 'NAME' };
    answers = [[/quick-add$/, () => Promise.reject(new ApiError(409, { error: { code: 'INVENTORY_DUPLICATE_PRODUCT', message: 'Already there', details: { duplicates: [twin] } } }))]];
    const v = await open({ page: 'add' });
    await waitFor(() => expect(v.getByTestId('add-name')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('add-name'), 'Synthetic Shampoo');
    await fireEvent.press(v.getByTestId('add-save'));
    await waitFor(() => expect(v.getByText('You may already have this')).toBeTruthy());
    await fireEvent.press(v.getByText('It is different, add it'));
    await fireEvent.press(v.getByTestId('add-save'));
    await waitFor(() => expect(calls('/quick-add')).toHaveLength(2));
    expect(JSON.parse(calls('/quick-add')[1][1].body).allowDuplicate).toBe(true);
  });

  it('fills the form from speech and saves nothing by itself', async () => {
    const v = await open({ page: 'add' });
    await waitFor(() => expect(v.getByText('Voice')).toBeTruthy());
    await fireEvent.press(v.getByText('Voice'));
    await fireEvent.changeText(v.getByTestId('voice-text'), 'Add twelve gold facial kits at 500 rupees each for salon');
    await fireEvent.press(v.getByText('Use this'));
    await waitFor(() => expect(v.getByTestId('add-quantity').props.value).toBe('12'));
    expect(v.getByTestId('add-cost').props.value).toBe('500');
    expect(v.getByTestId('add-name').props.value).toMatch(/gold facial/i);
    expect(calls('/quick-add')).toHaveLength(0);
  });
});

describe('Scanning', () => {
  const lookup = (over: object) => ({ barcode: { display: '4006381333931', gtin14: '04006381333931' }, product: null, suggestion: null, salonStock: [], linkCandidates: [], ...over });
  const scan = async (answer: object) => {
    answers = [[/catalog\/lookup/, answer]];
    const v = await open({ page: 'scan' });
    await waitFor(() => expect(v.getByTestId('scan-code')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('scan-code'), '4006381333931');
    await fireEvent.press(v.getByTestId('scan-find'));
    return v;
  };
  it('opens Stock in for a product already in the shop', async () => {
    const v = await scan(lookup({ salonStock: [{ inventoryProductId: 'product-1' }] }));
    await waitFor(() => expect(v.getByTestId('restock-quantity')).toBeTruthy());
  });
  it('opens Add product with only the barcode when nobody knows it', async () => {
    const v = await scan(lookup({}));
    await waitFor(() => expect(v.navigation.dispatch).toHaveBeenCalledWith({ replace: 'OwnerInventoryPage', params: { page: 'add', salonId: 'salon-1', draft: { barcode: '4006381333931', source: 'unknown-barcode' } } }));
  });
  it('fills in a product the catalogue knows', async () => {
    const v = await scan(lookup({ product: { id: 'g-1', name: 'Known gel', brand: 'B', imageUrls: [], mrp: '90.00', hsnCode: null, gstRatePercent: null, packSize: null, packUnit: null } }));
    await waitFor(() => expect(v.navigation.dispatch).toHaveBeenCalled());
    expect(v.navigation.dispatch.mock.calls[0][0].params.draft).toMatchObject({ globalProductId: 'g-1', name: 'Known gel', mrp: '90.00', source: 'catalog' });
  });
});

describe('Purchases, counts and approvals', () => {
  it('shows a bill’s lines as a draft to check, matched only by exact name', async () => {
    answers = [[/duplicates\?name=Synthetic/, [{ id: 'product-1', name: 'Synthetic shampoo', match: 'NAME', unit: 'EACH', customUnitName: null, stockOnHand: '3' }]]];
    const line = { quantity: 2, unit: 'EACH' as const, unitPrice: 10, lineTotal: 20, gstRatePercent: null, hsnCode: null, batchNumber: null, expiryDate: null, checked: true, source: '' };
    const v = await open({ page: 'purchase-new', direct: true, draft: { supplierName: null, supplierGstin: null, invoiceNumber: 'A-1', invoiceDate: '2026-12-01', total: 20, confidence: 90, rawText: '', lines: [{ ...line, name: 'Synthetic shampoo' }, { ...line, name: 'Mystery oil' }] } });
    await waitFor(() => expect(v.getByText('“Mystery oil”')).toBeTruthy());
    expect(v.getByText('Synthetic shampoo')).toBeTruthy();
    await fireEvent.press(v.getByTestId('purchase-save'));
    await waitFor(() => expect(v.getByText('Choose a product for every line.')).toBeTruthy());
    expect(calls('/purchases')).toHaveLength(0);
  });

  it('sends a manager’s count to the owner and does not apply it', async () => {
    branches = [branch('salon-1', 'MANAGER')];
    const count = { id: 'c-1', status: 'SUBMITTED', note: null, createdBy: 'M', createdAt: '2026-12-01T00:00:00Z', submittedAt: null, reviewedAt: null, reviewedBy: null, differences: 1, items: [] };
    answers = [[/counts$/, { count, created: true }], [/counts\/c-1/, count]];
    const v = await open({ page: 'count', productId: 'product-1' });
    await waitFor(() => expect(v.getByTestId('count-product-1')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('count-product-1'), '2');
    await fireEvent.changeText(v.getByTestId('count-reason-product-1'), 'one broke');
    await fireEvent.press(v.getByText('Send to the owner'));
    await waitFor(() => expect(calls('/counts/c-1/submit')).toHaveLength(1));
    expect(calls('/approve')).toHaveLength(0);
    expect(JSON.parse(calls('/counts')[0][1].body)).toEqual({ note: null, lines: [{ productId: 'product-1', countedQuantity: 2, reason: 'one broke' }] });
  });

  it('asks for the reason of a difference before anything is sent', async () => {
    const v = await open({ page: 'count', productId: 'product-1' });
    await waitFor(() => expect(v.getByTestId('count-product-1')).toBeTruthy());
    await fireEvent.changeText(v.getByTestId('count-product-1'), '2');
    await fireEvent.press(v.getByTestId('count-send'));
    await waitFor(() => expect(v.getByText('Write a reason for each difference.')).toBeTruthy());
    expect(calls('/counts')).toHaveLength(0);
  });

  it('counts report days on the shop’s calendar', async () => {
    branches = [{ ...branch(), timezone: 'Pacific/Kiritimati' } as ReturnType<typeof branch>];
    answers = [[/inventory\/reports\//, { key: 'valuation', from: '2026-01-01', to: '2026-01-02', currency: 'INR', columns: [{ key: 'name', label: 'Product', labelHi: 'उत्पाद', type: 'text' }], rows: [], totals: null, notes: [] }]];
    const v = await open({ page: 'reports' });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati' }).format(new Date());
    await waitFor(() => expect(apiFetch.mock.calls.some(([p]) => String(p).includes('to=' + today))).toBe(true));
    await v.unmount();
  });

  it('shows the older stock panels in Hindi too', () => {
    const { setCurrentLanguage } = jest.requireActual('../../../lib/current-language');
    const { tx, bi, amount } = jest.requireActual('../../../lib/inventory-words');
    expect([tx('Service recipes'), amount('2.000', 'KIT')]).toEqual(['Service recipes', '2 kits']);
    setCurrentLanguage('HI');
    expect(tx('Service recipes')).toBe('सेवा रेसिपी');
    expect(bi('Used', 'इस्तेमाल')).toBe('इस्तेमाल');
    expect(tx('Not a known sentence')).toBe('Not a known sentence');
    setCurrentLanguage('EN');
  });

  it('lets only an owner decide a waiting change', async () => {
    answers = [[/approvals$/, [{ id: 'a-1', productId: 'product-1', productName: 'Synthetic shampoo', unit: 'EACH', customUnitName: null, kind: 'DAMAGE', quantityDelta: '-1', reason: 'fell', status: 'PENDING', requestedBy: 'M', reviewedBy: null, reviewNote: null, createdAt: '2026-12-01T00:00:00Z' }]]];
    const owner = await open({ page: 'approvals' });
    await waitFor(() => expect(owner.getByText('Approve')).toBeTruthy());
    await owner.unmount();
    branches = [branch('salon-1', 'MANAGER')];
    const manager = await open({ page: 'approvals' });
    await waitFor(() => expect(manager.getByText('Waiting')).toBeTruthy());
    expect(manager.queryByText('Approve')).toBeNull();
  });

  it('previews an import before anything is saved', async () => {
    expect(apiUploadImage).not.toHaveBeenCalled();
    const v = await open({ page: 'import' });
    await waitFor(() => expect(v.getByText(/Only “Name” is a must/)).toBeTruthy());
    expect(v.queryByTestId('import-save')).toBeNull();
  });
});
