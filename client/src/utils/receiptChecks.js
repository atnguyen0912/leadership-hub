// Catches receipt lines whose Qty was probably entered as packs instead of
// individual items (e.g. a 12-pack of noodles entered as Qty 1 at $11.99,
// which would cost each cup at $11.99).

// How many times the last receipt cost an item can jump before we ask.
export const COST_JUMP_FACTOR = 3;

// Menu items arrive nested (categories with subItems); flatten to id -> item.
export function indexMenuItems(menuItems) {
  const byId = new Map();
  const add = (item) => {
    byId.set(item.id, item);
    (item.subItems || []).forEach(add);
  };
  (menuItems || []).forEach(add);
  return byId;
}

// Items bought by the container and used up across many servings: one jar
// costing more than one serving's price is expected, so skip the price rule.
function isContainerItem(item) {
  return item.item_type === 'bulk_ingredient' || !!item.is_liquid || item.servings_per_container > 0;
}

const money = (n) => `$${n.toFixed(2)}`;

// Returns a warning string for one receipt line, or null if it looks fine.
export function checkReceiptLine(line, itemsById) {
  if (!line.menuItemId) return null;
  const item = itemsById.get(parseInt(line.menuItemId));
  const quantity = parseInt(line.quantity);
  const lineTotal = parseFloat(line.lineTotal);
  if (!item || !(quantity > 0) || !(lineTotal > 0)) return null;

  const crv = parseFloat(line.crvPerUnit) || 0;
  const costEach = lineTotal / quantity + crv;

  const price = parseFloat(item.price);
  if (price > 0 && !isContainerItem(item) && costEach > price) {
    return `${item.name}: ${money(costEach)} each, but it sells for ${money(price)}. Is Qty the number of individual items?`;
  }

  const lastCost = parseFloat(item.unit_cost);
  if (lastCost > 0 && costEach > lastCost * COST_JUMP_FACTOR) {
    return `${item.name}: ${money(costEach)} each, up from ${money(lastCost)} last time. Is Qty the number of individual items?`;
  }

  return null;
}

// Warnings for every suspicious line on a receipt.
export function checkReceiptLines(lines, menuItems) {
  const itemsById = indexMenuItems(menuItems);
  return (lines || []).map((line) => checkReceiptLine(line, itemsById)).filter(Boolean);
}

// Asks before saving a receipt with suspicious lines. Returns true to save.
export function confirmReceiptCosts(lines, menuItems) {
  const warnings = checkReceiptLines(lines, menuItems);
  if (warnings.length === 0) return true;
  return window.confirm(
    `These costs look too high. Qty should be the number of individual items (a 12-pack is Qty 12):\n\n${warnings.join('\n')}\n\nSave anyway?`
  );
}
