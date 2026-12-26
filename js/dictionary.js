// 食材辞書。
export const DAY_KEYS = ['fridge', 'freezer', 'room', 'thawed'];
export const EMPTY_DAYS = { fridge: null, freezer: null, room: null, thawed: null };

/** 全角・半角、ひらがな・カタカナ、空白の違いを無視して名前を比べるための形。 */
export function normalizeName(name) {
  return name
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase()
    .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

export function findFood(foods, name) {
  const key = normalizeName(name);
  if (!key) return null;
  return (
    foods.find((food) => normalizeName(food.name) === key) ??
    foods.find((food) => food.aliases.some((alias) => normalizeName(alias) === key)) ??
    null
  );
}

export function createFood(id, entry) {
  return {
    id,
    name: entry.name.trim(),
    aliases: [],
    quantityMode: entry.quantityMode,
    unit: entry.quantityMode === 'level' ? '' : entry.unit.trim(),
    days: { ...EMPTY_DAYS, ...entry.days },
    storage: entry.recommendedStorage ?? entry.storage,
    tips: entry.tips?.trim() ?? '',
  };
}

/** 別の呼び名で結びつけたときは、その呼び名を別名に足す。足すものがなければ null。 */
export function withAlias(food, name) {
  if (findFood([food], name) || !name.trim()) return null;
  return { ...food, aliases: [...food.aliases, name.trim()] };
}
