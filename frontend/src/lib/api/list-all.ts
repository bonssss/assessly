/** Largest page the backend allows. */
export const MAX_PAGE_SIZE = 500;

/** Loads every page of a list, for screens that search and filter in the browser. */
export async function listAll<T>(
  loadPage: (page: number) => Promise<{ items: T[]; total: number }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const { items, total } = await loadPage(page);
    all.push(...items);
    if (items.length === 0 || all.length >= total) return all;
  }
}
