// 設定の読み書き。APIキーもこのブラウザの中だけに保存する。
import * as db from './db.js';

export const DEFAULTS = {
  apiKey: '',
  model: 'gemini-3.5-flash-lite',
  nearDays: 3,
};

export async function loadSettings() {
  const rows = await db.read(['settings'], (tx) => tx.getAll('settings'));
  return { ...DEFAULTS, ...Object.fromEntries(rows.map((row) => [row.key, row.value])) };
}

export function saveSettings(values) {
  return db.write(['settings'], async (tx) => {
    for (const [key, value] of Object.entries(values)) await tx.put('settings', { key, value });
  });
}
