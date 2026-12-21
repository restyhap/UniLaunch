export interface PageSlice<T> {
  page: number;
  totalPages: number;
  pageSize: number;
  items: T[];
}

/**
 * 分页并夹紧页码：设置变化导致页数变少时，自动落到最后一页而不是显示空白。
 */
export function paginate<T>(
  items: readonly T[],
  pageSize: number,
  requestedPage: number,
): PageSlice<T> {
  const size = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  const safeRequested = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 0;
  const page = Math.min(Math.max(0, safeRequested), totalPages - 1);
  return {
    page,
    totalPages,
    pageSize: size,
    items: items.slice(page * size, page * size + size),
  };
}
