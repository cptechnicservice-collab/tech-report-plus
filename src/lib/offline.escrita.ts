import type { Entity, QueueItem } from "./offline.types";
import { activeUserId, database, emitChange } from "./offline.storage";

export type NovaOperacao = Omit<QueueItem, "queueId" | "createdAt">;
let vez: Promise<unknown> = Promise.resolve();

/**
 * One write at a time: a direct save and the sync of an older change to the same record never overlap.
 * Web Locks extends the turn to other open windows of the app.
 */
export function comTrava<T>(tarefa: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks?.request)
    return navigator.locks.request("cp-technic-escrita", tarefa) as Promise<T>;
  const resultado = vez.then(tarefa, tarefa);
  vez = resultado.catch(() => undefined);
  return resultado;
}

/** Single IndexedDB transaction: either every replacement is stored or the previous queue stays as it was. */
export async function trocarNaFila(novas: NovaOperacao[], descartar: (item: QueueItem) => boolean = () => false) {
  const db = await database();
  const tx = db.transaction("queue", "readwrite");
  const mesma = (item: QueueItem) => novas.some((nova) => nova.userId === item.userId && nova.entity === item.entity && nova.recordId === item.recordId);
  const criadaEm = Date.now();
  try {
    for (const item of await tx.store.getAll()) if (item.queueId != null && (mesma(item) || descartar(item))) await tx.store.delete(item.queueId);
    for (const [indice, nova] of novas.entries()) await tx.store.add({ ...nova, createdAt: criadaEm + indice / 1000 });
    await tx.done;
  } catch (error) {
    try { tx.abort(); } catch { /* Already aborted by the browser. */ }
    await tx.done.catch(() => undefined);
    throw error;
  }
  emitChange();
}

/** Changes a queued operation only while it is still the same one. */
export async function atualizarNaFila(queueId: number, mudar: (item: QueueItem) => QueueItem | null) {
  const tx = (await database()).transaction("queue", "readwrite");
  const item = await tx.store.get(queueId);
  const novo = item ? mudar(item) : null;
  if (item && novo) await tx.store.put(novo);
  else if (item) await tx.store.delete(queueId);
  await tx.done;
  return Boolean(item);
}

/** What the server already has from a direct save no longer belongs in the queue. */
async function liquidar(entity: Entity, recordId: string, tambem?: (item: QueueItem) => boolean) {
  if (typeof indexedDB === "undefined") return;
  const userId = await activeUserId();
  if (!userId) return;
  await trocarNaFila([], (item) => item.userId === userId
    && ((item.entity === entity && (item.recordId === recordId || entity === "dados_empresa")) || Boolean(tambem?.(item))));
}

/** Wraps a save/delete so an older queued change can never come back over a newer direct one. */
export function comFila<A extends unknown[], R extends { queued: boolean }>(
  entity: Entity, idDe: (...args: A) => string, gravar: (...args: A) => Promise<R>, tambem?: (item: QueueItem, ...args: A) => boolean,
) {
  return (...args: A): Promise<R> => comTrava(async () => {
    const resultado = await gravar(...args);
    if (!resultado.queued) await liquidar(entity, idDe(...args), tambem ? (item) => tambem(item, ...args) : undefined);
    return resultado;
  });
}
