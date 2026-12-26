// 在庫画面。
import * as inv from './inventory.js';
import { loadSettings } from './settings.js';
import { button, field, formatDate, h, options, sheet, toast } from './ui.js';

const SOURCES = { ai: 'AI推定', auto: '自動計算', manual: '手入力' };

let storage = 'fridge';
const opened = new Set();

export const showStorage = (key) => {
  storage = key;
};

export async function render(root, { goTo }) {
  const [{ foods, stocks }, { nearDays }] = await Promise.all([inv.loadAll(), loadSettings()]);
  const groups = inv.groupStocks(foods, stocks, storage);
  document.body.dataset.storage = storage;

  const refresh = async (focusKey) => {
    await render(root, { goTo });
    if (focusKey) root.querySelector(`[data-focus="${focusKey}"]`)?.focus();
  };

  /** 操作をしてから一覧を描き直し、押したボタンへフォーカスを戻す。 */
  const act = async (work, message, focusKey) => {
    try {
      await work();
      toast(message);
    } catch (e) {
      toast(e.message);
    }
    await refresh(focusKey);
  };

  const finishSheet = (food, stock) =>
    sheet({
      title: `${food.name}を在庫から消す`,
      body: [h('p', {}, `残り ${inv.quantityLabel(stock.quantity, stock.unit)}。どちらでしたか？`)],
      buttons: [
        { label: '使った', value: 'used', primary: true },
        { label: '捨てた', value: 'discarded' },
      ],
      onsubmit: async (result) => {
        await inv.finish(stock.id, result);
        toast(`${food.name}を「${result === 'used' ? '使った' : '捨てた'}」にしました`);
        await refresh();
      },
    });

  const amountInput = (stock, value) =>
    h('input', {
      type: 'number', inputmode: 'decimal', step: 'any', min: '0.001', max: stock.quantity, required: true, value,
    });

  const useSheet = (food, stock) => {
    const amount = amountInput(stock, '');
    sheet({
      title: `${food.name}を減らす`,
      body: [
        h('p', {}, `残り ${inv.quantityLabel(stock.quantity, stock.unit)}`),
        field(`使った量${stock.unit && `（${stock.unit}）`}`, amount),
      ],
      buttons: [{ label: '減らす', primary: true }],
      onsubmit: async () => {
        await inv.useAmount(stock.id, amount.valueAsNumber);
        toast(`${food.name}を${amount.value}${stock.unit}減らしました`);
        await refresh();
      },
    });
  };

  const moveSheet = (food, stock, to, label) => {
    const amount = inv.isLevel(stock) ? null : amountInput(stock, stock.quantity);
    const expiresOn = inv.expiryAfterMove(food.days, stock.storage, to, inv.today());
    sheet({
      title: `${food.name}を${label}`,
      body: [
        amount && field(`移す量${stock.unit && `（${stock.unit}）`}`, amount),
        h('p', {}, expiresOn
          ? `期限は ${formatDate(expiresOn)} に変わります。`
          : '移した先の目安日数がないため、期限は空欄になります。'),
      ],
      buttons: [{ label, primary: true }],
      onsubmit: async () => {
        await inv.move(stock.id, to, amount ? amount.valueAsNumber : null);
        toast(`${food.name}を${inv.STORAGES[to]}へ移しました`);
        await refresh();
      },
    });
  };

  const removeSheet = (food, stock) =>
    sheet({
      title: `${food.name}を削除`,
      body: [h('p', {}, `${formatDate(stock.purchasedOn)} 購入の ${inv.quantityLabel(stock.quantity, stock.unit)} を消します。履歴には残らず、元に戻せません。`)],
      buttons: [{ label: '削除する', danger: true }],
      onsubmit: async () => {
        await inv.remove(stock.id);
        toast(`${food.name}を削除しました`);
        await refresh();
      },
    });

  const editSheet = (food, stock) => {
    const quantity = inv.isLevel(stock)
      ? h('select', { value: stock.quantity }, options(inv.LEVELS))
      : h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0.001', required: true, value: stock.quantity });
    const place = h('select', { value: stock.storage }, options(inv.STORAGES));
    const expiresOn = h('input', { type: 'date', value: stock.expiresOn ?? '' });
    const memo = h('textarea', { rows: 2, value: stock.memo });
    sheet({
      title: `${food.name}を編集`,
      body: [
        field(`量${stock.unit && `（${stock.unit}）`}`, quantity),
        field('保存場所', place),
        field('期限', expiresOn),
        h('p', { class: 'hint' }, '保存場所だけを変えると、期限は目安日数から計算し直します。'),
        field('メモ', memo),
      ],
      buttons: [
        { label: '保存する', value: 'save', primary: true },
        { label: '間違えて登録したので削除', value: 'remove', danger: true, skipCheck: true },
      ],
      onsubmit: async (choice) => {
        if (choice === 'remove') {
          // この小窓が閉じてから、確認の小窓を開く。
          setTimeout(() => removeSheet(food, stock));
          return;
        }
        await inv.edit(stock.id, {
          quantity: inv.isLevel(stock) ? quantity.value : quantity.valueAsNumber,
          storage: place.value,
          expiresOn: expiresOn.value,
          memo: memo.value,
        });
        toast(`${food.name}を保存しました`);
        await refresh();
      },
    });
  };

  const tape = (expiresOn) => {
    const status = inv.expiryStatus(expiresOn, nearDays);
    if (status === 'none') return h('span', { class: 'tape none' }, '期限なし');
    const left = inv.daysBetween(inv.today(), expiresOn);
    const note = left < 0 ? `${-left}日超過` : left === 0 ? '今日まで' : `あと${left}日`;
    return h('span', { class: `tape ${status}` }, h('b', {}, formatDate(expiresOn)), ` ${note}`);
  };

  const moves = (stock) =>
    ({
      fridge: [['freezer', '冷凍へ移す'], ['room', '常温へ移す']],
      freezer: [['fridge', '解凍する'], ['room', '常温へ移す']],
      room: [['fridge', '冷蔵へ移す'], ['freezer', '冷凍へ移す']],
    })[stock.storage];

  const stockRow = (food, stock) => {
    const down = `down-${stock.id}`;
    const next = { high: '半分にする', half: '少ないにする', low: '使い切る' }[stock.quantity];
    return h('li', { class: 'stock' },
      h('div', { class: 'stock-head' },
        h('strong', {}, inv.quantityLabel(stock.quantity, stock.unit)),
        tape(stock.expiresOn)),
      h('p', { class: 'hint' },
        `${formatDate(stock.purchasedOn)} 購入${stock.expirySource ? `、期限は${SOURCES[stock.expirySource]}` : ''}`),
      stock.memo && h('p', { class: 'memo' }, stock.memo),
      h('div', { class: 'actions' },
        inv.isLevel(stock)
          ? button(next, () => act(() => inv.stepLevel(stock.id), `${food.name}を減らしました`, down), { 'data-focus': down })
          : [
              button('−1', () => act(() => inv.useAmount(stock.id, 1), `${food.name}を1${stock.unit}減らしました`, down), {
                'data-focus': down, 'aria-label': `${food.name}を1${stock.unit}減らす`,
              }),
              button('量を減らす', () => useSheet(food, stock)),
            ],
        button('使い切り', () => finishSheet(food, stock)),
        moves(stock).map(([to, label]) => button(label, () => moveSheet(food, stock, to, label))),
        button('編集', () => editSheet(food, stock))));
  };

  const foodRow = ({ food, stocks: rows }) =>
    h('li', { class: 'food' },
      h('details', {
        open: opened.has(food.id),
        ontoggle: (event) => (event.target.open ? opened.add(food.id) : opened.delete(food.id)),
      },
        h('summary', {},
          h('span', { class: 'food-name' }, food.name),
          h('span', { class: 'food-total' }, `${rows.some(inv.isLevel) ? '残り' : '合計'}${inv.totalLabel(rows)}`),
          tape(rows[0].expiresOn)),
        h('ul', { class: 'stocks' }, rows.map((stock) => stockRow(food, stock))),
        food.tips && h('p', { class: 'tips' }, `保存のコツ：${food.tips}`)));

  root.replaceChildren(
    h('h1', { class: 'visually-hidden' }, '在庫'),
    h('div', { class: 'doors', role: 'group', 'aria-label': '保存場所' },
      Object.entries(inv.STORAGES).map(([key, label]) => {
        const count = new Set(stocks.filter((s) => s.storage === key).map((s) => s.foodId)).size;
        return button([label, h('small', {}, `${count}品`)], () => {
          storage = key;
          refresh(`door-${key}`);
        }, { 'aria-pressed': String(key === storage), 'data-focus': `door-${key}` });
      })),
    groups.length
      ? h('ul', { class: 'shelves' }, groups.map(foodRow))
      : h('div', { class: 'empty' },
          h('p', {}, `${inv.STORAGES[storage]}の食材はまだありません。`),
          button('食材を追加する', () => goTo('add'), { class: 'primary' })));
}
