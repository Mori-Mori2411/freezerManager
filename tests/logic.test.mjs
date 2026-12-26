// 実行: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as inv from '../js/inventory.js';
import { findConflict, findFood, parseAliases, withAlias } from '../js/dictionary.js';
import { AiError, parseEstimates } from '../js/ai.js';
import { nextId } from '../js/db.js';

const food = {
  id: 'food_001', name: '鶏もも肉', aliases: ['ﾄﾘﾓﾓ'], quantityMode: 'number', unit: 'g',
  days: { fridge: 2, freezer: 21, room: null, thawed: 1 }, storage: 'fridge', tips: '',
};
const stock = {
  id: 'stock_001', foodId: 'food_001', quantity: 600, unit: 'g', storage: 'fridge',
  purchasedOn: '2026-12-10', movedOn: '2026-12-10', expiresOn: '2026-12-12', expirySource: 'ai', memo: '',
};

test('日付は月と年をまたいで計算する', () => {
  assert.equal(inv.addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(inv.daysBetween('2026-12-30', '2027-01-02'), 3);
});

test('期限の当日は黄、翌日から赤', () => {
  assert.equal(inv.expiryStatus('2026-12-10', 3, '2026-12-10'), 'near');
  assert.equal(inv.expiryStatus('2026-12-10', 3, '2026-12-11'), 'expired');
  assert.equal(inv.expiryStatus('2026-12-13', 3, '2026-12-10'), 'near');
  assert.equal(inv.expiryStatus('2026-12-14', 3, '2026-12-10'), 'ok');
  assert.equal(inv.expiryStatus(null, 3, '2026-12-10'), 'none');
});

test('減らすたびに、減らした量と残りを履歴に出す', () => {
  const { stock: left, history } = inv.reduceBy(stock, 250, '2026-12-11');
  assert.equal(left.quantity, 350);
  assert.deepEqual(history, {
    foodId: 'food_001', quantity: 250, remaining: 350, unit: 'g',
    result: 'used', date: '2026-12-11', purchasedOn: '2026-12-10',
  });
});

test('残りより多く減らしても0で止まり、行が消える', () => {
  const { stock: left, history } = inv.reduceBy({ ...stock, quantity: 0.5 }, 1, '2026-12-11');
  assert.equal(left, null);
  assert.equal(history.quantity, 0.5);
});

test('段階は 多い→半分→少ない→使い切り', () => {
  const half = inv.lowerLevel({ ...stock, quantity: 'high' }, '2026-12-11');
  assert.equal(half.stock.quantity, 'half');
  assert.equal(half.history.quantity, 'high');
  assert.equal(inv.lowerLevel({ ...stock, quantity: 'low' }, '2026-12-11').stock, null);
});

test('一部だけ冷凍すると2行に分かれ、移した側だけ期限が変わる', () => {
  const { kept, moved } = inv.moveTo(stock, food, 'freezer', 200, '2026-12-11');
  assert.equal(kept.quantity, 400);
  assert.equal(kept.expiresOn, '2026-12-12');
  assert.equal(moved.quantity, 200);
  assert.equal(moved.expiresOn, '2027-01-01');
  assert.equal(moved.expirySource, 'auto');
});

test('解凍は解凍後の日数、日数がない場所は期限なし', () => {
  const frozen = { ...stock, storage: 'freezer' };
  assert.equal(inv.moveTo(frozen, food, 'fridge', 600, '2026-12-20').moved.expiresOn, '2026-12-21');
  assert.equal(inv.moveTo(stock, food, 'room', 600, '2026-12-11').moved.expiresOn, null);
});

test('編集で直した期限は手入力になり、場所だけ変えると計算し直す', () => {
  const same = { quantity: 600, storage: 'fridge', expiresOn: '2026-12-12', memo: '' };
  assert.equal(inv.applyEdit(stock, food, same, '2026-12-11').expirySource, 'ai');
  const dated = inv.applyEdit(stock, food, { ...same, storage: 'freezer', expiresOn: '2026-12-31' }, '2026-12-11');
  assert.deepEqual([dated.expiresOn, dated.expirySource, dated.movedOn], ['2026-12-31', 'manual', '2026-12-11']);
  assert.equal(inv.applyEdit(stock, food, { ...same, storage: 'freezer' }, '2026-12-11').expiresOn, '2027-01-01');
});

test('一覧は期限が近い順、期限なしは最後', () => {
  const foods = [food, { ...food, id: 'food_002' }, { ...food, id: 'food_003' }];
  const rows = [
    { ...stock, id: 'a', foodId: 'food_003', expiresOn: null },
    { ...stock, id: 'b', foodId: 'food_002', expiresOn: '2026-12-20' },
    { ...stock, id: 'c', foodId: 'food_001', expiresOn: '2026-12-25' },
    { ...stock, id: 'd', foodId: 'food_001', expiresOn: '2026-12-12' },
  ];
  const groups = inv.groupStocks(foods, rows, 'fridge');
  assert.deepEqual(groups.map((g) => g.food.id), ['food_001', 'food_002', 'food_003']);
  assert.deepEqual(groups[0].stocks.map((s) => s.id), ['d', 'c']);
});

test('合計は単位ごとに並べ、小数の誤差を出さない', () => {
  const row = (quantity, unit) => ({ quantity, unit });
  assert.equal(inv.totalLabel([row(300, 'g'), row(1, 'パック'), row(200, 'g')]), '500g＋1パック');
  assert.equal(inv.totalLabel([row(0.1, '本'), row(0.2, '本')]), '0.3本');
});

test('辞書は半角カナ・ひらがな・別名でも見つける', () => {
  assert.equal(findFood([food], 'とりもも'), food);
  assert.equal(findFood([food], '鶏胸肉'), null);
  assert.deepEqual(withAlias(food, '若鶏もも').aliases, ['ﾄﾘﾓﾓ', '若鶏もも']);
  assert.equal(withAlias(food, 'トリモモ'), null);
});

test('idは999を超えても続く', () => {
  assert.equal(nextId('food', []), 'food_001');
  assert.equal(nextId('stock', [{ id: 'stock_999' }, { id: 'stock_1000' }]), 'stock_1001');
});

test('Geminiの返事は番号で対応させ、おかしな日数は捨てる', () => {
  const text = JSON.stringify({ items: [
    { index: 1, storage: 'fridge', newFood: { days: { fridge: 5, freezer: -1, room: null, thawed: 1.5 }, tips: 'コツ' } },
  ] });
  assert.deepEqual(parseEstimates(text, 2), [
    null,
    { days: { fridge: 5, freezer: null, room: null, thawed: null }, tips: 'コツ', storage: 'fridge' },
  ]);
  assert.throws(() => parseEstimates('こわれた返事', 1), AiError);
});

test('別名は区切って読み、名前との重複を除く', () => {
  assert.deepEqual(parseAliases('ﾄﾘﾓﾓ、若鶏, 若鶏 、、とり', '鶏もも肉'), ['ﾄﾘﾓﾓ', '若鶏', 'とり']);
  assert.deepEqual(parseAliases('たまご', 'タマゴ'), []);
});

test('ほかの食材と同じ名前や別名は見つけ、自分自身とはぶつからない', () => {
  const egg = { ...food, id: 'food_002', name: '卵', aliases: [] };
  assert.equal(findConflict([food, egg], food), null);
  assert.equal(findConflict([food, egg], { ...egg, aliases: ['とりもも'] }).food, food);
});
