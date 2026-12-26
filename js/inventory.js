// 在庫の操作と期限の計算。
import * as db from './db.js';
import { createFood, findFood, withAlias } from './dictionary.js';

export const STORAGES = { fridge: '冷蔵', freezer: '冷凍', room: '常温' };
export const LEVELS = { high: '多い', half: '半分', low: '少ない' };
const NEXT_LEVEL = { high: 'half', half: 'low', low: null };

// ---- 日付（端末の現地時間の YYYY-MM-DD） ----

const format = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const parts = (iso) => iso.split('-').map(Number);

export const today = () => format(new Date());

export function addDays(iso, days) {
  const [y, m, d] = parts(iso);
  return format(new Date(y, m - 1, d + days));
}

export function daysBetween(from, to) {
  const utc = (iso) => {
    const [y, m, d] = parts(iso);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86400000);
}

// ---- 期限 ----

/** 登録時の期限。目安日数がなければ null。 */
export function expiryAtPurchase(days, storage, purchasedOn) {
  return days[storage] == null ? null : addDays(purchasedOn, days[storage]);
}

/** 保存場所を移したときの期限。冷凍から出すときは解凍後の日数を使う。 */
export function expiryAfterMove(days, from, to, movedOn) {
  const limit = days[from === 'freezer' ? 'thawed' : to];
  return limit == null ? null : addDays(movedOn, limit);
}

export function expiryStatus(expiresOn, nearDays, now = today()) {
  if (!expiresOn) return 'none';
  const left = daysBetween(now, expiresOn);
  if (left < 0) return 'expired';
  return left <= nearDays ? 'near' : 'ok';
}

// ---- 量 ----

// 0.1 + 0.2 のような小数の誤差を残さない。
const tidy = (n) => Math.round(n * 1000) / 1000;

export const isLevel = (stock) => typeof stock.quantity === 'string';

export const quantityLabel = (quantity, unit) => LEVELS[quantity] ?? `${quantity}${unit}`;

/** 食材ごとの合計。単位が違うものは「300g＋1パック」と並べる。 */
export function totalLabel(stocks) {
  const sums = new Map();
  const levels = [];
  for (const stock of stocks) {
    if (isLevel(stock)) levels.push(LEVELS[stock.quantity]);
    else sums.set(stock.unit, tidy((sums.get(stock.unit) ?? 0) + stock.quantity));
  }
  return [...[...sums].map(([unit, sum]) => `${sum}${unit}`), ...levels].join('＋');
}

// ---- 一覧 ----

const byExpiry = (a, b) =>
  (a.expiresOn ?? '9999-99-99').localeCompare(b.expiresOn ?? '9999-99-99') ||
  a.purchasedOn.localeCompare(b.purchasedOn);

/** 保存場所の在庫を食材ごとにまとめ、期限が近い順に並べる。期限なしは最後。 */
export function groupStocks(foods, stocks, storage) {
  const groups = new Map();
  for (const stock of stocks.filter((s) => s.storage === storage).sort(byExpiry)) {
    const group = groups.get(stock.foodId);
    if (group) group.stocks.push(stock);
    else groups.set(stock.foodId, { food: foods.find((f) => f.id === stock.foodId), stocks: [stock] });
  }
  return [...groups.values()];
}

export function loadAll() {
  return db.read(['foods', 'stocks'], async (tx) => ({
    foods: await tx.getAll('foods'),
    stocks: await tx.getAll('stocks'),
  }));
}

// ---- 操作の計算（保存はしない） ----

const historyRow = (stock, quantity, remaining, result, date) => ({
  foodId: stock.foodId,
  quantity,
  remaining,
  unit: stock.unit,
  result,
  date,
  purchasedOn: stock.purchasedOn,
});

/** amount だけ減らす。残りがなくなったら stock は null。 */
export function reduceBy(stock, amount, date) {
  const used = Math.min(amount, stock.quantity);
  const remaining = tidy(stock.quantity - used);
  return {
    stock: remaining > 0 ? { ...stock, quantity: remaining } : null,
    history: historyRow(stock, used, remaining, 'used', date),
  };
}

/** 段階を1つ下げる。「少ない」の次は使い切り。 */
export function lowerLevel(stock, date) {
  const next = NEXT_LEVEL[stock.quantity];
  return {
    stock: next ? { ...stock, quantity: next } : null,
    history: historyRow(stock, stock.quantity, next ?? 0, 'used', date),
  };
}

/** 移したあとの行を返す。一部だけなら、残る行と移した行（id は null）の2つに分ける。 */
export function moveTo(stock, food, to, amount, date) {
  const expiresOn = expiryAfterMove(food.days, stock.storage, to, date);
  const moved = {
    ...stock,
    storage: to,
    movedOn: date,
    expiresOn,
    expirySource: expiresOn ? 'auto' : null,
  };
  if (isLevel(stock) || amount >= stock.quantity) return { kept: null, moved };
  return {
    kept: { ...stock, quantity: tidy(stock.quantity - amount) },
    moved: { ...moved, id: null, quantity: amount },
  };
}

/** 手での編集。保存場所だけを変えたときは、移したときと同じように期限を計算し直す。 */
export function applyEdit(stock, food, changes, date) {
  const relocated = changes.storage !== stock.storage;
  const redated = (changes.expiresOn || null) !== stock.expiresOn;
  const base = relocated ? moveTo(stock, food, changes.storage, Infinity, date).moved : stock;
  return {
    ...base,
    quantity: changes.quantity,
    memo: changes.memo.trim(),
    ...(redated ? { expiresOn: changes.expiresOn || null, expirySource: 'manual' } : {}),
  };
}

// ---- 操作（保存する） ----

async function getStock(tx, id) {
  const stock = await tx.get('stocks', id);
  if (!stock) throw new Error('この在庫はもうありません');
  return stock;
}

async function saveReduction(tx, id, { stock, history }) {
  if (stock) await tx.put('stocks', stock);
  else await tx.delete('stocks', id);
  await tx.put('history', history);
}

export const useAmount = (id, amount) =>
  db.write(['stocks', 'history'], async (tx) =>
    saveReduction(tx, id, reduceBy(await getStock(tx, id), amount, today())));

export const stepLevel = (id) =>
  db.write(['stocks', 'history'], async (tx) =>
    saveReduction(tx, id, lowerLevel(await getStock(tx, id), today())));

/** 使い切り。result は 'used'（使った）か 'discarded'（捨てた）。 */
export const finish = (id, result) =>
  db.write(['stocks', 'history'], async (tx) => {
    const stock = await getStock(tx, id);
    await tx.delete('stocks', id);
    await tx.put('history', historyRow(stock, stock.quantity, 0, result, today()));
  });

export const move = (id, to, amount) =>
  db.write(['foods', 'stocks'], async (tx) => {
    const stock = await getStock(tx, id);
    const food = await tx.get('foods', stock.foodId);
    const { kept, moved } = moveTo(stock, food, to, amount, today());
    if (kept) {
      await tx.put('stocks', kept);
      moved.id = db.nextId('stock', await tx.getAll('stocks'));
    }
    await tx.put('stocks', moved);
  });

export const edit = (id, changes) =>
  db.write(['foods', 'stocks'], async (tx) => {
    const stock = await getStock(tx, id);
    const food = await tx.get('foods', stock.foodId);
    await tx.put('stocks', applyEdit(stock, food, changes, today()));
  });

/** 間違えて登録した行を消す。履歴には残さない。 */
export const remove = (id) => db.write(['stocks'], (tx) => tx.delete('stocks', id));

/** 確認画面の内容をまとめて登録する。新しい食材は辞書にも足す。 */
export const register = (entries) =>
  db.write(['foods', 'stocks'], async (tx) => {
    const foods = await tx.getAll('foods');
    const stocks = await tx.getAll('stocks');
    const created = [];
    for (const entry of entries) {
      let food = entry.foodId
        ? foods.find((f) => f.id === entry.foodId)
        : findFood(created, entry.name); // 同じ新しい食材を2行入れたら、辞書は1つにする。
      if (!food) {
        food = createFood(db.nextId('food', foods), entry);
        foods.push(food);
        created.push(food);
        await tx.put('foods', food);
      } else {
        const updated = withAlias(food, entry.name);
        if (updated) {
          foods[foods.indexOf(food)] = updated;
          await tx.put('foods', updated);
        }
      }
      const stock = {
        id: db.nextId('stock', stocks),
        foodId: food.id,
        quantity: entry.quantity,
        unit: entry.quantityMode === 'level' ? '' : entry.unit.trim(),
        storage: entry.storage,
        purchasedOn: entry.purchasedOn,
        movedOn: entry.purchasedOn,
        expiresOn: entry.expiresOn || null,
        expirySource: entry.expiresOn || entry.expirySource === 'manual' ? entry.expirySource : null,
        memo: '',
      };
      stocks.push(stock);
      await tx.put('stocks', stock);
    }
  });
