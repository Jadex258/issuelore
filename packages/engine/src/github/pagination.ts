export type Page<T> = {
  items: T[];
  page: number;
  perPage: number;
  rawCount?: number;
};

export type PagedRead<T> = {
  items: T[];
  pages: number;
  truncated: boolean;
  complete: boolean;
};

/**
 * Reads pages by number. The browser cannot read the Link header, so the stop
 * rule is "a page with fewer items than the page size is the last page". A hard
 * page cap always wins and is reported as truncation when the last page was full.
 */
export async function readPages<T>(
  fetchPage: (page: number) => Promise<Page<T>>,
  options: { maxPages: number },
): Promise<PagedRead<T>> {
  const items: T[] = [];
  let page = 1;
  let pages = 0;

  for (;;) {
    if (pages >= options.maxPages) {
      return { items, pages, truncated: true, complete: false };
    }
    const result = await fetchPage(page);
    pages++;
    items.push(...result.items);
    if ((result.rawCount ?? result.items.length) < result.perPage) {
      return { items, pages, truncated: false, complete: true };
    }
    if (pages >= options.maxPages) {
      return { items, pages, truncated: true, complete: false };
    }
    page++;
  }
}
