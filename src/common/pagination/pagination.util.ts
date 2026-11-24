export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function getPaginationMeta(
  page: number,
  limit: number,
  total: number,
): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}
export async function paginate<T>(
  page: number,
  limit: number,
  findMany: (skip: number, take: number) => Promise<T[]>,
  count: () => Promise<number>,
) {
  const skip = (page - 1) * limit;

  const [data, total] = await Promise.all([
    findMany(skip, limit),
    count(),
  ]);

  return {
    data,
    meta: getPaginationMeta(page, limit, total),
  };
}