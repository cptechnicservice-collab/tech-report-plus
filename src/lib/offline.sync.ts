import type { Entity, QueueItem } from "./offline.types";
import { database, activeUserId, emitChange, LAST_SYNC_KEY } from "./offline.storage";
import { isOffline, isNetworkError, errorMessage, timeoutSignal } from "./offline.utils";
import { atualizarNaFila, comTrava } from "./offline.escrita";
import { enviarOperacao, marcarConflito } from "./offline.enviar";
const RETRY_DELAYS = [5_000, 15_000, 60_000, 300_000, 900_000] as const;
let syncInProgress: Promise<string[]> | null = null;
const ENTITY_TO_QUERY_KEY: Record<Entity, string> = {
  clientes: "clientes",
  apontamentos: "apontamentos",
  apontamento_pecas: "apontamentos",
  valores_vigencia: "valores",
  agendamentos: "agendamentos",
  pecas: "pecas",
  relatorios_salvos: "relatorios-salvos",
  recebimentos_avulsos: "recebimentos-avulsos",
  lembretes: "lembretes",
  dados_empresa: "dados-empresa",
  orcamentos: "orcamentos",
  orcamento_itens: "orcamentos",
};
const PAI: Partial<Record<Entity, readonly [Entity, string]>> = { apontamento_pecas: ["apontamentos", "apontamento_id"], orcamento_itens: ["orcamentos", "orcamento_id"] };

async function runOfflineQueue(force: boolean): Promise<string[]> {
  const syncedQueryKeys = new Set<string>();
  if (isOffline() || typeof indexedDB === "undefined") return [];
  const userId = await activeUserId();
  if (!userId) return [];
  const db = await database();
  const allItems = await db.getAll("queue");
  const items = allItems.filter((i) => i.userId === userId);
  if (items.length === 0) return [];

  items.sort((a, b) => {
    const priority = (item: QueueItem) =>
      item.entity === "valores_vigencia" || item.entity === "dados_empresa"
        ? 0
        : item.entity === "clientes"
          ? 1
          : item.entity === "orcamentos" || item.entity === "apontamentos"
            ? 2
            : item.entity === "orcamento_itens" || item.entity === "apontamento_pecas"
              ? 3
              : 4;
    return priority(a) - priority(b) || a.createdAt - b.createdAt;
  });

  let semRede = false;
  for (const { queueId } of items) {
    if (semRede || queueId == null) break;
    // The item is read again on its turn: a save made meanwhile may have replaced or removed it.
    await comTrava(async () => {
      const item = await db.get("queue", queueId);
      if (!item || item.conflito) return;
      const pai = PAI[item.entity];
      // Items never go ahead of a main record that failed or waits for a choice.
      if (pai && (await db.getAllFromIndex("queue", "entity", pai[0])).some((outro) => outro.userId === userId && outro.recordId === item.payload?.[pai[1]])) return;
      if (!force && item.nextAttemptAt && item.nextAttemptAt > Date.now()) return;
      try {
        const resposta = await enviarOperacao(item);
        if ("conflito" in resposta) { await atualizarNaFila(queueId, (atual) => ({ ...atual, ...marcarConflito(resposta.conflito, atual.attempts) })); return; }
        await atualizarNaFila(queueId, () => null);
        syncedQueryKeys.add(ENTITY_TO_QUERY_KEY[item.entity]);
      } catch (error) {
        if (isNetworkError(error)) { semRede = true; const { payload } = item; if (payload) await atualizarNaFila(queueId, (atual) => ({ ...atual, tentado: payload })); return; }
        const attempts = (item.attempts ?? 0) + 1;
        const delay = RETRY_DELAYS[Math.min(attempts - 1, RETRY_DELAYS.length - 1)] ?? 900_000;
        await atualizarNaFila(queueId, (atual) => ({ ...atual, attempts, lastError: errorMessage(error), nextAttemptAt: Date.now() + delay }));
      }
    });
  }
  const remaining = (await db.getAll("queue")).filter((item) => item.userId === userId);
  if (remaining.length === 0 && typeof localStorage !== "undefined") {
    localStorage.setItem(`${LAST_SYNC_KEY}:${userId}`, new Date().toISOString());
  }
  emitChange();
  return Array.from(syncedQueryKeys);
}

export async function syncOfflineQueue(options?: { force?: boolean }): Promise<string[]> {
  if (syncInProgress) return syncInProgress;
  syncInProgress = runOfflineQueue(options?.force ?? false).finally(() => {
    syncInProgress = null;
  });
  return syncInProgress;
}
