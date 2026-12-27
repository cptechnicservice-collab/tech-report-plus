import { toast } from "sonner";
import { readCached, writeCached } from "@/lib/offline.cache";
import { getQueueItems } from "@/lib/offline.queue";
import { isNetworkError, isOffline } from "@/lib/offline.utils";
import { SEM_REVISAO } from "@/lib/offline.versao";
import type { Entity } from "@/lib/offline.types";

/** Merge projections without replacing complete offline snapshots or pending local writes. */
export async function mergeListCache<T extends { id: string; updated_at?: string }>(key: string, entity: Entity, rows: T[]): Promise<T[]> {
  const cached = await readCached<T[]>(key) ?? [];
  const pending = (await getQueueItems()).filter((op) => op.entity === entity);
  const pendingIds = new Set(pending.map((op) => op.recordId));
  const byId = new Map(cached.map((row) => [row.id, row]));
  const copias: T[] = [];
  const merged = rows.filter((row) => !pendingIds.has(row.id)).map((row) => {
    const antigo = byId.get(row.id);
    if (!antigo?.updated_at || !row.updated_at || antigo.updated_at === row.updated_at) return { ...antigo, ...row };
    // Snapshots of another revision are never mixed with the new totals. The last complete copy stays apart, to be read without internet.
    if (antigo.updated_at !== SEM_REVISAO && Object.keys(antigo).some((campo) => !(campo in row))) copias.push(antigo);
    return row;
  });
  merged.push(...cached.filter((row) => pending.some((op) => op.recordId === row.id && op.action === "upsert")));
  if (copias.length > 0) {
    const novas = new Set(copias.map((row) => row.id));
    await writeCached(`${key}-copia`, [...copias, ...(await readCached<T[]>(`${key}-copia`) ?? []).filter((row) => !novas.has(row.id))].slice(0, 100));
  }
  await writeCached(key, merged);
  return merged;
}

/** A document made from an old copy needs a clear yes, because the notice on the screen goes away. */
export const confirmarCopiaAntiga = (registro?: { updated_at: string } | null) => registro?.updated_at !== SEM_REVISAO
  || window.confirm("Sem conexão: este PDF sairá de uma cópia antiga guardada no aparelho e pode não ter os valores atuais. Gerar mesmo assim?");

/**
 * Last complete copy of a record whose newer version was never opened on this device. Its revision never matches
 * the server, so saving from it always asks which version stays.
 */
export async function lerCopiaAntiga<T extends { id: string; updated_at: string }>(key: string, id: string, error: unknown): Promise<T | undefined> {
  if (!isOffline() && !isNetworkError(error)) return undefined;
  const copia = (await readCached<T[]>(`${key}-copia`))?.find((row) => row.id === id);
  if (!copia) return undefined;
  toast.info(`Sem conexão: esta é a cópia guardada em ${new Date(copia.updated_at).toLocaleDateString("pt-BR")}. Pode haver uma versão mais nova.`, { id: "copia-antiga", duration: 8_000 });
  return { ...copia, updated_at: SEM_REVISAO };
}

export async function cacheCompleteRecord<T extends { id: string }>(key: string, record: T) {
  const cached = await readCached<T[]>(key) ?? [];
  await writeCached(key, [record, ...cached.filter((row) => row.id !== record.id)]);
}

export function measureList(name: string, rows: unknown, start: number) {
  console.debug("[performance] list", { name, bytes: new TextEncoder().encode(JSON.stringify(rows)).length, ms: Math.round(performance.now() - start) });
}
