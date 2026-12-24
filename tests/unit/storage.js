// Stands in for the browser's localStorage in the unit tests. Like there, a value that does not
// fit is refused: room is the number of characters for all keys and values.
export const createStorage = (values = {}, room = Infinity) => {
  const items = new Map();
  for (const [key, value] of Object.entries(values)) {
    items.set(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  const used = () => [...items].reduce((sum, [key, value]) => sum + key.length + value.length, 0);
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      const before = items.get(key);
      items.set(key, String(value));
      if (used() <= room) return;
      if (before === undefined) items.delete(key);
      else items.set(key, before);
      throw new DOMException(
        `Setting the value of '${key}' exceeded the quota.`,
        "QuotaExceededError",
      );
    },
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
    key: (index) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
};

// Makes it the localStorage of the code under test. Gives the map behind it.
export const useStorage = (values) => {
  const localStorage = createStorage(values);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  return localStorage.items;
};
