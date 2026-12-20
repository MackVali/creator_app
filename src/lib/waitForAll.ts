// Like Promise.all, but keep the refresh indicator up even if a sibling fails early.
export async function waitForAll<T extends readonly unknown[] | []>(
  requests: T
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const results = await Promise.allSettled(requests);
  return results.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  }) as { -readonly [K in keyof T]: Awaited<T[K]> };
}
