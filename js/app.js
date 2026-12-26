// 画面の切り替え。
import * as inventory from './view-inventory.js';
import * as add from './view-add.js';
import * as settings from './view-settings.js';
import { h } from './ui.js';

const VIEWS = { inventory, add, settings };
const root = document.getElementById('view');
const tabs = document.querySelectorAll('[data-tab]');

async function show(tab) {
  for (const el of tabs) {
    if (el.dataset.tab === tab) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
  if (tab !== 'inventory') delete document.body.dataset.storage;
  try {
    await VIEWS[tab].render(root, { goTo: show, rerender: () => show(tab) });
  } catch (error) {
    console.error(error);
    root.replaceChildren(h('p', { class: 'error', role: 'alert' },
      `データを読み込めませんでした。ページを開き直してください。（${error.message}）`));
  }
  window.scrollTo(0, 0);
}

for (const el of tabs) el.addEventListener('click', () => show(el.dataset.tab));
show('inventory');
