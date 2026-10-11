export function ledgerPageWindow(totalCount, requestedStart, pageSize = 200) {
  const count = Number.isSafeInteger(totalCount) && totalCount > 0 ? totalCount : 0;
  const size = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 200;
  const latestStart = count ? Math.floor((count - 1) / size) * size : 0;
  const rawStart = Number.isSafeInteger(requestedStart) && requestedStart > 0 ? requestedStart : 0;
  const start = Math.min(latestStart, Math.floor(rawStart / size) * size);
  const end = Math.min(count, start + size);
  return {
    start,
    end,
    total: count,
    pageNumber: count ? start / size + 1 : 0,
    pageCount: count ? Math.floor((count - 1) / size) + 1 : 0,
    hasPrevious: start > 0,
    hasNext: end < count,
  };
}

export function isCurrentSnapshotResponse(requestId, currentRequestId, sessionKey, currentSessionKey) {
  return requestId === currentRequestId && sessionKey === currentSessionKey;
}
