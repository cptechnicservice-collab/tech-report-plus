import type { Entity, QueueItem } from "./offline.types";
import { database, activeUserId, emitChange, LAST_SYNC_KEY } from "./offline.storage";
import { isOffline, isNetworkError, errorMessage, timeoutSignal } from "./offline.utils";
import { supabase } from "@/integrations/supabase/client";
import { anotarRevisaoNoCache } from "./offline.cache";
import { atualizarNaFila, comTrava } from "./offline.escrita";
import { enviarOperacao, lembrarEnvio, marcarConflito } from "./offline.enviar";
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

/** Deletes queued before 27/12/2026 did not say which record the item belonged to. */
async function descobrirPai(item: QueueItem, campo: string): Promise<unknown> {
  const { data, error } = await supabase.from(item.entity as "apontamento_pecas").select("*").eq("id", item.recordId).abortSignal(timeoutSignal()).maybeSingle();
  if (error) throw error;
  return (data as Record<string, unknown> | null)?.[campo];
}

/** Needed before a record is discarded: an old delete without its record would run later and remove an item that must stay. */
export async function vincularItensAntigos(userId: string) {
  for (const item of await (await database()).getAll("queue")) {
    const campo = PAI[item.entity]?.[1];
    if (!campo || item.userId !== userId || item.queueId == null || item.payload?.[campo]) continue;
    if (isOffline()) throw new Error("Conecte-se à internet para descartar com segurança.");
    const pai = await descobrirPai(item, campo);
    if (pai) await atualizarNaFila(item.queueId, (atual) => ({ ...atual, payload: { ...atual.payload, [campo]: pai } }));
  }
}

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

  let parar = false;
  for (const { queueId } of items) {
    if (parar || queueId == null || await activeUserId() !== userId) break;
    // The item is read again on its turn: a save made meanwhile may have replaced or removed it.
    await comTrava(async () => {
      const item = await db.get("queue", queueId);
      if (!item || item.conflito) return;
      if (!force && item.nextAttemptAt && item.nextAttemptAt > Date.now()) return;
      try {
        // Items never go ahead of a main record that failed or waits for a choice.
        const pai = PAI[item.entity];
        if (pai) {
          const paiId = item.payload?.[pai[1]] ?? await descobrirPai(item, pai[1]);
          if (paiId && !item.payload?.[pai[1]]) await atualizarNaFila(queueId, (atual) => ({ ...atual, payload: { ...atual.payload, [pai[1]]: paiId } }));
          if ((await db.getAllFromIndex("queue", "entity", pai[0])).some((outro) => outro.userId === userId && outro.recordId === paiId)) return;
        }
        const resposta = await enviarOperacao(item, () => atualizarNaFila(queueId, (atual) => lembrarEnvio(atual, item.payload ?? {})));
        // The account changed meanwhile: the server answered for another one, so nothing is concluded.
        if (await activeUserId() !== userId) { parar = true; return; }
        if ("conflito" in resposta) { await atualizarNaFila(queueId, (atual) => ({ ...atual, ...marcarConflito(resposta.conflito, atual.attempts) })); return; }
        await atualizarNaFila(queueId, () => null);
        if (resposta.em) await anotarRevisaoNoCache(item.entity, item.recordId, resposta.em, userId);
        syncedQueryKeys.add(ENTITY_TO_QUERY_KEY[item.entity]);
      } catch (error) {
        if (isNetworkError(error) || await activeUserId() !== userId) { parar = true; return; }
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
