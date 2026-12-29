export { alertaApontamentosRelatorio } from "./relatorio-alertas";
import { supabase } from "@/integrations/supabase/client";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";
import { arredondarCentavos, centavos, calcularTotalGeral, calcularValoresPeriodo, formatCurrency, temValorUsd, type OpcoesTabela, type TotaisFinanceiros, type ValorVigencia } from "@/lib/financeiro";
import type { ApontamentoPeca } from "@/lib/apontamento-pecas";
import { offlineCacheKeys, readCached, writeCached } from "@/lib/offline";
import type { ReportPartItem } from "@/lib/pdf-report";
import { localTodayISO, recebimentosDoRelatorio, type Parcela } from "@/lib/parcelas";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { cacheCompleteRecord, lerCopiaAntiga, measureList, mergeListCache } from "@/lib/list-cache";
import { getQueueItems, isRecordPending } from "@/lib/offline.queue";

export type AnexoDespesa = string | {
  tipo: "imagem" | "pdf";
  nome: string;
  conteudo: string;
};

export type DespesaRelatorio = {
  id: string;
  tipo?: "pedagio" | "hotel" | "alimentacao" | "combustivel" | "estacionamento" | "bagagem" | "diversos";
  descricao: string;
  data?: string;
  valor: number;
  anexos?: AnexoDespesa[];
};

export type RelatorioSalvo = {
  id: string;
  alertas_confirmados?: string[];
  numero_relatorio: string;
  user_id: string;
  cliente_id: string | null;
  cliente_nome: string;
  inicio: string;
  fim: string;
  total_servicos: number;
  total_pecas: number;
  total_geral: number;
  cliente_snapshot: Cliente;
  apontamentos_snapshot: ApontamentoComCliente[];
  valores_snapshot: ValorVigencia[];
  pecas_snapshot: ReportPartItem[];
  financeiro_snapshot: TotaisFinanceiros;
  cotacao_usd?: number | null;
  cotacao_data?: string | null;
  observacao_relatorio: string;
  despesas_snapshot: DespesaRelatorio[];
  total_despesas: number;
  desconto: number;
  status_relatorio: StatusRelatorio;
  pagamento_status: PagamentoStatus;
  valor_recebido: number;
  data_recebimento: string | null;
  forma_pagamento: FormaPagamento | null;
  source_orcamento_id: string | null;
  parcelas: Parcela[];
  data_pagamento_prevista: string | null;
  created_at: string;
  updated_at: string;
};

export function numeroRelatorio(id: string, date = new Date()) {
  const compactId = id.replaceAll("-", "").slice(0, 12).toUpperCase();
  return `RT-${date.getFullYear()}-${compactId}`;
}

export type PagamentoStatus = "pendente" | "parcial" | "pago";
export type FormaPagamento = "pix" | "transferencia" | "dinheiro" | "boleto" | "outro";
export type StatusRelatorio = "orcamento_nao_confirmado" | "pendente" | "aguardando_pagamento" | "concluido";

export const statusRelatorioOptions: Array<{ value: StatusRelatorio; label: string }> = [
  { value: "pendente", label: "Pendente" },
  { value: "aguardando_pagamento", label: "Aguardando pagamento" },
  { value: "concluido", label: "Concluído" },
  { value: "orcamento_nao_confirmado", label: "Orçamento não confirmado" },
];

/** Orçamentos não confirmados ficam fora de totais, avisos e cobranças até virarem Pendente. */
export function relatoriosConfirmados<T extends { status_relatorio?: string | null }>(items: T[]): T[] {
  return items.filter((item) => item.status_relatorio !== "orcamento_nao_confirmado");
}

export const formasPagamento: Array<{ value: FormaPagamento; label: string }> = [
  { value: "pix", label: "Pix" },
  { value: "transferencia", label: "Transferência" },
  { value: "dinheiro", label: "Dinheiro" },
  { value: "boleto", label: "Boleto" },
  { value: "outro", label: "Outro" },
];

export function statusPagamento(total: number, recebido: number): PagamentoStatus {
  if (centavos(recebido) <= 0) return "pendente";
  return centavos(recebido) >= centavos(total) ? "pago" : "parcial";
}

/** Fill missing fiscal/contact data without changing the saved customer's identity. */
export function completarClienteSnapshot(snapshot: Cliente, atual?: Cliente | null): Cliente {
  if (!atual || atual.id !== snapshot.id || (snapshot.user_id && atual.user_id !== snapshot.user_id)) return structuredClone(snapshot);
  const result = structuredClone(snapshot);
  for (const campo of ["cnpj", "razao_social", "cidade", "cep", "logradouro", "numero", "complemento", "bairro", "uf", "contato", "telefone", "email", "observacoes"] as const) {
    if (!result[campo]?.trim() && atual[campo]?.trim()) result[campo] = atual[campo];
  }
  return result;
}

export async function buscarClienteDoRelatorio(snapshot: Cliente): Promise<Cliente> {
  try {
    const { data, error } = await supabase.from("clientes").select("*").eq("id", snapshot.id).single();
    if (error) throw error;
    return completarClienteSnapshot(snapshot, data as Cliente);
  } catch {
    const cached = await readCached<Cliente[]>(offlineCacheKeys.clientes);
    return completarClienteSnapshot(snapshot, cached?.find((cliente) => cliente.id === snapshot.id));
  }
}

/** Rebuild only the editable snapshots; identity, expenses and receipts stay intact. */
export function reconstruirRelatorio(
  relatorio: RelatorioSalvo,
  apontamentos: ApontamentoComCliente[],
  valores: ValorVigencia[],
  opcoes: {
    somenteSelecionados?: boolean;
    inicio?: string;
    fim?: string;
    usarValoresAtuais?: boolean;
    tabela?: OpcoesTabela["tabela"];
    pecas?: ReportPartItem[];
    incluirPecas?: boolean;
    apontamentoPecas?: ApontamentoPeca[];
    cotacaoUsd?: number | null;
    cotacaoData?: string | null;
  } = {},
): RelatorioSalvo {
  const inicio = opcoes.inicio ?? relatorio.inicio;
  const fim = opcoes.fim ?? relatorio.fim;
  const clienteId = relatorio.cliente_id ?? relatorio.cliente_snapshot.id;
  const idsSalvos = new Set(relatorio.apontamentos_snapshot.map(a => a.id));
  const itens = apontamentos.filter((item) => item.cliente_id === clienteId && (opcoes.somenteSelecionados ? idsSalvos.has(item.id) : item.data >= inicio && item.data <= fim));
  const tabela = opcoes.usarValoresAtuais
    ? opcoes.tabela ?? "auto"
    : relatorio.valores_snapshot.find((valor) => valor.tabela_usada)?.tabela_usada ?? "auto";
  const tarifas = opcoes.usarValoresAtuais
    ? valores.filter((valor) => valor.cliente_id == null || (tabela !== "padrao" && valor.cliente_id === clienteId))
      .map((valor) => ({ ...valor, tabela_usada: tabela }))
    : relatorio.valores_snapshot;
  const possuiValorUsd = temValorUsd(itens);
  const cotacaoUsd = possuiValorUsd ? (opcoes.cotacaoUsd === undefined ? relatorio.cotacao_usd ?? null : opcoes.cotacaoUsd) : null;
  const cotacaoData = possuiValorUsd ? (opcoes.cotacaoData === undefined ? relatorio.cotacao_data ?? null : opcoes.cotacaoData) : null;
  const financeiro = calcularValoresPeriodo(itens, tarifas, { tabela, cotacaoUsd, cotacaoData });
  const pecas = structuredClone(opcoes.pecas ?? relatorio.pecas_snapshot);
  if (opcoes.incluirPecas) {
    const ids = new Set(itens.map((item) => item.id));
    const presentes = new Set(pecas.map((item) => item.id));
    for (const peca of opcoes.apontamentoPecas ?? []) {
      if (!ids.has(peca.apontamento_id) || presentes.has(peca.id)) continue;
      // Older reports grouped appointment parts under this composite identifier.
      const legado = `${peca.peca_id ?? peca.descricao}|${peca.codigo ?? ""}|${peca.unidade}|${peca.valor_unitario}`;
      if (pecas.some((item) => item.id === legado || item.id.startsWith(`${legado}|`))) continue;
      pecas.push({ id: peca.id, descricao: peca.descricao, codigo: peca.codigo, unidade: peca.unidade,
        preco: peca.valor_unitario, quantidade: peca.quantidade, foto_data_url: peca.foto_data_url });
      presentes.add(peca.id);
    }
  }
  const totalPecas = arredondarCentavos(pecas.reduce((sum, item) => sum + item.preco * item.quantidade, 0));
  const totalDespesas = arredondarCentavos(relatorio.total_despesas);
  const total = calcularTotalGeral({ servicos: financeiro.totalGeral, pecas: totalPecas, despesas: totalDespesas, desconto: relatorio.desconto, valoresEmCentavos: true }).total;
  return structuredClone({ ...relatorio, inicio, fim, apontamentos_snapshot: itens,
    financeiro_snapshot: financeiro, valores_snapshot: tarifas, pecas_snapshot: pecas,
    cotacao_usd: cotacaoUsd, cotacao_data: cotacaoData,
    total_servicos: financeiro.totalGeral, total_pecas: totalPecas, total_despesas: totalDespesas, total_geral: total,
    pagamento_status: statusPagamento(total, relatorio.valor_recebido) });
}

export function saldoRelatorio(relatorio: Pick<RelatorioSalvo, "total_geral" | "valor_recebido">) {
  return Math.max(0, centavos(relatorio.total_geral) - centavos(relatorio.valor_recebido ?? 0)) / 100;
}

export type RelatorioComApontamentos = Pick<RelatorioSalvo, "id" | "numero_relatorio" | "status_relatorio"> & {
  apontamentos_snapshot: Array<ApontamentoComCliente | Pick<ApontamentoComCliente, "id">>;
} & Partial<Pick<RelatorioSalvo, "valores_snapshot" | "total_servicos" | "cotacao_usd" | "cotacao_data" | "alertas_confirmados">>;

/** Confirmed reports own the displayed link; unconfirmed quotes never block a new report. */
export function apontamentosEmRelatorios(relatorios: RelatorioComApontamentos[]) {
  const vinculos = new Map<string, { relatorioId: string; numero_relatorio: string }>();
  for (const relatorio of relatorios) {
    if (relatorio.status_relatorio === "orcamento_nao_confirmado") continue;
    for (const apontamento of relatorio.apontamentos_snapshot ?? []) {
      if (apontamento.id && !vinculos.has(apontamento.id)) {
        vinculos.set(apontamento.id, { relatorioId: relatorio.id, numero_relatorio: relatorio.numero_relatorio });
      }
    }
  }
  return vinculos;
}

export function podeSelecionarApontamento(
  selecionados: Array<Pick<ApontamentoComCliente, "cliente_id">>,
  candidato: Pick<ApontamentoComCliente, "cliente_id">,
) {
  return selecionados.length === 0 || selecionados[0]?.cliente_id === candidato.cliente_id;
}

export function periodoDosApontamentos(apontamentos: Array<Pick<ApontamentoComCliente, "data">>) {
  if (apontamentos.length === 0) return null;
  const datas = apontamentos.map((item) => item.data).sort();
  return { inicio: datas[0]!, fim: datas.at(-1)! };
}

export function apontamentosSelecionados<T extends Pick<ApontamentoComCliente, "id">>(apontamentos: T[], ids: ReadonlySet<string>) {
  return apontamentos.filter((item) => ids.has(item.id));
}

/** Loads only report identity and appointment snapshots, with the complete offline cache as fallback. */
export async function fetchRelatoriosComApontamentos(): Promise<RelatorioComApontamentos[]> {
  try {
    const rows = await fetchAllPages(() => supabase
      .from("relatorios_salvos")
      .select("id,numero_relatorio,status_relatorio,apontamentos_snapshot,valores_snapshot,total_servicos,cotacao_usd,cotacao_data,alertas_confirmados")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })) as unknown as RelatorioComApontamentos[];
    const cached = await readCached<RelatorioSalvo[]>(offlineCacheKeys.relatorios) ?? [];
    const pendentes = (await getQueueItems()).filter(op => op.entity === "relatorios_salvos");
    const ids = new Set(pendentes.map(op => op.recordId));
    return [...rows.filter(row => !ids.has(row.id)), ...cached.filter(row => pendentes.some(op => op.recordId === row.id && op.action === "upsert") && Array.isArray(row.apontamentos_snapshot))];
  } catch (error) {
    const cached = await readCached<RelatorioSalvo[]>(offlineCacheKeys.relatorios);
    if (cached) return cached.filter((item) => Array.isArray(item.apontamentos_snapshot));
    throw error;
  }
}

export type EtapaRelatorio = "orcamento" | "enviar" | "aguardando" | "atrasado" | "pago";

const dataCurta = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const diasEntreDatas = (inicio: string, fim: string) => Math.round((Date.parse(`${fim.slice(0, 10)}T00:00:00Z`) - Date.parse(`${inicio.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

export function etapaRelatorio(relatorio: RelatorioResumo, hoje = localTodayISO()): {
  etapa: EtapaRelatorio;
  rotulo: string;
  detalhe: string;
  pagas: number;
  totalParcelas: number;
  faltaReceber: number;
  proximoVencimento: string | null;
  diasAtraso: number;
} {
  const pagas = relatorio.parcelas.filter((parcela) => parcela.pago_em).length;
  const totalParcelas = relatorio.parcelas.length;
  const faltaReceber = saldoRelatorio(relatorio);
  const recebimentos = recebimentosDoRelatorio(relatorio, hoje);
  const pendentes = recebimentos.filter((item) => item.info.tipo !== "pago").sort((a, b) => a.vencimento.localeCompare(b.vencimento));
  const proximo = pendentes[0] ?? null;
  const atrasado = pendentes.find((item) => item.info.tipo === "atrasado");
  const base = { pagas, totalParcelas, faltaReceber, proximoVencimento: proximo?.vencimento ?? null, diasAtraso: atrasado?.info.dias ?? 0 };

  if (relatorio.status_relatorio === "orcamento_nao_confirmado") {
    return { ...base, etapa: "orcamento", rotulo: "Orçamento não confirmado", detalhe: `${dataCurta(relatorio.inicio)} a ${dataCurta(relatorio.fim)} · aguardando confirmação` };
  }
  if (relatorio.status_relatorio === "concluido" || relatorio.pagamento_status === "pago") {
    const forma = formasPagamento.find((item) => item.value === relatorio.forma_pagamento)?.label;
    const detalhe = relatorio.data_recebimento
      ? `Recebido em ${dataCurta(relatorio.data_recebimento)}${forma ? ` · ${forma}` : ""}`
      : "Relatório concluído";
    return { ...base, etapa: "pago", rotulo: "Pago", detalhe };
  }
  if (atrasado) {
    return { ...base, etapa: "atrasado", rotulo: "Atrasado", detalhe: `Venceu ${dataCurta(atrasado.vencimento)} · há ${atrasado.info.dias} ${atrasado.info.dias === 1 ? "dia" : "dias"} · falta ${formatCurrency(faltaReceber)}` };
  }
  const aguardando = relatorio.status_relatorio === "aguardando_pagamento"
    || (relatorio.status_relatorio === "pendente" && (Boolean(relatorio.data_pagamento_prevista) || totalParcelas > 0));
  if (aguardando) {
    if (totalParcelas > 0) {
      return { ...base, etapa: "aguardando", rotulo: `${pagas} de ${totalParcelas} parcelas pagas`, detalhe: proximo ? `Próxima ${dataCurta(proximo.vencimento)} · falta ${formatCurrency(faltaReceber)}` : `Falta ${formatCurrency(faltaReceber)}` };
    }
    const dias = proximo ? Math.max(0, diasEntreDatas(hoje, proximo.vencimento)) : null;
    const parcial = relatorio.valor_recebido > 0 ? ` · Recebido ${formatCurrency(relatorio.valor_recebido)} · falta ${formatCurrency(faltaReceber)}` : "";
    const detalhe = proximo
      ? `Vence ${dataCurta(proximo.vencimento)} · em ${dias} ${dias === 1 ? "dia" : "dias"}${parcial}`
      : relatorio.valor_recebido > 0 ? `Recebido ${formatCurrency(relatorio.valor_recebido)} · falta ${formatCurrency(faltaReceber)}` : "Pagamento ainda não recebido";
    return { ...base, etapa: "aguardando", rotulo: "Aguardando pagamento", detalhe };
  }
  const prontoDias = Math.max(0, diasEntreDatas(relatorio.created_at, hoje));
  return { ...base, etapa: "enviar", rotulo: "A enviar", detalhe: `${dataCurta(relatorio.inicio)} a ${dataCurta(relatorio.fim)} · pronto há ${prontoDias} ${prontoDias === 1 ? "dia" : "dias"}` };
}

export function normalizeRelatorio(item: RelatorioSalvo): RelatorioSalvo {
  const recebido = Number(item.valor_recebido ?? 0);
  const despesas = Array.isArray(item.despesas_snapshot)
    ? item.despesas_snapshot.map((despesa) => ({
        ...despesa,
        tipo: despesa.tipo ?? ("diversos" as const),
        data: despesa.data ?? item.fim,
        anexos: Array.isArray(despesa.anexos)
          ? despesa.anexos.filter((anexo): anexo is AnexoDespesa =>
              typeof anexo === "string" || Boolean(anexo && typeof anexo === "object" && "tipo" in anexo && "conteudo" in anexo),
            )
          : [],
      }))
    : [];
  return {
    ...item,
    alertas_confirmados: item.alertas_confirmados ?? [],
    numero_relatorio: item.numero_relatorio || numeroRelatorio(item.id, new Date(item.created_at)),
    pagamento_status: statusPagamento(item.total_geral, recebido),
    valor_recebido: recebido,
    data_recebimento: item.data_recebimento ?? null,
    forma_pagamento: item.forma_pagamento ?? null,
    source_orcamento_id: item.source_orcamento_id ?? null,
    parcelas: Array.isArray(item.parcelas) ? item.parcelas : [],
    data_pagamento_prevista: item.data_pagamento_prevista ?? null,
    observacao_relatorio: item.observacao_relatorio ?? "",
    despesas_snapshot: despesas,
    total_despesas: Number(item.total_despesas ?? 0),
    desconto: Number(item.desconto ?? 0),
    cotacao_usd: item.cotacao_usd ?? null,
    cotacao_data: item.cotacao_data ?? null,
    status_relatorio: item.status_relatorio ?? "pendente",
  };
}

export type RelatorioResumo = Omit<RelatorioSalvo, "cliente_snapshot" | "apontamentos_snapshot" | "valores_snapshot" | "pecas_snapshot" | "financeiro_snapshot" | "despesas_snapshot">;
export const RELATORIO_LIST_COLUMNS = "id,numero_relatorio,user_id,cliente_id,cliente_nome,inicio,fim,total_servicos,total_pecas,total_geral,total_despesas,desconto,cotacao_usd,cotacao_data,status_relatorio,pagamento_status,valor_recebido,data_recebimento,forma_pagamento,source_orcamento_id,parcelas,data_pagamento_prevista,created_at,updated_at,observacao_relatorio,alertas_confirmados";

function resumo(item: RelatorioResumo): RelatorioResumo {
  return { ...item, numero_relatorio: item.numero_relatorio || numeroRelatorio(item.id, new Date(item.created_at)), valor_recebido: Number(item.valor_recebido ?? 0), pagamento_status: statusPagamento(item.total_geral, Number(item.valor_recebido ?? 0)), parcelas: item.parcelas ?? [], status_relatorio: item.status_relatorio ?? "pendente" };
}

export async function fetchRelatoriosSalvos(): Promise<RelatorioResumo[]> {
  const start = performance.now();
  try {
    const data = await fetchAllPages(() => supabase
      .from("relatorios_salvos")
      .select(RELATORIO_LIST_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }));
    measureList("relatorios_salvos", data, start);
    const result = await mergeListCache(offlineCacheKeys.relatorios, "relatorios_salvos", data as unknown as RelatorioResumo[]);
    // Return only projected fields, even when the offline cache holds complete documents.
    return result.map((item) => resumo(Object.fromEntries(RELATORIO_LIST_COLUMNS.split(",").map((key) => [key, item[key as keyof RelatorioResumo]])) as RelatorioResumo));
  } catch (error) {
    const cached = await readCached<RelatorioSalvo[]>(offlineCacheKeys.relatorios);
    if (cached) return cached.map((item) => resumo(Object.fromEntries(RELATORIO_LIST_COLUMNS.split(",").map((key) => [key, item[key as keyof RelatorioResumo]])) as RelatorioResumo));
    throw error;
  }
}

export async function fetchRelatorioSalvo(id: string): Promise<RelatorioSalvo> {
  const cached = (await readCached<RelatorioSalvo[]>(offlineCacheKeys.relatorios))?.find((item) => item.id === id);
  const complete = cached && Array.isArray(cached.apontamentos_snapshot) && cached.cliente_snapshot && cached.financeiro_snapshot;
  const completar = async (item: RelatorioSalvo) => {
    const record = normalizeRelatorio({ ...item, cliente_snapshot: await buscarClienteDoRelatorio(item.cliente_snapshot) });
    await cacheCompleteRecord(offlineCacheKeys.relatorios, record);
    return record;
  };
  if (complete && await isRecordPending("relatorios_salvos", id)) return completar(cached);
  try {
    const { data, error } = await supabase.from("relatorios_salvos").select("*").eq("id", id).single();
    if (error) throw error;
    return await completar(data as unknown as RelatorioSalvo);
  } catch (error) {
    if (complete) return completar(cached);
    const copia = await lerCopiaAntiga<RelatorioSalvo>(offlineCacheKeys.relatorios, id, error);
    if (copia) return normalizeRelatorio(copia);
    throw error;
  }
}
