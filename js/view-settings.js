// 設定画面。
import { DAY_KEYS, DAY_LABELS, loadFoods, MODES, parseAliases, saveFood } from './dictionary.js';
import { STORAGES } from './inventory.js';
import { DEFAULTS, loadSettings, saveSettings } from './settings.js';
import { button, field, h, options, sheet, toast } from './ui.js';

const daysSummary = ({ days }) =>
  DAY_KEYS.filter((key) => days[key] != null).map((key) => `${DAY_LABELS[key]}${days[key]}日`).join('、') || '目安日数なし';

function foodSheet(food, onsaved) {
  const name = h('input', { type: 'text', required: true, maxlength: 60, pattern: '.*\\S.*', value: food.name });
  const aliases = h('input', { type: 'text', value: food.aliases.join('、') });
  const mode = h('select', { value: food.quantityMode }, options(MODES));
  const unit = h('input', { type: 'text', maxlength: 10, value: food.unit });
  const storage = h('select', { value: food.storage }, options(STORAGES));
  const days = Object.fromEntries(DAY_KEYS.map((key) => [key,
    h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 3650, step: 1, placeholder: 'なし', value: food.days[key] ?? '' })]));
  const tips = h('input', { type: 'text', maxlength: 120, value: food.tips });
  const unitField = field('標準の単位', unit);
  const syncMode = () => {
    unitField.hidden = mode.value === 'level';
  };
  mode.addEventListener('change', syncMode);
  syncMode();

  sheet({
    title: `${food.name}の辞書を編集`,
    body: [
      field('名前', name),
      field('別名（「、」で区切る）', aliases),
      h('p', { class: 'days-title' }, '目安日数'),
      h('div', { class: 'days' }, DAY_KEYS.map((key) => field(DAY_LABELS[key], days[key]))),
      h('p', { class: 'hint' }, '次に登録するときや、場所を移すときから使います。今ある在庫の期限は変わりません。'),
      h('div', { class: 'pair' }, field('量の持ち方', mode), unitField),
      field('おすすめの保存場所', storage),
      field('保存のコツ', tips),
    ],
    buttons: [{ label: '保存する', primary: true }],
    onsubmit: async () => {
      const newName = name.value.trim();
      await saveFood({
        ...food,
        name: newName,
        aliases: parseAliases(aliases.value, newName),
        quantityMode: mode.value,
        unit: mode.value === 'level' ? '' : unit.value.trim(),
        days: Object.fromEntries(DAY_KEYS.map((key) => [key, days[key].value === '' ? null : days[key].valueAsNumber])),
        storage: storage.value,
        tips: tips.value.trim(),
      });
      toast(`${newName}の辞書を保存しました`);
      await onsaved();
    },
  });
}

function dictionarySection() {
  const list = h('ul', { class: 'dictionary' });
  const refresh = async (focusId) => {
    const foods = await loadFoods();
    list.replaceChildren(...foods.map((food) => h('li', {},
      button([h('b', {}, food.name), h('small', {}, daysSummary(food))], () => foodSheet(food, () => refresh(food.id)), { 'data-food': food.id }))));
    if (!foods.length) list.append(h('li', { class: 'hint' }, '食材を登録すると、ここに並びます。'));
    if (focusId) list.querySelector(`[data-food="${focusId}"]`)?.focus();
  };
  return { el: h('section', { class: 'panel' }, h('h2', {}, '食材辞書'), list), refresh };
}

export async function render(root) {
  const settings = await loadSettings();
  const dictionary = dictionarySection();
  await dictionary.refresh();
  const apiKey = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', value: settings.apiKey });
  const model = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', required: true, pattern: '\\s*[A-Za-z0-9._\\-]+\\s*', value: settings.model });
  const nearDays = h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 365, step: 1, required: true, value: settings.nearDays });
  const error = h('p', { class: 'error', role: 'alert' });

  const form = h('form', { class: 'panel' },
    field('Gemini APIキー', apiKey),
    h('p', { class: 'hint' },
      'キーは',
      h('a', { href: 'https://aistudio.google.com/apikey', target: '_blank', rel: 'noopener noreferrer' }, 'Google AI Studio'),
      'で作れます。このブラウザの中だけに保存し、Gemini以外には送りません。空にして保存すると消えます。'),
    field('モデル名', model),
    h('p', { class: 'hint' }, `初期値は ${DEFAULTS.model} です。`),
    field('期限が近いとみなす日数', nearDays),
    error,
    h('button', { type: 'submit', class: 'primary wide' }, '保存する'));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    try {
      await saveSettings({ apiKey: apiKey.value.trim(), model: model.value.trim(), nearDays: nearDays.valueAsNumber });
      toast('設定を保存しました');
    } catch (e) {
      error.textContent = `保存できませんでした。${e.message}`;
    }
  });
  root.replaceChildren(h('h1', {}, '設定'), form, dictionary.el);
}
