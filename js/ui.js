// 画面の部品。文字は必ずテキストとして入れる（HTMLとして解釈させない）。

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') continue;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat().filter((child) => child != null && child !== false));
  // select は選択肢を入れたあとでないと値が決まらない。
  if (props.value != null) el.value = props.value;
  return el;
}

export const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);

export const field = (label, control, props = {}) =>
  h('label', { ...props, class: `field ${props.class ?? ''}` }, h('span', {}, label), control);

export const options = (entries) =>
  Object.entries(entries).map(([value, label]) => h('option', { value }, label));

let toastTimer;
export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('shown'), 3500);
}

/**
 * 画面の下から出る小窓。buttons の skipCheck が true のものは入力を検査しない。
 * onsubmit(value) が終わったら閉じ、失敗したら理由を出して開いたままにする。
 */
export function sheet({ title, body = [], buttons, onsubmit }) {
  const error = h('p', { class: 'error', role: 'alert' });
  const form = h('form', {},
    h('h2', { id: 'sheet-title' }, title),
    body,
    error,
    h('div', { class: 'sheet-actions' },
      buttons.map(({ label, value, primary, danger, skipCheck }) =>
        h('button', { type: 'submit', value, formnovalidate: skipCheck, class: primary ? 'primary' : danger ? 'danger' : '' }, label)),
      button('やめる', () => dialog.close(), { class: 'quiet' })));
  const dialog = h('dialog', { 'aria-labelledby': 'sheet-title' }, form);
  let busy = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    error.textContent = '';
    try {
      await onsubmit(event.submitter?.value);
      dialog.close();
    } catch (e) {
      error.textContent = e.message;
    } finally {
      busy = false;
    }
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

export function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return y === new Date().getFullYear() ? `${m}/${d}` : `${y}/${m}/${d}`;
}
