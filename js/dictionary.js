// 食材辞書。
import * as db from './db.js';

export const DAY_KEYS = ['fridge', 'freezer', 'room', 'thawed'];
export const DAY_LABELS = { fridge: '冷蔵', freezer: '冷凍', room: '常温', thawed: '解凍後' };
export const MODES = { number: '数で持つ', level: '多い・半分・少ない' };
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

/** 「、」や「,」で区切った別名を配列にする。名前と同じものや重複は除く。 */
export function parseAliases(text, name) {
  const seen = new Set([normalizeName(name)]);
  return text.split(/[、,，\n]/).map((alias) => alias.trim()).filter((alias) => {
    const key = normalizeName(alias);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** 名前か別名が、ほかの食材とぶつかっていれば { name, food } を返す。 */
export function findConflict(foods, edited) {
  const others = foods.filter((food) => food.id !== edited.id);
  for (const name of [edited.name, ...edited.aliases]) {
    const food = findFood(others, name);
    if (food) return { name, food };
  }
  return null;
}

export async function loadFoods() {
  const foods = await db.read(['foods'], (tx) => tx.getAll('foods'));
  return foods.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}

export const saveFood = (edited) =>
  db.write(['foods'], async (tx) => {
    const conflict = findConflict(await tx.getAll('foods'), edited);
    if (conflict) throw new Error(`「${conflict.name}」は、辞書の「${conflict.food.name}」ですでに使っています。`);
    await tx.put('foods', edited);
  });
