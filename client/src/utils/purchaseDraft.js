// Keeps an in-progress "New Purchase" receipt on this device, so closing the
// window, refreshing, or losing the tab does not throw away typed entries.
// Cleared when the receipt saves or the user discards it.

const DRAFT_KEY = 'leadershipHub.purchaseDraft.v1';

export const emptyPurchaseLine = () => ({ menuItemId: '', itemName: '', quantity: '', lineTotal: '', crvPerUnit: '' });

export const emptyPurchaseForm = () => ({
  vendor: '',
  purchaseDate: new Date().toISOString().split('T')[0],
  items: [emptyPurchaseLine()],
  tax: '',
  deliveryFee: '',
  otherFees: '',
  notes: ''
});

// True when nothing worth keeping has been typed (the date alone doesn't count).
export function isPurchaseFormEmpty(form) {
  if (!form) return true;
  const filled = (v) => v !== undefined && v !== null && String(v).trim() !== '';
  if ([form.vendor, form.tax, form.deliveryFee, form.otherFees, form.notes].some(filled)) return false;
  return !(form.items || []).some(
    (i) => filled(i.menuItemId) || filled(i.itemName) || filled(i.quantity) || filled(i.lineTotal)
  );
}

export function loadPurchaseDraft() {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!draft || !draft.form || !Array.isArray(draft.form.items) || draft.form.items.length === 0) return null;
    if (isPurchaseFormEmpty(draft.form)) return null;
    return { form: { ...emptyPurchaseForm(), ...draft.form }, savedAt: draft.savedAt || null };
  } catch {
    return null; // storage blocked or corrupt draft: start fresh
  }
}

export function savePurchaseDraft(form) {
  try {
    if (isPurchaseFormEmpty(form)) {
      window.localStorage.removeItem(DRAFT_KEY);
    } else {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, savedAt: new Date().toISOString() }));
    }
  } catch {
    /* storage full or blocked: the form still works, just without a draft */
  }
}

export function clearPurchaseDraft() {
  try {
    window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
