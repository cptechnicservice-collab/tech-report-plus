import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import type { Entity, QueueItem } from "./offline.types";
import { database, activeUserId, emitChange, LAST_SYNC_KEY } from "./offline.storage";
import { isOffline, isNetworkError, errorMessage, timeoutSignal } from "./offline.utils";
import { atualizarNaFila, comTrava } from "./offline.escrita";
import { mesmoConteudo } from "./offline.versao";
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
type Conflito = NonNullable<QueueItem["conflito"]>;
/**
 * Sends one queued change. The server row is compared first and written only if it is still that same version,
 * so a newer edit is never overwritten without the user choosing it.
 */
async function enviarOperacao(item: QueueItem): Promise<Conflito | null> {
  // Every synced table has id, user_id and updated_at; one table type keeps the calls checked.
  const tabela = item.entity as "clientes";
  const [chave, valor] = item.entity === "dados_empresa" ? ["user_id", item.userId] as const : ["id", item.recordId] as const;
  const payload = (item.payload ?? {}) as TablesUpdate<"clientes">;
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const { data: atual, error } = await supabase.from(tabela).select("*").eq(chave, valor).abortSignal(timeoutSignal()).maybeSingle();
    if (error) throw error;
    if (!atual) {
      if (item.action === "delete") return null;
      if (!item.forcar) {
        const { data: exclusao, error: erroExclusao } = await supabase.from("registros_versoes").select("created_at").eq("registro_id", item.recordId).eq("operacao", "delete")
          .order("created_at", { ascending: false }).limit(1).abortSignal(timeoutSignal()).maybeSingle();
        if (erroExclusao) throw erroExclusao;
        if (exclusao && Date.parse(exclusao.created_at) > item.createdAt) return { em: exclusao.created_at, tipo: "excluido" };
      }
      const { error: erroNovo } = await supabase.from(tabela).upsert(payload as TablesUpdate<"clientes"> & { nome: string }, { onConflict: chave }).abortSignal(timeoutSignal());
      if (erroNovo) throw erroNovo;
      return null;
    }
    if (item.action === "upsert" && mesmoConteudo(payload, atual)) return null;
    if (!item.forcar && Date.parse(atual.updated_at) > item.createdAt) return { em: atual.updated_at, tipo: "alterado" };
    const alvo = item.action === "delete" ? supabase.from(tabela).delete() : supabase.from(tabela).update(payload);
    const { data: gravados, error: erroGravar } = await alvo.eq(chave, valor).eq("updated_at", atual.updated_at).select("id").abortSignal(timeoutSignal());
    if (erroGravar) throw erroGravar;
    if (gravados.length > 0) return null;
  }
  throw new Error("O registro mudou durante o envio. Uma nova tentativa será feita.");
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

  let semRede = false;
  for (const { queueId } of items) {
    if (semRede || queueId == null) break;
    // The item is read again on its turn: a save made meanwhile may have replaced or removed it.
    await comTrava(async () => {
      const item = await db.get("queue", queueId);
      if (!item || item.conflito) return;
      if (!force && item.nextAttemptAt && item.nextAttemptAt > Date.now()) return;
      try {
        const conflito = await enviarOperacao(item);
        if (conflito) {
          await atualizarNaFila(queueId, (atual) => ({ ...atual, conflito, attempts: Math.max(3, atual.attempts ?? 0), lastError: conflito.tipo === "excluido"
            ? "Este registro foi excluído depois desta alteração." : "Existe uma versão mais recente deste registro." }));
          return;
        }
        await atualizarNaFila(queueId, () => null);
        syncedQueryKeys.add(ENTITY_TO_QUERY_KEY[item.entity]);
      } catch (error) {
        if (isNetworkError(error)) { semRede = true; return; }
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
