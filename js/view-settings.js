// 設定画面。
import { DEFAULTS, loadSettings, saveSettings } from './settings.js';
import { field, h, toast } from './ui.js';

export async function render(root) {
  const settings = await loadSettings();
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
  root.replaceChildren(h('h1', {}, '設定'), form);
}
