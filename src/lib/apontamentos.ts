import { supabase } from "@/integrations/supabase/client";
import { offlineCacheKeys, readCached, writeCached } from "@/lib/offline";
import type { ValorVigencia } from "@/lib/financeiro";
import { fetchAllPages } from "@/lib/fetch-all-pages";

export type Cliente = {
  id: string;
  nome: string;
  cidade: string | null;
  cnpj: string | null;
  contato: string | null;
  telefone: string | null;
  ativo: boolean;
  observacoes: string | null;
  razao_social?: string | null;
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  uf?: string | null;
  email?: string | null;
  created_at: string;
  updated_at: string;
  user_id: string | null;
};

export type Apontamento = {
  id: string;
  usar_valores_cliente?: boolean;
  alertas_confirmados?: string[];
  data: string;
  cliente_id: string;
  cliente_final?: string | null;
  numero_serie?: string | null;
  maquina_servico: string | null;
  viagem_ida_saida: string | null;
  viagem_ida_chegada: string | null;
  trabalho_inicio: string | null;
  trabalho_fim: string | null;
  intervalo_inicio: string | null;
  intervalo_fim: string | null;
  viagem_volta_saida: string | null;
  viagem_volta_chegada: string | null;
  km_inicial: number | null;
  km_final: number | null;
  km_total: number | null;
  km_ida: number | null;
  km_volta: number | null;
  observacoes: string | null;
  diaria_tipo: string;
  diaria_moeda?: string | null;
  diaria_valor_usd?: number | null;
  despesas_moeda?: string | null;
  pedagio: number | null;
  outras_despesas: number | null;
  outras_despesas_descricao: string | null;
  sync_status: string;
  synced_at: string | null;
  external_row_id: string | null;
  created_at: string;
  updated_at: string;
  user_id: string | null;
};

export type ApontamentoComCliente = Apontamento & { clientes: Cliente | null };

/** minutos desde 00:00 para "HH:MM" ou "HH:MM:SS" */
export function toMinutes(value?: string | null): number | null {
  if (!value || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) return null;
  const [h, m] = value.split(":");
  const hh = Number(h);
  const mm = Number(m);
  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  return hh * 60 + mm;
}

/** diferença em minutos, tratando virada de meia-noite */
export function diffMinutes(start?: string | null, end?: string | null): number {
  const a = toMinutes(start);
  const b = toMinutes(end);
  if (a === null || b === null) return 0;
  const endMinutes = b < a ? b + 24 * 60 : b;
  return endMinutes - a;
}

export function formatMinutes(total: number): string {
  const safe = Math.max(0, Math.round(total));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h${String(m).padStart(2, "0")}`;
}

export function normalizeTime(value?: string | null): string {
  if (!value) return "";
  return value.slice(0, 5);
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

export type Totais = { trabalho: number; viagem: number; km: number };

export type ValidacoesApontamento = {
  trabalhoIncompleto: boolean;
  trabalhoHorariosIguais: boolean;
  viagemIdaIncompleta: boolean;
  intervaloIncompleto: boolean;
  viagemVoltaIncompleta: boolean;
  trabalhoDiaSeguinte: boolean;
  viagemIdaDiaSeguinte: boolean;
  viagemVoltaDiaSeguinte: boolean;
  intervaloInvalido: boolean;
  kmInvalido: boolean;
  jornadaLonga: boolean;
};

const pairIncomplete = (start?: string | null, end?: string | null) => Boolean(start) !== Boolean(end);

export function validarApontamento(a: Partial<Apontamento>): ValidacoesApontamento {
  const trabalhoBruto = diffMinutes(a.trabalho_inicio, a.trabalho_fim);
  const trabalhoInicio = toMinutes(a.trabalho_inicio);
  const trabalhoFimBase = toMinutes(a.trabalho_fim);
  const intervaloInicioBase = toMinutes(a.intervalo_inicio);
  const intervaloFimBase = toMinutes(a.intervalo_fim);
  let intervaloInvalido = false;
  if (
    trabalhoInicio !== null &&
    trabalhoFimBase !== null &&
    intervaloInicioBase !== null &&
    intervaloFimBase !== null
  ) {
    const trabalhoFim = trabalhoFimBase < trabalhoInicio ? trabalhoFimBase + 1440 : trabalhoFimBase;
    const intervaloInicio =
      intervaloInicioBase < trabalhoInicio ? intervaloInicioBase + 1440 : intervaloInicioBase;
    let intervaloFim = intervaloFimBase < trabalhoInicio ? intervaloFimBase + 1440 : intervaloFimBase;
    if (intervaloFim < intervaloInicio) intervaloFim += 1440;
    intervaloInvalido =
      intervaloInicio < trabalhoInicio ||
      intervaloFim > trabalhoFim ||
      intervaloFim - intervaloInicio > trabalhoBruto;
  }

  return {
    trabalhoIncompleto: pairIncomplete(a.trabalho_inicio, a.trabalho_fim),
    trabalhoHorariosIguais: trabalhoInicio !== null && trabalhoFimBase !== null && trabalhoInicio === trabalhoFimBase,
    viagemIdaIncompleta: pairIncomplete(a.viagem_ida_saida, a.viagem_ida_chegada),
    intervaloIncompleto: pairIncomplete(a.intervalo_inicio, a.intervalo_fim),
    viagemVoltaIncompleta: pairIncomplete(a.viagem_volta_saida, a.viagem_volta_chegada),
    trabalhoDiaSeguinte: trabalhoInicio !== null && trabalhoFimBase !== null && trabalhoFimBase < trabalhoInicio,
    viagemIdaDiaSeguinte:
      (toMinutes(a.viagem_ida_saida) ?? -1) > (toMinutes(a.viagem_ida_chegada) ?? Number.MAX_SAFE_INTEGER),
    viagemVoltaDiaSeguinte:
      (toMinutes(a.viagem_volta_saida) ?? -1) >
      (toMinutes(a.viagem_volta_chegada) ?? Number.MAX_SAFE_INTEGER),
    intervaloInvalido,
    kmInvalido: a.km_inicial != null && a.km_final != null && a.km_final < a.km_inicial,
    jornadaLonga: trabalhoBruto > 16 * 60,
  };
}

export function calcularTotais(a: Partial<Apontamento>): Totais {
  const intervalo = diffMinutes(a.intervalo_inicio, a.intervalo_fim);
  const bruto = diffMinutes(a.trabalho_inicio, a.trabalho_fim);
  const validacoes = validarApontamento(a);
  const desconto = validacoes.intervaloIncompleto || validacoes.intervaloInvalido ? 0 : intervalo;
  const trabalho = bruto > 0 ? Math.max(0, bruto - desconto) : 0;
  const viagem =
    diffMinutes(a.viagem_ida_saida, a.viagem_ida_chegada) +
    diffMinutes(a.viagem_volta_saida, a.viagem_volta_chegada);
  const hasDirectionalKm = a.km_ida != null || a.km_volta != null;
  const directionalKm = Math.max(0, a.km_ida ?? 0) + Math.max(0, a.km_volta ?? 0);
  const legacyDirectKm = a.km_total ?? null;
  const legacyOdometerKm =
    a.km_inicial != null && a.km_final != null && a.km_final >= a.km_inicial
      ? a.km_final - a.km_inicial
      : 0;
  const km = hasDirectionalKm
    ? directionalKm
    : legacyDirectKm !== null && legacyDirectKm >= 0
      ? legacyDirectKm
      : legacyOdometerKm;
  return { trabalho, viagem, km };
}

export function somarTotais(lista: Partial<Apontamento>[]): Totais {
  return lista.reduce<Totais>(
    (acc, item) => {
      const t = calcularTotais(item);
      return {
        trabalho: acc.trabalho + t.trabalho,
        viagem: acc.viagem + t.viagem,
        km: acc.km + t.km,
      };
    },
    { trabalho: 0, viagem: 0, km: 0 },
  );
}

export function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function todayISO(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

/* ---------- queries ---------- */

export async function fetchClientes(): Promise<Cliente[]> {
  try {
    const result = await fetchAllPages(() => supabase
      .from("clientes")
      .select("*")
      .order("nome", { ascending: true })
      .order("id", { ascending: true }));
    await writeCached(offlineCacheKeys.clientes, result);
    return result;
  } catch (error) {
    const cached = await readCached<Cliente[]>(offlineCacheKeys.clientes);
    if (cached) return cached.map((cliente) => ({ ...cliente, nome: cliente.nome.toUpperCase() })).sort((a, b) => a.nome.localeCompare(b.nome));
    throw error;
  }
}

export async function fetchApontamentos(): Promise<ApontamentoComCliente[]> {
  try {
    const result = await fetchAllPages(() => supabase
      .from("apontamentos")
      .select("*, clientes(*)")
      .order("data", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }));
    const normalizados = result.map(a => ({ ...a, alertas_confirmados: Array.isArray(a.alertas_confirmados) ? a.alertas_confirmados.filter((v): v is string => typeof v === "string") : [] }));
    const { mergeListCache } = await import("./list-cache");
    return mergeListCache(offlineCacheKeys.apontamentos, "apontamentos", normalizados);
  } catch (error) {
    const cached = await readCached<ApontamentoComCliente[]>(offlineCacheKeys.apontamentos);
    if (cached) return cached;
    throw error;
  }
}

export async function fetchApontamento(id: string): Promise<ApontamentoComCliente> {
  const { data, error } = await supabase
    .from("apontamentos")
    .select("*, clientes(*)")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) {
    const cached = await readCached<ApontamentoComCliente[]>(offlineCacheKeys.apontamentos);
    const item = cached?.find((apontamento) => apontamento.id === id);
    if (item) return item;
    if (error) throw error;
    throw new Error("Apontamento não encontrado");
  }
  return data as unknown as ApontamentoComCliente;
}

export async function fetchValores(): Promise<ValorVigencia[]> {
  const { data, error } = await supabase
    .from("valores_vigencia")
    .select("*")
    .order("vigencia", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) {
    const cached = await readCached<ValorVigencia[]>(offlineCacheKeys.valores);
    if (cached) return cached;
    throw error;
  }
  const result = (data ?? []) as ValorVigencia[];
  await writeCached(offlineCacheKeys.valores, result);
  return result;
}
