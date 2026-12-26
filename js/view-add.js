// 追加画面（手入力）と確認画面。
import * as inv from './inventory.js';
import { AiError, estimateFoods } from './ai.js';
import { DAY_KEYS, EMPTY_DAYS, findFood } from './dictionary.js';
import { loadSettings } from './settings.js';
import { button, field, h, options, toast } from './ui.js';
import { showStorage } from './view-inventory.js';

const MODES = { number: '数で持つ', level: '多い・半分・少ない' };
const DAY_LABELS = { fridge: '冷蔵', freezer: '冷凍', room: '常温', thawed: '解凍後' };

// 確認画面の内容。タブを切り替えても消えないように、ここに持つ。
let drafts = [];
let step = 'form';

export async function render(root, ctx) {
  const { foods } = await inv.loadAll();
  if (step === 'confirm' && drafts.length) await renderConfirm(root, ctx, foods);
  else renderForm(root, ctx, foods);
}

// ---- 手入力 ----

function renderForm(root, ctx, foods) {
  const name = h('input', { type: 'text', list: 'food-names', required: true, maxlength: 60, autocomplete: 'off', placeholder: '例：鶏もも肉' });
  const mode = h('select', {}, options(MODES));
  const quantity = h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0.001', required: true, value: 1 });
  const unit = h('input', { type: 'text', maxlength: 10, value: '個', autocomplete: 'off', list: 'units' });
  const level = h('select', {}, options(inv.LEVELS));
  const storage = h('select', {}, options(inv.STORAGES));
  const numberFields = h('div', { class: 'pair' }, field('数量', quantity), field('単位', unit));
  const levelField = field('量', level);
  const known = h('p', { class: 'hint', 'aria-live': 'polite' });

  const syncMode = () => {
    const isLevel = mode.value === 'level';
    numberFields.hidden = isLevel;
    levelField.hidden = !isLevel;
    quantity.disabled = isLevel;
  };
  let lastFood = null;
  name.addEventListener('input', () => {
    const food = findFood(foods, name.value);
    mode.disabled = Boolean(food);
    known.textContent = food ? `辞書の「${food.name}」として登録します。` : '';
    if (food && food !== lastFood) {
      mode.value = food.quantityMode;
      if (food.unit) unit.value = food.unit;
      storage.value = food.storage;
    }
    lastFood = food;
    syncMode();
  });
  mode.addEventListener('change', syncMode);
  syncMode();

  const form = h('form', { class: 'panel' },
    field('品名', name), known,
    field('量の持ち方', mode), numberFields, levelField,
    field('保存場所', storage),
    h('button', { type: 'submit', class: 'primary wide' }, '確認へ進む'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!name.value.trim()) {
      name.value = '';
      name.reportValidity();
      return;
    }
    const isLevel = mode.value === 'level';
    drafts.push({
      name: name.value.trim(),
      foodId: findFood(foods, name.value)?.id ?? null,
      quantityMode: mode.value,
      quantity: isLevel ? level.value : quantity.valueAsNumber,
      unit: isLevel ? '' : unit.value.trim(),
      storage: storage.value,
      purchasedOn: inv.today(),
      days: { ...EMPTY_DAYS },
      daysSource: 'auto',
      tips: '',
      recommendedStorage: null,
      expiresOn: null,
      expirySource: null,
    });
    step = 'confirm';
    ctx.rerender();
  });

  root.replaceChildren(
    h('h1', {}, '食材を追加'),
    form,
    drafts.length > 0 && button(`確認画面に戻る（${drafts.length}品）`, () => {
      step = 'confirm';
      ctx.rerender();
    }, { class: 'wide' }) || '',
    h('datalist', { id: 'food-names' }, foods.map((food) => h('option', { value: food.name }))),
    h('datalist', { id: 'units' }, ['個', 'g', 'ml', '本', 'パック', '袋', '枚'].map((value) => h('option', { value }))));
}

// ---- 確認画面 ----

/** 手で直していない期限を、いまの内容から計算し直す。 */
function updateExpiry(draft, foods) {
  if (draft.expirySource === 'manual') return;
  const food = foods.find((f) => f.id === draft.foodId);
  draft.expiresOn = draft.purchasedOn
    ? inv.expiryAtPurchase(food?.days ?? draft.days, draft.storage, draft.purchasedOn)
    : null;
  draft.expirySource = draft.expiresOn ? (food ? 'auto' : draft.daysSource) : null;
}

/** 1品分の入力欄。打っている途中の欄を壊さないように、作り直さず sync で値をそろえる。 */
function draftCard(draft, foods, { onremove, onchange }) {
  const bind = (control, apply) => {
    control.addEventListener('input', () => {
      apply(control);
      sync(control);
      onchange();
    });
    return control;
  };
  const name = bind(h('input', { type: 'text', required: true, maxlength: 60, pattern: '.*\\S.*' }), (el) => {
    draft.name = el.value;
  });
  const target = bind(
    h('select', {}, h('option', { value: '' }, '新しい食材として辞書に足す'), foods.map((f) => h('option', { value: f.id }, f.name))),
    (el) => {
      draft.foodId = el.value || null;
      const food = foods.find((f) => f.id === draft.foodId);
      if (food && food.quantityMode !== draft.quantityMode) {
        draft.quantityMode = food.quantityMode;
        draft.quantity = food.quantityMode === 'level' ? 'high' : 1;
        draft.unit = food.unit;
      }
    });
  const mode = bind(h('select', {}, options(MODES)), (el) => {
    draft.quantityMode = el.value;
    draft.quantity = el.value === 'level' ? 'high' : 1;
  });
  const quantity = bind(h('input', { type: 'number', inputmode: 'decimal', step: 'any', min: '0.001', required: true }), (el) => {
    draft.quantity = el.valueAsNumber;
  });
  const unit = bind(h('input', { type: 'text', maxlength: 10, list: 'units' }), (el) => {
    draft.unit = el.value;
  });
  const level = bind(h('select', {}, options(inv.LEVELS)), (el) => {
    draft.quantity = el.value;
  });
  const storage = bind(h('select', {}, options(inv.STORAGES)), (el) => {
    draft.storage = el.value;
  });
  const purchasedOn = bind(h('input', { type: 'date', required: true, max: '9999-12-31' }), (el) => {
    draft.purchasedOn = el.value;
  });
  const expiresOn = bind(h('input', { type: 'date', max: '9999-12-31' }), (el) => {
    draft.expiresOn = el.value || null;
    draft.expirySource = 'manual';
  });
  const days = Object.fromEntries(DAY_KEYS.map((key) => [key,
    bind(h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 3650, step: 1, placeholder: 'なし' }), (el) => {
      draft.days[key] = Number.isInteger(el.valueAsNumber) && el.valueAsNumber >= 0 && el.valueAsNumber <= 3650
        ? el.valueAsNumber : null;
      draft.daysSource = 'auto';
    })]));
  const tips = bind(h('input', { type: 'text', maxlength: 120 }), (el) => {
    draft.tips = el.value;
  });

  const modeField = field('量の持ち方', mode);
  const numberFields = h('div', { class: 'pair' }, field('数量', quantity), field('単位', unit));
  const levelField = field('量', level);
  const source = h('p', { class: 'hint' });
  const newFood = h('fieldset', { class: 'new-food' },
    h('legend', {}, '目安日数（わかるものだけ）'),
    h('div', { class: 'days' }, DAY_KEYS.map((key) => field(DAY_LABELS[key], days[key]))),
    field('保存のコツ', tips));

  function sync(active) {
    updateExpiry(draft, foods);
    const set = (control, value) => {
      if (control !== active) control.value = value ?? '';
    };
    const isLevel = draft.quantityMode === 'level';
    set(name, draft.name);
    set(target, draft.foodId);
    set(mode, draft.quantityMode);
    if (isLevel) set(level, draft.quantity);
    else set(quantity, Number.isNaN(draft.quantity) ? '' : draft.quantity);
    set(unit, draft.unit);
    set(storage, draft.storage);
    set(purchasedOn, draft.purchasedOn);
    set(expiresOn, draft.expiresOn);
    for (const key of DAY_KEYS) set(days[key], draft.days[key]);
    set(tips, draft.tips);
    modeField.hidden = Boolean(draft.foodId);
    numberFields.hidden = isLevel;
    quantity.disabled = isLevel;
    levelField.hidden = !isLevel;
    newFood.hidden = Boolean(draft.foodId);
    newFood.disabled = Boolean(draft.foodId);
    source.textContent = {
      ai: '期限はGeminiの目安日数から出しました。',
      auto: '期限は目安日数から計算しました。',
      manual: '期限は手入力です。',
    }[draft.expirySource] ?? '目安日数がないため、期限は空欄です。';
  }
  sync();

  const el = h('section', { class: 'panel draft' },
    field('品名', name), field('登録先', target), modeField, numberFields, levelField,
    h('div', { class: 'pair' }, field('保存場所', storage), field('購入日', purchasedOn)),
    field('期限', expiresOn), source, newFood,
    button('この品をやめる', onremove, { class: 'quiet' }));
  return { el, sync };
}

async function renderConfirm(root, ctx, foods) {
  const settings = await loadSettings();
  const error = h('p', { class: 'error', role: 'alert' });

  const newDrafts = () => drafts.filter((d) => !d.foodId && d.name.trim());
  const cards = new Map();
  const aiLabel = 'Geminiで目安日数を出す';
  const aiButton = button(aiLabel, async () => {
    const targets = newDrafts();
    const names = targets.map((d) => d.name.trim());
    error.textContent = '';
    aiButton.disabled = true;
    aiButton.textContent = 'Geminiに聞いています…';
    try {
      const results = await estimateFoods({ apiKey: settings.apiKey, model: settings.model, names });
      let missing = 0;
      targets.forEach((draft, i) => {
        // 待っている間に品名や登録先を変えた品には、古い答えを入れない。
        if (draft.foodId || draft.name.trim() !== names[i]) return;
        const result = results[i];
        if (!result) {
          missing += 1;
          return;
        }
        Object.assign(draft, { days: result.days, daysSource: 'ai', tips: result.tips, recommendedStorage: result.storage });
        cards.get(draft)?.sync();
      });
      if (missing) error.textContent = `${missing}品は目安日数が返ってきませんでした。手で入力してください。`;
      else toast('目安日数を入れました。内容を確認してください');
    } catch (e) {
      if (!(e instanceof AiError)) throw e;
      error.textContent = e.message;
    } finally {
      aiButton.disabled = false;
      aiButton.textContent = aiLabel;
    }
  }, { class: 'wide' });
  const ai = h('div', { class: 'ai' },
    settings.apiKey
      ? aiButton
      : h('p', { class: 'hint' }, '設定画面でAPIキーを入れると、目安日数をGeminiに聞けます。キーがなくても登録できます。'));
  const syncAi = () => {
    ai.hidden = newDrafts().length === 0;
  };

  for (const draft of drafts) {
    cards.set(draft, draftCard(draft, foods, {
      onchange: syncAi,
      onremove: () => {
        drafts = drafts.filter((d) => d !== draft);
        if (!drafts.length) step = 'form';
        ctx.rerender();
      },
    }));
  }
  syncAi();

  const form = h('form', {}, [...cards.values()].map((card) => card.el), ai, error,
    h('button', { type: 'submit', class: 'primary wide' }, `${drafts.length}品を登録する`));
  let saving = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    try {
      await inv.register(drafts);
    } catch (e) {
      error.textContent = `登録できませんでした。${e.message}`;
      saving = false;
      return;
    }
    toast(`${drafts.length}品を登録しました`);
    showStorage(drafts[0].storage);
    drafts = [];
    step = 'form';
    ctx.goTo('inventory');
  });

  root.replaceChildren(
    h('h1', {}, '登録する内容の確認'),
    form,
    button('もう1品入力する', () => {
      step = 'form';
      ctx.rerender();
    }, { class: 'wide' }),
    h('datalist', { id: 'units' }, ['個', 'g', 'ml', '本', 'パック', '袋', '枚'].map((value) => h('option', { value }))));
}
