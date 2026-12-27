import { offlineCacheKeys } from "./offline.cache";
import { CHAVE_PDFS } from "./offline.pdfs";
import { getOfflineQueueStatus } from "./offline.queue";
import { syncOfflineQueue } from "./offline.sync";
import { isOffline } from "./offline.utils";
import { database, emitChange } from "./offline.storage";
import type { Entity } from "./offline.types";
import { enviarPdfsPendentes } from "./pdf-enviados";

const LISTA: Record<Entity, string> = {
  clientes: offlineCacheKeys.clientes, apontamentos: offlineCacheKeys.apontamentos, apontamento_pecas: offlineCacheKeys.apontamentoPecas,
  valores_vigencia: offlineCacheKeys.valores, agendamentos: offlineCacheKeys.agendamentos, pecas: offlineCacheKeys.pecas,
  relatorios_salvos: offlineCacheKeys.relatorios, dados_empresa: offlineCacheKeys.empresa, orcamentos: offlineCacheKeys.orcamentos,
  orcamento_itens: offlineCacheKeys.orcamentos, recebimentos_avulsos: "recebimentos-avulsos", lembretes: "lembretes",
};

/** Tries to send everything before leaving and says how many changes are still only on this device. */
export async function pendentesAoSair(aviso: () => void = () => {}): Promise<number> {
  if ((await getOfflineQueueStatus()).pending === 0) return 0;
  if (!isOffline()) {
    aviso();
    const envio = Promise.all([syncOfflineQueue({ force: true }), enviarPdfsPendentes(true)]).catch(() => undefined);
    await Promise.race([envio, new Promise((resolver) => setTimeout(resolver, 8_000))]);
  }
  return (await getOfflineQueueStatus()).pending;
}

/** Signing out removes the cached lists but never what was not sent yet: it waits for the same account. */
export async function limparAoSair() {
  if (typeof indexedDB === "undefined") return;
  const tx = (await database()).transaction(["cache", "queue"], "readwrite");
  const cache = tx.objectStore("cache");
  const fila = await tx.objectStore("queue").getAll();
  for (const chave of await cache.getAllKeys()) {
    const nome = String(chave);
    if (nome.endsWith(`:${CHAVE_PDFS}`)) continue;
    const ids = new Set(fila.filter((item) => nome === `${item.userId}:${LISTA[item.entity]}`).map((item) => item.recordId));
    const valor: unknown = ids.size > 0 ? await cache.get(chave) : undefined;
    const manter = Array.isArray(valor) ? valor.filter((linha: { id?: string }) => ids.has(linha.id ?? "")) : valor;
    if (manter === undefined) await cache.delete(chave); else await cache.put(manter, chave);
  }
  await tx.done;
  emitChange();
}
