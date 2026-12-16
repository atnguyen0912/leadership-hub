import { emptyPurchaseForm, isPurchaseFormEmpty, loadPurchaseDraft, savePurchaseDraft, clearPurchaseDraft } from './purchaseDraft';

beforeEach(() => window.localStorage.clear());

const typed = () => ({ ...emptyPurchaseForm(), vendor: 'Costco', items: [{ menuItemId: '1', itemName: 'Water', quantity: '40', lineTotal: '3.99', crvPerUnit: '' }] });

test('a blank form (date only) is empty and is not stored', () => {
  expect(isPurchaseFormEmpty(emptyPurchaseForm())).toBe(true);
  savePurchaseDraft(emptyPurchaseForm());
  expect(loadPurchaseDraft()).toBeNull();
});

test('typed entries survive a reload', () => {
  savePurchaseDraft(typed());
  const draft = loadPurchaseDraft();
  expect(draft.form.vendor).toBe('Costco');
  expect(draft.form.items[0].quantity).toBe('40');
  expect(draft.savedAt).toBeTruthy();
});

test('a single typed line counts as something worth keeping', () => {
  const f = emptyPurchaseForm();
  f.items[0].lineTotal = '6.49';
  expect(isPurchaseFormEmpty(f)).toBe(false);
});

test('clearing removes the draft', () => {
  savePurchaseDraft(typed());
  clearPurchaseDraft();
  expect(loadPurchaseDraft()).toBeNull();
});

test('a corrupt draft is ignored instead of breaking the page', () => {
  window.localStorage.setItem('leadershipHub.purchaseDraft.v1', '{not json');
  expect(loadPurchaseDraft()).toBeNull();
});
