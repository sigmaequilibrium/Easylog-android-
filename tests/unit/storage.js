// Stands in for the browser's localStorage in the unit tests. Gives the map behind it.
export const useStorage = (values = {}) => {
  const items = new Map();
  for (const [key, value] of Object.entries(values)) {
    items.set(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  const localStorage = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  return items;
};
