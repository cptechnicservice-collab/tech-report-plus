import type { Entity, QueueItem } from "./offline.types";
import { database, activeUserId, emitChange, OFFLINE_EVENT, LAST_SYNC_KEY } from "./offline.storage";
import { esquecerEdicao } from "./offline.cache";
import { lerPdfsPendentes } from "./offline.pdfs";
import { vincularItensAntigos } from "./offline.sync";
import { atualizarNaFila, trocarNaFila, type NovaOperacao } from "./offline.escrita";
export async function pendingCount() {
  if (typeof indexedDB === "undefined") return 0;
  const userId = await activeUserId();
  if (!userId) return 0;
  return (await (await database()).getAll("queue")).filter((item) => item.userId === userId).length;
}

export async function getQueueItems(): Promise<QueueItem[]> {
  if (typeof indexedDB === "undefined") return [];
  const userId = await activeUserId();
  if (!userId) return [];
  const db = await database();
  const items = await db.getAll("queue");
  return items.filter((item) => item.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function isRecordPending(entity: Entity, recordId: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  const userId = await activeUserId();
  if (!userId) return false;
  const db = await database();
  const items = await db.getAllFromIndex("queue", "entity", entity);
  return items.some((item) => item.recordId === recordId && item.userId === userId);
}

export async function getOfflineQueueStatus() {
  if (typeof indexedDB === "undefined")
    return {
      authenticated: false,
      pending: 0,
      failed: 0,
      attention: 0,
      firstError: undefined,
      lastSuccessfulSync: undefined,
      byEntity: {} as Record<Entity, number>,
      pdfs: 0,
    };
  const userId = await activeUserId();
  if (!userId)
    return {
      authenticated: false,
      pending: 0,
      failed: 0,
      attention: 0,
      firstError: undefined,
      lastSuccessfulSync: undefined,
      byEntity: {} as Record<Entity, number>,
      pdfs: 0,
    };
  const items = (await (await database()).getAll("queue")).filter((item) => item.userId === userId);
  const failedItems = items.filter((item) => item.lastError);
  // Originals of the PDFs already sent wait in their own list, but they are pending work too.
  const pdfs = await lerPdfsPendentes();

  const byEntity = items.reduce(
    (acc, item) => {
      acc[item.entity] = (acc[item.entity] || 0) + 1;
      return acc;
    },
    {} as Record<Entity, number>,
  );

  return {
    authenticated: true,
    pending: items.length + pdfs.length,
    failed: failedItems.length + pdfs.filter((pdf) => pdf.erro).length,
    attention: items.filter((item) => (item.attempts ?? 0) >= 3).length,
    firstError: failedItems[0]?.lastError ?? pdfs.find((pdf) => pdf.erro)?.erro,
    lastSuccessfulSync:
      typeof localStorage === "undefined"
        ? undefined
        : (localStorage.getItem(`${LAST_SYNC_KEY}:${userId}`) ?? undefined),
    byEntity,
    pdfs: pdfs.length,
  };
}

/** For a conflict, trying again means keeping this device's version. */
export async function retryQueueItem(queueId: number) {
  const userId = await activeUserId();
  if (!userId) return false;
  let mudou = false;
  await atualizarNaFila(queueId, (item) => {
    if (item.userId !== userId) return item;
    mudou = true;
    const { lastError: _erro, nextAttemptAt: _proxima, conflito, ...livre } = item;
    return { ...livre, attempts: 0, ...(conflito ? { forcar: true } : {}) };
  });
  if (mudou) emitChange();
  return mudou;
}

export async function discardQueueItem(queueId: number) {
  const userId = await activeUserId();
  if (!userId) return false;
  const item = await (await database()).get("queue", queueId);
  if (item?.userId !== userId) return false;
  if (item.conflito) await vincularItensAntigos(userId);
  await esquecerEdicao(item);
  // Parts and quote lines saved together with the discarded version go with it.
  await trocarNaFila([], (outro) => outro.queueId === queueId || (Boolean(item.conflito) && outro.userId === userId
    && (outro.payload?.["apontamento_id"] === item.recordId || outro.payload?.["orcamento_id"] === item.recordId)));
  return true;
}

export async function getPendingRecordIds(entity: Entity) {
  if (typeof indexedDB === "undefined") return new Set<string>();
  const userId = await activeUserId();
  if (!userId) return new Set<string>();
  const items = (await (await database()).getAllFromIndex("queue", "entity", entity)).filter(
    (item) => item.userId === userId,
  );
  return new Set(items.map((item) => item.recordId));
}

export function subscribeOfflineStatus(listener: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(OFFLINE_EVENT, listener);
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener(OFFLINE_EVENT, listener);
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** Replaces the pending change of each record atomically; `descartar` also drops operations made useless by it. */
export async function enqueue(item: NovaOperacao | NovaOperacao[], descartar?: (item: QueueItem) => boolean) {
  await trocarNaFila(Array.isArray(item) ? item : [item], descartar);
}

export async function requireUserId() {
  const userId = await activeUserId();
  if (!userId) throw new Error("Entre novamente para salvar seus dados.");
  return userId;
}
export async function getPendingApontamentoIds() {
  if (typeof indexedDB === "undefined") return new Set<string>();
  const userId = await activeUserId();
  if (!userId) return new Set<string>();
  const items = (
    await (await database()).getAllFromIndex("queue", "entity", "apontamentos")
  ).filter((item) => item.userId === userId);
  return new Set(items.map((item) => item.recordId));
}
