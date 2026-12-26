// IndexedDBの読み書き。
const DB_NAME = 'food-inventory';
const DB_VERSION = 1;

let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('foods', { keyPath: 'id' });
      db.createObjectStore('stocks', { keyPath: 'id' });
      db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
      db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // 別のタブで新しい版が開かれたら、更新の邪魔をしないように閉じる。
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

const asPromise = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/**
 * 1つのトランザクションで読み書きする。途中で失敗したら全部取り消す。
 * work の中では、渡された tx の操作だけを await すること。
 */
async function run(mode, stores, work) {
  const db = await open();
  const tx = db.transaction(stores, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error('保存できませんでした'));
  });
  const api = {
    get: (store, key) => asPromise(tx.objectStore(store).get(key)),
    getAll: (store) => asPromise(tx.objectStore(store).getAll()),
    put: (store, value) => asPromise(tx.objectStore(store).put(value)),
    delete: (store, key) => asPromise(tx.objectStore(store).delete(key)),
  };
  try {
    const result = await work(api);
    await done;
    return result;
  } catch (error) {
    done.catch(() => {});
    try {
      tx.abort();
    } catch {
      // すでに終わっているトランザクションは取り消せない。
    }
    throw error;
  }
}

export const read = (stores, work) => run('readonly', stores, work);
export const write = (stores, work) => run('readwrite', stores, work);

/** "food_001" のような連番のidを、いまある行の次の番号で作る。 */
export function nextId(prefix, rows) {
  const max = rows.reduce((n, row) => Math.max(n, Number(row.id.slice(prefix.length + 1)) || 0), 0);
  return `${prefix}_${String(max + 1).padStart(3, '0')}`;
}
