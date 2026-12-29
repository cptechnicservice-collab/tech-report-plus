import { supabase } from "@/integrations/supabase/client";
import { normalizeSearchText, type Cliente } from "@/lib/apontamentos";
import { calcularTotalGeral, type TotaisFinanceiros } from "@/lib/financeiro";
import type { RelatorioSalvo } from "@/lib/relatorios";
import { offlineCacheKeys, readCached, writeCached } from "@/lib/offline";
import { cacheCompleteRecord, lerCopiaAntiga, measureList, mergeListCache } from "@/lib/list-cache";
import { getQueueItems } from "@/lib/offline.queue";
import { fetchAllPages } from "@/lib/fetch-all-pages";

export type OrcamentoStatus = "rascunho" | "enviado" | "aprovado" | "recusado" | "aguardando_confirmacao" | "concluido";
export type DescontoTipo = "valor" | "percentual";
export type OrcamentoItemTipo = "produto" | "servico";
export type UnidadeOrcamento = "un" | "h" | "km" | "pç" | "cj";
export type FormaPagamentoOrcamento = "Pix" | "Boleto" | "Transferência" | "Dinheiro" | "Cartão";

export type OrcamentoItem = {
  id: string;
  user_id: string;
  orcamento_id: string;
  peca_id: string | null;
  tipo: OrcamentoItemTipo;
  nome: string;
  codigo: string | null;
  quantidade: number;
  unidade: UnidadeOrcamento;
  valor_unitario: number;
  foto_data_url: string | null;
  ordem: number;
  created_at: string;
  updated_at: string;
};

export type Orcamento = {
  id: string;
  user_id: string;
  numero: string;
  cliente_id: string | null;
  cliente_snapshot: Cliente;
  data: string;
  validade_dias: number;
  desconto_tipo: DescontoTipo;
  desconto_valor: number;
  formas_pagamento: FormaPagamentoOrcamento[];
  condicoes_pagamento: string | null;
  observacoes: string | null;
  status: OrcamentoStatus;
  total_produtos: number;
  total_servicos: number;
  subtotal: number;
  total: number;
  created_at: string;
  updated_at: string;
  itens: OrcamentoItem[];
};

export const formasPagamentoOrcamento: FormaPagamentoOrcamento[] = ["Pix", "Boleto", "Transferência", "Dinheiro", "Cartão"];

export function financeiroDoOrcamento(itens: OrcamentoItem[]): TotaisFinanceiros {
  const total: TotaisFinanceiros = {
    horasTrabalhadas: 0, horasViagem: 0, km: 0,
    diariasInteiras: 0, meiasDiarias: 0,
    valorTrabalho: 0, valorViagem: 0, valorKm: 0,
    valorDiariasInteiras: 0, valorMeiasDiarias: 0, valorDiarias: 0,
    pedagios: 0, outrasDespesas: 0, totalGeral: 0,
  };
  for (const item of itens) {
    if (item.tipo !== "servico") continue;
    const nome = normalizeSearchText(item.nome);
    const valor = item.quantidade * item.valor_unitario;
    if (item.unidade === "h") {
      if (nome.includes("viagem") || nome.includes("viajada")) {
        total.horasViagem += Math.round(item.quantidade * 60);
        total.valorViagem += valor;
      } else {
        total.horasTrabalhadas += Math.round(item.quantidade * 60);
        total.valorTrabalho += valor;
      }
    } else if (item.unidade === "km") {
      total.km += item.quantidade;
      total.valorKm += valor;
    } else if (nome === "diaria inteira") {
      total.diariasInteiras += item.quantidade;
      total.valorDiariasInteiras += valor;
    } else if (nome === "meia diaria") {
      total.meiasDiarias += item.quantidade;
      total.valorMeiasDiarias += valor;
    } else {
      total.outrasDespesas += valor;
    }
  }
  total.valorDiarias = total.valorDiariasInteiras + total.valorMeiasDiarias;
  total.totalGeral = total.valorTrabalho + total.valorViagem + total.valorKm +
    total.valorDiarias + total.pedagios + total.outrasDespesas;
  return total;
}

/** Only repair legacy zero-quantity snapshots; retain all report edits. */
export function corrigirFinanceiroDoOrcamento(relatorio: RelatorioSalvo, itens: OrcamentoItem[]): RelatorioSalvo {
  const atual = relatorio.financeiro_snapshot;
  if (!relatorio.source_orcamento_id || atual.horasTrabalhadas !== 0 || atual.horasViagem !== 0 || atual.km !== 0) return relatorio;
  const financeiro = financeiroDoOrcamento(itens);
  return {
    ...relatorio,
    financeiro_snapshot: financeiro,
    total_servicos: financeiro.totalGeral,
    total_geral: calcularTotalGeral({ servicos: financeiro.totalGeral, pecas: relatorio.total_pecas, despesas: relatorio.total_despesas, desconto: relatorio.desconto, valoresEmCentavos: financeiro.valoresEmCentavos === true }).total,
  };
}

export function calcularTotaisOrcamento(itens: Array<Pick<OrcamentoItem, "tipo" | "quantidade" | "valor_unitario">>, descontoTipo: DescontoTipo, descontoValor: number) {
  const produtos = itens.filter((item) => item.tipo === "produto").reduce((sum, item) => sum + item.quantidade * item.valor_unitario, 0);
  const servicos = itens.filter((item) => item.tipo === "servico").reduce((sum, item) => sum + item.quantidade * item.valor_unitario, 0);
  const subtotal = produtos + servicos;
  const desconto = descontoTipo === "percentual" ? subtotal * Math.min(100, descontoValor) / 100 : descontoValor;
  return { produtos, servicos, subtotal, desconto: Math.min(subtotal, desconto), total: Math.max(0, subtotal - desconto) };
}

export function proximoNumeroOrcamento(orcamentos: Orcamento[], date = new Date()) {
  const year = String(date.getFullYear()).slice(-2);
  const greatest = orcamentos.reduce((max, item) => {
    const match = item.numero.match(new RegExp(`^(\\d{1,4})-${year}$`));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${String(greatest + 1).padStart(4, "0")}-${year}`;
}

export async function fetchOrcamentos(): Promise<Orcamento[]> {
  const start = performance.now();
  try {
    const data = await fetchAllPages(() => supabase.from("orcamentos").select("*").order("data", { ascending: false }).order("id", { ascending: false }));
    measureList("orcamentos", data, start);
    const result = await mergeListCache(offlineCacheKeys.orcamentos, "orcamentos", data as unknown as Orcamento[]);
    return result.map((row) => ({ ...row, itens: [] }));
  } catch (error) {
    const cached = await readCached<Orcamento[]>(offlineCacheKeys.orcamentos);
    if (cached) return cached;
    throw error;
  }
}

export async function fetchOrcamento(id: string): Promise<Orcamento> {
  const cached = (await readCached<Orcamento[]>(offlineCacheKeys.orcamentos))?.find((item) => item.id === id);
  if (cached?.itens && (await getQueueItems()).some((op) => (op.entity === "orcamentos" && op.recordId === id) || op.payload?.["orcamento_id"] === id)) return cached;
  try {
    const { data, error } = await supabase.from("orcamentos").select("*, orcamento_itens(*)").eq("id", id).maybeSingle();
    if (error || !data) throw error ?? new Error("Orçamento não encontrado");
    const record = { ...data, itens: [...(data.orcamento_itens ?? [])].sort((a, b) => a.ordem - b.ordem) } as unknown as Orcamento;
    await cacheCompleteRecord(offlineCacheKeys.orcamentos, record);
    return record;
  } catch (error) {
    if (cached?.itens) return cached;
    const copia = await lerCopiaAntiga<Orcamento>(offlineCacheKeys.orcamentos, id, error);
    if (copia?.itens) return copia;
    throw error;
  }
}
