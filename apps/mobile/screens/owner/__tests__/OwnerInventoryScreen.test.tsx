import React from 'react';
import { Alert, StyleSheet } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { InventoryUnit } from '@barbercue/shared';
import OwnerInventoryScreen from '../OwnerInventoryScreen';

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (callback: () => void | (() => void)) => jest.requireActual('react').useEffect(callback, [callback]),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('../../../lib/salon-context', () => ({
  useSalon: () => ({ selectedSalonId: 'salon-1' }),
}));
jest.mock('../../../lib/language-context', () => ({
  useLanguage: () => ({ language: 'EN' }),
}));
jest.mock('../../../lib/api', () => ({
  apiFetch: jest.fn(),
  ApiError: class ApiError extends Error {},
}));
jest.mock('../../../lib/idempotency', () => ({ newIdempotencyKey: jest.fn(() => 'stable-test-key-123') }));

const apiFetch = jest.requireMock('../../../lib/api').apiFetch as jest.Mock;

describe('OwnerInventoryScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    apiFetch.mockImplementation((path: string, options?: RequestInit) => {
      if (path.endsWith('/report')) return Promise.resolve({
        productCount: 0, lowStockCount: 0, estimatedStockValue: '0.00',
        valuationBasis: 'weighted-average-cost', currency: 'INR', movementCounts: {}, lowStockProducts: [],
      });
      if (options?.method === 'POST') return Promise.resolve({ id: 'new-product', salonId: 'salon-1', name: 'Synthetic shampoo', sku: null, unit: 'EACH', stockOnHand: '0', averageUnitCost: '0.00', reorderThreshold: '0', isLowStock: false, isActive: true, category: null, supplier: null, updatedAt: '2026-11-04T00:00:00.000Z' });
      if (path.includes('/products?')) return Promise.resolve({ items: [], hasMore: false, nextCursor: null });
      return Promise.resolve({ items: [], hasMore: false, nextCursor: null });
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('loads shop-scoped inventory and creates a zero-stock product through the API', async () => {
    const { getByTestId, getByText } = await render(<OwnerInventoryScreen />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('dashboard/salons/salon-1/inventory/report'));
    await fireEvent.changeText(getByTestId('inventory-create-name'), 'Synthetic shampoo');
    await fireEvent.press(getByText('Save product'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      'dashboard/salons/salon-1/inventory/products',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Synthetic shampoo', unit: InventoryUnit.EACH, reorderThreshold: 0 }) }),
    ));
    expect(getByText('Inventory')).toBeTruthy();
  });

  it('gives every section button room for its name', async () => {
    const { getAllByText } = await render(<OwnerInventoryScreen />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith('dashboard/salons/salon-1/inventory/report'));
    for (const name of ['Overview', 'Scan / add stock', 'Stock', 'History', 'Categories', 'Suppliers', 'Service recipes', 'Product usage', 'Predictions', 'Reports']) {
      const button = getAllByText(name)[0].parent;
      expect(StyleSheet.flatten(button?.props.style)).not.toHaveProperty('flex');
      expect(StyleSheet.flatten(button?.parent?.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
    }
  });

  it('uses one idempotency key for a purchase and exposes movement history', async () => {
    const product = {
      id: 'product-1', salonId: 'salon-1', name: 'Synthetic shampoo', sku: null, unit: 'EACH',
      stockOnHand: '3', averageUnitCost: '2.00', reorderThreshold: '1', isLowStock: false,
      isActive: true, category: null, supplier: null, updatedAt: '2026-11-04T00:00:00.000Z',
    };
    apiFetch.mockImplementation((path: string) => {
      if (path.endsWith('/report')) return Promise.resolve({
        productCount: 1, lowStockCount: 0, estimatedStockValue: '6.00',
        valuationBasis: 'weighted-average-cost', currency: 'INR', movementCounts: {}, lowStockProducts: [],
      });
      if (path.includes('/products?')) return Promise.resolve({ items: [product], hasMore: false, nextCursor: null });
      if (path.endsWith('/movements?limit=20&productId=product-1')) return Promise.resolve({ items: [], hasMore: false, nextCursor: null });
      return Promise.resolve({});
    });
    const { getByText, getByTestId } = await render(<OwnerInventoryScreen />);
    await waitFor(() => expect(getByText('Synthetic shampoo')).toBeTruthy());
    await fireEvent.press(getByText('Purchase'));
    await fireEvent.changeText(getByTestId('inventory-movement-quantity'), '2');
    await fireEvent.changeText(getByTestId('inventory-movement-cost'), '3');
    await fireEvent.press(getByText('Record stock movement'));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledWith(
      'dashboard/salons/salon-1/inventory/products/product-1/movements',
      expect.objectContaining({ method: 'POST', headers: { 'Idempotency-Key': 'stable-test-key-123' }, body: JSON.stringify({ kind: 'PURCHASE', quantity: 2, unitCost: 3 }) }),
    ));
  });
});
