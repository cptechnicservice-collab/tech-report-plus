import type { PersistedClient } from "@tanstack/react-query-persist-client";
import type { Entity, QueueItem } from "./offline.types";
import { SEM_REVISAO } from "./offline.versao";
import { activeUserId, database, scopedKey, CACHE_CLIENTES, CACHE_APONTAMENTOS, CACHE_APONTAMENTO_PECAS, CACHE_VALORES, CACHE_AGENDAMENTOS, CACHE_PECAS, CACHE_RELATORIOS, CACHE_EMPRESA, CACHE_ORCAMENTOS } from "./offline.storage";
export async function readCached<T>(key: string): Promise<T | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  return (await (await database()).get("cache", await scopedKey(key))) as T | undefined;
}

export async function writeCached<T>(key: string, value: T) {
  if (typeof indexedDB === "undefined") return;
  // An answer that arrives after the account changed belongs to the previous one and is dropped.
  const uid = await activeUserId();
  if ((Array.isArray(value) ? value : [value]).some((linha: { user_id?: unknown } | null) => linha?.user_id && linha.user_id !== uid)) return;
  await (await database()).put("cache", value, uid ? `${uid}:${key}` : `signed-out:${key}`);
}

export const queryPersister = {
  persistClient: (client: PersistedClient) => writeCached("react-query", client),
  restoreClient: () => readCached<PersistedClient>("react-query"),
  removeClient: async () => {
    if (typeof indexedDB !== "undefined")
      await (await database()).delete("cache", await scopedKey("react-query"));
  },
};
export const offlineCacheKeys = {
  clientes: CACHE_CLIENTES,
  apontamentos: CACHE_APONTAMENTOS,
  apontamentoPecas: CACHE_APONTAMENTO_PECAS,
  valores: CACHE_VALORES,
  agendamentos: CACHE_AGENDAMENTOS,
  pecas: CACHE_PECAS,
  relatorios: CACHE_RELATORIOS,
  empresa: CACHE_EMPRESA,
  orcamentos: CACHE_ORCAMENTOS,
};
/** The cached list where each kind of record appears. */
export const LISTA_DA_ENTIDADE: Record<Entity, string> = {
  clientes: CACHE_CLIENTES, apontamentos: CACHE_APONTAMENTOS, apontamento_pecas: CACHE_APONTAMENTO_PECAS, valores_vigencia: CACHE_VALORES,
  agendamentos: CACHE_AGENDAMENTOS, pecas: CACHE_PECAS, relatorios_salvos: CACHE_RELATORIOS, dados_empresa: CACHE_EMPRESA, orcamentos: CACHE_ORCAMENTOS,
  orcamento_itens: CACHE_ORCAMENTOS, recebimentos_avulsos: "recebimentos-avulsos", lembretes: "lembretes",
};

/** After the sync, the local copy carries the server revision, so the next edit starts from it. */
export async function anotarRevisaoNoCache(entity: Entity, recordId: string, em: string, userId: string) {
  if (entity === "orcamento_itens") return;
  const tx = (await database()).transaction("cache", "readwrite");
  const chave = `${userId}:${LISTA_DA_ENTIDADE[entity]}`;
  const valor = await tx.store.get(chave) as { id: string } | { id: string }[] | undefined;
  const marcar = (linha: { id: string }) => linha.id === recordId ? { ...linha, updated_at: em } : linha;
  if (valor) await tx.store.put(Array.isArray(valor) ? valor.map(marcar) : marcar(valor), chave);
  await tx.done;
}

/** A discarded edit must not pass for a confirmed copy: after a conflict it leaves the device; otherwise it stays only until the next list. */
export async function esquecerEdicao(item: Pick<QueueItem, "entity" | "action" | "recordId" | "payload" | "userId" | "conflito">) {
  if (item.action !== "upsert") return;
  const id = item.entity === "orcamento_itens" ? item.payload?.["orcamento_id"] : item.recordId;
  const tx = (await database()).transaction("cache", "readwrite");
  const chave = `${item.userId}:${LISTA_DA_ENTIDADE[item.entity]}`;
  const valor = await tx.store.get(chave) as { id: string } | { id: string }[] | undefined;
  const marcar = (linha: { id: string }) => linha.id === id ? { ...linha, updated_at: SEM_REVISAO } : linha;
  if (Array.isArray(valor)) await tx.store.put(item.conflito ? valor.filter((linha) => linha.id !== id) : valor.map(marcar), chave);
  else if (valor && item.conflito) await tx.store.delete(chave);
  else if (valor) await tx.store.put(marcar(valor), chave);
  await tx.done;
}
