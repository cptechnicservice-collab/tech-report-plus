import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import type { Entity, QueueItem } from "./offline.types";
import { database } from "./offline.storage";
import { esperarNaFila, isOffline, timeoutSignal } from "./offline.utils";
import { mesmoConteudo } from "./offline.versao";

type Conflito = NonNullable<QueueItem["conflito"]>;
type Resposta = { conflito: Conflito } | { em: string | null };
/** What a change carries to the queue when it could not be sent now. */
export type DadosFila = Pick<QueueItem, "base" | "desde" | "tentados" | "conflito" | "forcar" | "attempts" | "lastError">;

/**
 * What this open window itself wrote, so saving twice from the same screen is not a conflict.
 * It lives in memory on purpose: another window with an older screen must still be asked.
 */
const revisoes = new Map<string, { em: string; de: string[] }>();
/** Server revisions keep the time zone offset; times made on this device end in Z and are not revisions. */
const doServidor = (valor?: string | null): valor is string => typeof valor === "string" && /[+-]\d{2}(:?\d{2})?$/.test(valor) && valor.includes("T");

function anotarRevisao(recordId: string, em: string, anterior?: string) {
  const atual = revisoes.get(recordId);
  const de = [...(atual?.de ?? []), ...(atual ? [atual.em] : []), ...(anterior ? [anterior] : [])].filter((valor, i, lista) => valor !== em && lista.indexOf(valor) === i);
  revisoes.set(recordId, { em, de });
}

/** Another account, or a record that no longer exists, starts clean. */
export const esquecerRevisoes = (recordId?: string) => { if (recordId) revisoes.delete(recordId); else revisoes.clear(); };

function revisaoDe(recordId: string, informada?: string | null): string | undefined {
  const propria = revisoes.get(recordId);
  if (!doServidor(informada)) return propria?.em;
  return propria?.de.includes(informada) ? propria.em : informada;
}

type Enviados = Pick<QueueItem, "tentado" | "tentados">;
const igual = (a: Record<string, unknown>, b: Record<string, unknown>) => mesmoConteudo(a, b) && mesmoConteudo(b, a);
const enviados = (item: Enviados) => [...(item.tentados ?? []), ...(item.tentado ? [item.tentado] : [])].filter((conteudo, i, lista) => lista.findIndex((outro) => igual(outro, conteudo)) === i);
/**
 * Any content sent without an answer may be the one the server has, so none is forgotten while the change waits.
 * The list is only shortened for very long series, keeping the first one, and earlier for contents with embedded photos.
 */
export function lembrarEnvio<T extends Enviados>(item: T, payload: Record<string, unknown>) {
  const { tentado: _antigo, ...resto } = item;
  const lista = enviados({ tentados: [...enviados(item), payload] });
  const limite = JSON.stringify(payload).length > 300_000 ? 5 : 30;
  return { ...resto, tentados: lista.length > limite ? [...lista.slice(0, 1), ...lista.slice(1 - limite)] : lista };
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

/** Where a change starts from. A newer edit keeps the revision, or at least the moment, of the first one. */
async function origem(op: { entity: Entity; recordId: string; userId: string; revisao?: string | null | undefined }) {
  const pendente = await naFila(op.entity, op.recordId, op.userId);
  const base = pendente ? pendente.base : revisaoDe(op.recordId, op.revisao);
  const tentados = pendente ? enviados(pendente) : [];
  const fila: DadosFila = {
    ...(base ? { base } : {}), ...(pendente && !base ? { desde: pendente.desde ?? pendente.createdAt } : {}),
    ...(pendente?.forcar ? { forcar: true } : {}), ...(tentados.length > 0 ? { tentados } : {}),
  };
  return { pendente, base, fila };
}

export const marcarConflito = (conflito: Conflito, tentativas = 0) => ({ conflito, attempts: Math.max(3, tentativas), lastError: conflito.tipo === "excluido"
  ? "Este registro foi excluído depois desta alteração." : "Existe uma versão mais recente deste registro." });

/**
 * Writes one change only if the server row is still the one it was based on, so an edit made on another
 * device is never overwritten without the user choosing it. Without a base (older queue items) the clock decides.
 */
export async function enviarOperacao(item: Pick<QueueItem, "entity" | "action" | "recordId" | "payload" | "userId" | "createdAt" | "base" | "desde" | "tentado" | "tentados" | "forcar">, antesDeGravar: () => Promise<unknown> = async () => {}): Promise<Resposta> {
  const inicio = item.desde ?? item.createdAt;
  // Every synced table has id, user_id and updated_at; one table type keeps the calls checked.
  const tabela = item.entity as "clientes";
  const [chave, valor] = item.entity === "dados_empresa" ? ["user_id", item.userId] as const : ["id", item.recordId] as const;
  const { updated_at: _revisao, ...payload } = (item.payload ?? {}) as TablesUpdate<"clientes">;
  const gravar = async (revisao: string): Promise<string | null | undefined> => {
    const alvo = item.action === "delete" ? supabase.from(tabela).delete() : supabase.from(tabela).update(payload);
    const { data, error } = await alvo.eq(chave, valor).eq("updated_at", revisao).select("id,updated_at").abortSignal(timeoutSignal());
    if (error) throw error;
    if (!data[0]) return undefined;
    if (item.action === "delete") { esquecerRevisoes(item.recordId); return null; }
    anotarRevisao(item.recordId, data[0].updated_at, revisao);
    return data[0].updated_at;
  };
  if (item.action === "upsert") await antesDeGravar();
  if (item.base && !item.forcar) {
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
        if (item.base || (exclusao && Date.parse(exclusao.created_at) > inicio)) return { conflito: { em: exclusao?.created_at ?? new Date().toISOString(), tipo: "excluido" } };
      }
      const { data: novo, error: erroNovo } = await criar(item.entity, payload);
      // Another device created it between the reading and this write: read again and compare.
      if (erroNovo?.code === "23505" && tentativa < 2) continue;
      if (erroNovo) throw erroNovo;
      if (novo[0]) anotarRevisao(item.recordId, novo[0].updated_at);
      return { em: novo[0]?.updated_at ?? null };
    }
    if (item.action === "upsert" && mesmoConteudo(payload, atual)) { anotarRevisao(item.recordId, atual.updated_at, item.base); return { em: atual.updated_at }; }
    const daqui = item.forcar || enviados(item).some((conteudo) => mesmoConteudo(conteudo, atual));
    if (!daqui && (item.base ? atual.updated_at !== item.base : Date.parse(atual.updated_at) > inicio)) return { conflito: { em: atual.updated_at, tipo: "alterado" } };
    const em = await gravar(atual.updated_at);
    if (em !== undefined) return { em };
  }
  throw new Error("O registro mudou durante o envio. Uma nova tentativa será feita.");
}

/** Direct save. When it cannot be sent now, `fila` tells how the change must wait. */
export async function gravarAgora(op: { entity: Entity; recordId: string; payload: Record<string, unknown>; userId: string; revisao?: string | null | undefined; soFila?: boolean }): Promise<{ gravado: true; em?: string } | { gravado: false; fila: DadosFila }> {
  const { pendente, base, fila } = await origem(op);
  if (pendente?.conflito) return { gravado: false, fila: { ...fila, ...marcarConflito(pendente.conflito) } };
  if (isOffline() || op.soFila) return { gravado: false, fila };
  try {
    if (!pendente && !base) {
      // A new record is only inserted: if it already exists, the comparison below decides.
      const { data, error } = await criar(op.entity, op.payload);
      if (!error) { const em = data?.[0]?.updated_at; if (em) anotarRevisao(op.recordId, em); return { gravado: true, ...(em ? { em } : {}) }; }
      if (error.code !== "23505") throw error;
    }
    const resposta = await enviarOperacao({ entity: op.entity, action: "upsert", recordId: op.recordId, payload: op.payload, userId: op.userId, createdAt: pendente?.createdAt ?? (op.revisao ? Date.now() : 0), ...fila });
    if ("conflito" in resposta) return { gravado: false, fila: { ...fila, ...marcarConflito(resposta.conflito) } };
    return { gravado: true, ...(resposta.em ? { em: resposta.em } : {}) };
  } catch (error) {
    if (!esperarNaFila(error)) throw error;
    return { gravado: false, fila: lembrarEnvio(fila, op.payload) };
  }
}

/** Direct delete, only while the server still has the version shown on this device. */
export async function excluirAgora(op: { entity: Entity; recordId: string; userId: string; revisao?: string | null | undefined }): Promise<{ gravado: true } | { gravado: false; fila: DadosFila }> {
  const { pendente, base, fila } = await origem(op);
  if (isOffline()) return { gravado: false, fila };
  try {
    if (!pendente && !base) {
      const { error } = await supabase.from(op.entity as "clientes").delete().eq("id", op.recordId).abortSignal(timeoutSignal());
      if (error) throw error;
      esquecerRevisoes(op.recordId);
      return { gravado: true };
    }
    const resposta = await enviarOperacao({ entity: op.entity, action: "delete", recordId: op.recordId, userId: op.userId, createdAt: pendente?.createdAt ?? Date.now(), ...fila });
    return "conflito" in resposta ? { gravado: false, fila: { ...fila, ...marcarConflito(resposta.conflito) } } : { gravado: true };
  } catch (error) {
    if (!esperarNaFila(error)) throw error;
    return { gravado: false, fila };
  }
}
