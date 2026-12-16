import { checkReceiptLines } from './receiptChecks';

const menu = [
  { id: 1, name: 'Shrimp Maruchan', price: 2, unit_cost: 0.34, item_type: 'sellable' },
  { id: 2, name: 'Cheese', price: 0.5, unit_cost: 10.99, item_type: 'bulk_ingredient' },
  { id: 3, name: 'Drinks', price: null, subItems: [{ id: 4, name: 'Bottled Water', price: 1, unit_cost: 0.15, item_type: 'sellable' }] },
  { id: 5, name: 'Hot Dog Buns', price: null, unit_cost: 0.3, item_type: 'ingredient' },
];
const line = (menuItemId, quantity, lineTotal, crvPerUnit = '') => ({ menuItemId: String(menuItemId), quantity: String(quantity), lineTotal: String(lineTotal), crvPerUnit });

test('a 12-pack entered as Qty 1 is flagged against the selling price', () => {
  const [w] = checkReceiptLines([line(1, 1, 11.99)], menu);
  expect(w).toMatch(/Shrimp Maruchan: \$11\.99 each, but it sells for \$2\.00/);
});

test('the same 12-pack entered as Qty 12 passes', () => {
  expect(checkReceiptLines([line(1, 12, 11.99)], menu)).toEqual([]);
});

test('container ingredients are not held to the per-serving price', () => {
  expect(checkReceiptLines([line(2, 1, 12.99)], menu)).toEqual([]);
});

test('items nested under a category are found, and CRV counts toward cost', () => {
  expect(checkReceiptLines([line(4, 40, 3.99, '0.05')], menu)).toEqual([]);
  expect(checkReceiptLines([line(4, 1, 3.99, '0.05')], menu)).toHaveLength(1);
});

test('items without a price are checked against their last receipt cost', () => {
  expect(checkReceiptLines([line(5, 12, 3.61)], menu)).toEqual([]);
  expect(checkReceiptLines([line(5, 1, 3.61)], menu)[0]).toMatch(/up from \$0\.30 last time/);
});

test('unlinked or half-typed lines are ignored', () => {
  expect(checkReceiptLines([{ menuItemId: '', itemName: 'Ice', quantity: '1', lineTotal: '5' }, line(1, '', ''), line(99, 1, 50)], menu)).toEqual([]);
});
