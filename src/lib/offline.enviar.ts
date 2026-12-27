import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import type { Entity, QueueItem } from "./offline.types";
import { readCached, writeCached } from "./offline.cache";
import { database } from "./offline.storage";
import { esperarNaFila, isOffline, timeoutSignal } from "./offline.utils";
import { mesmoConteudo } from "./offline.versao";

type Conflito = NonNullable<QueueItem["conflito"]>;
type Resposta = { conflito: Conflito } | { em: string | null };
/** What a change carries to the queue when it could not be sent now. */
export type DadosFila = Pick<QueueItem, "base" | "tentado" | "conflito" | "forcar" | "attempts" | "lastError">;

const REVISOES = "revisoes-proprias";
type Revisoes = Record<string, { em: string; de: string[] }>;
/** Server revisions keep the time zone offset; times made on this device end in Z and are not revisions. */
const doServidor = (valor?: string | null): valor is string => typeof valor === "string" && /[+-]\d{2}(:?\d{2})?$/.test(valor) && valor.includes("T");

/** Remembers what this device itself wrote, so saving twice from the same screen is not a conflict. */
async function anotarRevisao(recordId: string, em: string, anterior?: string) {
  const revisoes = await readCached<Revisoes>(REVISOES) ?? {};
  const { [recordId]: atual, ...outras } = revisoes;
  const de = [...(atual?.de ?? []), ...(atual ? [atual.em] : []), ...(anterior ? [anterior] : [])].filter((valor, i, lista) => valor !== em && lista.indexOf(valor) === i).slice(-5);
  await writeCached(REVISOES, Object.fromEntries([...Object.entries(outras).slice(-199), [recordId, { em, de }]]));
}

async function revisaoDe(recordId: string, informada?: string | null): Promise<string | undefined> {
  const propria = (await readCached<Revisoes>(REVISOES) ?? {})[recordId];
  if (!doServidor(informada)) return propria?.em;
  return propria?.de?.includes(informada) ? propria.em : informada;
}

/** Never overwrites: a row created meanwhile by another device returns 23505. */
function criar(entity: Entity, { updated_at: _revisao, ...payload }: Record<string, unknown>) {
  return supabase.from(entity as "clientes").insert(payload as { nome: string }).select("id,updated_at").abortSignal(timeoutSignal());
}

async function naFila(entity: Entity, recordId: string, userId: string): Promise<QueueItem | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  return (await (await database()).getAllFromIndex("queue", "entity", entity)).find((item) => item.userId === userId && (item.recordId === recordId || entity === "dados_empresa"));
}

/** Items wait for their record: they never go ahead of a main record that is still queued or in conflict. */
export async function paiNaFila(entity: "apontamentos" | "orcamentos", recordId: string, userId: string) {
  return Boolean(await naFila(entity, recordId, userId));
}

/** The server revision a queued change started from; a newer edit keeps the revision of the first one. */
export async function baseDaFila(entity: Entity, recordId: string, userId: string, informada?: string | null): Promise<DadosFila> {
  const pendente = await naFila(entity, recordId, userId);
  const base = pendente ? pendente.base : await revisaoDe(recordId, informada);
  return base ? { base } : {};
}

export const marcarConflito = (conflito: Conflito, tentativas = 0) => ({ conflito, attempts: Math.max(3, tentativas), lastError: conflito.tipo === "excluido"
  ? "Este registro foi excluído depois desta alteração." : "Existe uma versão mais recente deste registro." });

/**
 * Writes one change only if the server row is still the one it was based on, so an edit made on another
 * device is never overwritten without the user choosing it. Without a base (older queue items) the clock decides.
 */
export async function enviarOperacao(item: Pick<QueueItem, "entity" | "action" | "recordId" | "payload" | "userId" | "createdAt" | "base" | "tentado" | "forcar">): Promise<Resposta> {
  // Every synced table has id, user_id and updated_at; one table type keeps the calls checked.
  const tabela = item.entity as "clientes";
  const [chave, valor] = item.entity === "dados_empresa" ? ["user_id", item.userId] as const : ["id", item.recordId] as const;
  const { updated_at: _revisao, ...payload } = (item.payload ?? {}) as TablesUpdate<"clientes">;
  const gravar = async (revisao: string): Promise<string | null | undefined> => {
    const alvo = item.action === "delete" ? supabase.from(tabela).delete() : supabase.from(tabela).update(payload);
    const { data, error } = await alvo.eq(chave, valor).eq("updated_at", revisao).select("id,updated_at").abortSignal(timeoutSignal());
    if (error) throw error;
    if (!data[0]) return undefined;
    if (item.action === "delete") return null;
    await anotarRevisao(item.recordId, data[0].updated_at, revisao);
    return data[0].updated_at;
  };
  if (item.base && !item.forcar && item.action === "upsert") {
    const em = await gravar(item.base);
    if (em !== undefined) return { em };
  }
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const { data: atual, error } = await supabase.from(tabela).select("*").eq(chave, valor).abortSignal(timeoutSignal()).maybeSingle();
    if (error) throw error;
    if (!atual) {
      if (item.action === "delete") return { em: null };
      if (!item.forcar) {
        const { data: exclusao, error: erroExclusao } = await supabase.from("registros_versoes").select("created_at").eq("registro_id", item.recordId).eq("operacao", "delete")
          .order("created_at", { ascending: false }).limit(1).abortSignal(timeoutSignal()).maybeSingle();
        if (erroExclusao) throw erroExclusao;
        if (item.base || (exclusao && Date.parse(exclusao.created_at) > item.createdAt)) return { conflito: { em: exclusao?.created_at ?? new Date().toISOString(), tipo: "excluido" } };
      }
      const { data: novo, error: erroNovo } = await criar(item.entity, payload);
      // Another device created it between the reading and this write: read again and compare.
      if (erroNovo?.code === "23505" && tentativa < 2) continue;
      if (erroNovo) throw erroNovo;
      if (novo[0]) await anotarRevisao(item.recordId, novo[0].updated_at);
      return { em: novo[0]?.updated_at ?? null };
    }
    if (item.action === "upsert" && mesmoConteudo(payload, atual)) { await anotarRevisao(item.recordId, atual.updated_at, item.base); return { em: atual.updated_at }; }
    const daqui = item.forcar || (item.tentado && mesmoConteudo(item.tentado, atual));
    if (!daqui && (item.base ? atual.updated_at !== item.base : Date.parse(atual.updated_at) > item.createdAt)) return { conflito: { em: atual.updated_at, tipo: "alterado" } };
    const em = await gravar(atual.updated_at);
    if (em !== undefined) return { em };
  }
  throw new Error("O registro mudou durante o envio. Uma nova tentativa será feita.");
}

/** Direct save. When it cannot be sent now, `fila` tells how the change must wait. */
export async function gravarAgora(op: { entity: Entity; recordId: string; payload: Record<string, unknown>; userId: string; revisao?: string | null | undefined; soFila?: boolean }): Promise<{ gravado: true; em?: string } | { gravado: false; fila: DadosFila }> {
  const pendente = await naFila(op.entity, op.recordId, op.userId);
  const base = pendente ? pendente.base : await revisaoDe(op.recordId, op.revisao);
  const fila: DadosFila = { ...(base ? { base } : {}), ...(pendente?.forcar ? { forcar: true } : {}), ...(pendente?.tentado ? { tentado: pendente.tentado } : {}) };
  if (pendente?.conflito) return { gravado: false, fila: { ...fila, ...marcarConflito(pendente.conflito) } };
  if (isOffline() || op.soFila) return { gravado: false, fila };
  try {
    if (!pendente && !base) {
      // A new record is only inserted: if it already exists, the comparison below decides.
      const { data, error } = await criar(op.entity, op.payload);
      if (!error) { const em = data?.[0]?.updated_at; if (em) await anotarRevisao(op.recordId, em); return { gravado: true, ...(em ? { em } : {}) }; }
      if (error.code !== "23505") throw error;
    }
    const resposta = await enviarOperacao({ entity: op.entity, action: "upsert", recordId: op.recordId, payload: op.payload, userId: op.userId, createdAt: pendente?.createdAt ?? (op.revisao ? Date.now() : 0), ...fila });
    if ("conflito" in resposta) return { gravado: false, fila: { ...fila, ...marcarConflito(resposta.conflito) } };
    return { gravado: true, ...(resposta.em ? { em: resposta.em } : {}) };
  } catch (error) {
    if (!esperarNaFila(error)) throw error;
    return { gravado: false, fila: { ...fila, tentado: op.payload } };
  }
}
