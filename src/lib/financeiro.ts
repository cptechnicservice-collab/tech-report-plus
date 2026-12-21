import { calcularTotais, type Apontamento } from "@/lib/apontamentos";
import type { ApontamentoPeca } from "@/lib/apontamento-pecas";

export type ValorVigencia = {
  id: string;
  vigencia: string;
  valor_hora_trabalhada: number;
  valor_hora_viagem: number;
  valor_km: number;
  valor_diaria_inteira: number;
  valor_meia_diaria: number;
  valor_diaria_usd?: number | null;
  created_at: string;
  updated_at: string;
  user_id: string | null;
  cliente_id?: string | null;
  tabela_usada?: "auto" | "padrao" | "cliente";
};

export type DiariaUsdDetalhe = {
  data: string;
  tipo: string;
  valor_usd: number;
  cotacao_usd: number;
  valor_brl: number;
};

export type DespesaUsdDetalhe = {
  data: string;
  descricao: string;
  valor_usd: number;
  cotacao_usd: number;
  valor_brl: number;
};

export type TotaisFinanceiros = {
  horasTrabalhadas: number;
  horasViagem: number;
  km: number;
  diariasInteiras: number;
  meiasDiarias: number;
  jantasAvulsas?: number;
  valorJantasAvulsas?: number;
  diariasIndependentes?: number;
  valorDiariasIndependentes?: number;
  valorTrabalho: number;
  valorViagem: number;
  valorKm: number;
  valorDiariasInteiras: number;
  valorMeiasDiarias: number;
  valorDiarias: number;
  pedagios: number;
  outrasDespesas: number;
  totalGeral: number;
  diariasUsd?: DiariaUsdDetalhe[];
  despesasUsd?: DespesaUsdDetalhe[];
};

export const formatCurrency = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

// Composição de apresentação em Resumos; não recalcula relatórios salvos.
export function resumoPeriodoComPecas(servicosDespesas: number, pecas: number) {
  return { servicosDespesas, pecas, total: servicosDespesas + pecas };
}

export const formatUsd = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);

export const formatCotacaoUsd = (value: number) =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(value);

export function rotuloDiariaTipo(tipo: string): string {
  return tipo === "diaria" ? "Diária" : tipo === "inteira" ? "Almoço + Janta" : tipo === "meia" ? "Almoço" : tipo === "janta" ? "Janta" : tipo;
}

export const formatDecimalHours = (minutes: number) =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(minutes / 60);

export function valorVigente(data: string, valores: ValorVigencia[], clienteId?: string | null): ValorVigencia | null {
  const vigentes = valores.filter((valor) => valor.vigencia <= data)
    .sort((a, b) => `${b.vigencia}${b.created_at}`.localeCompare(`${a.vigencia}${a.created_at}`));
  return (clienteId ? vigentes.find((valor) => valor.cliente_id === clienteId) : null)
    ?? vigentes.find((valor) => valor.cliente_id == null) ?? null;
}

export type OpcoesTabela = {
  tabela?: "auto" | "padrao" | "cliente";
  cotacaoUsd?: number | null;
  cotacaoData?: string | null;
};

export function temDiariaUsd(apontamentos: Array<Partial<Apontamento>>): boolean {
  return apontamentos.some((item) => item.diaria_moeda === "USD" && Boolean(item.diaria_tipo) && item.diaria_tipo !== "nenhuma");
}

export function temDespesaUsd(apontamentos: Array<Partial<Apontamento>>): boolean {
  return apontamentos.some((item) => item.despesas_moeda === "USD"
    && [item.pedagio, item.outras_despesas].some((valor) => typeof valor === "number" && Number.isFinite(valor) && valor > 0));
}

export function temValorUsd(apontamentos: Array<Partial<Apontamento>>): boolean {
  return temDiariaUsd(apontamentos) || temDespesaUsd(apontamentos);
}

export function textoDespesasUsd(apontamento: Partial<Apontamento>): string | null {
  if (apontamento.despesas_moeda !== "USD") return null;
  const total = [apontamento.pedagio, apontamento.outras_despesas]
    .reduce<number>((soma, valor) => soma + (typeof valor === "number" && Number.isFinite(valor) && valor > 0 ? valor : 0), 0);
  return total > 0 ? `Despesas · ${formatUsd(total)} (convertida no relatório)` : null;
}

export function valorDiariaUsdInicial(input: {
  data: string;
  valores: ValorVigencia[];
  clienteId?: string | null;
  usarValoresCliente?: boolean;
  ultimoValor?: number | null;
}): number {
  const valido = (valor?: number | null) => typeof valor === "number" && Number.isFinite(valor) && valor > 0 ? valor : null;
  const tarifaCliente = input.usarValoresCliente && input.clienteId
    ? valorVigente(input.data, input.valores.filter((valor) => valor.cliente_id === input.clienteId), input.clienteId)
    : null;
  const tarifaPadrao = valorVigente(input.data, input.valores.filter((valor) => valor.cliente_id == null));
  return valido(tarifaCliente?.valor_diaria_usd)
    ?? valido(tarifaPadrao?.valor_diaria_usd)
    ?? valido(input.ultimoValor)
    ?? 45;
}

export function cotacaoDiariasUsdValida(
  apontamentos: Array<Partial<Apontamento>>,
  cotacaoUsd?: number | null,
  cotacaoData?: string | null,
): boolean {
  if (!temValorUsd(apontamentos)) return true;
  return Number.isFinite(cotacaoUsd) && (cotacaoUsd ?? 0) > 0 && Boolean(cotacaoData && /^\d{4}-\d{2}-\d{2}$/.test(cotacaoData));
}

function clienteDaTabela(apontamento: Partial<Apontamento>, opts?: OpcoesTabela) {
  return opts?.tabela === "cliente" || (opts?.tabela !== "padrao" && apontamento.usar_valores_cliente)
    ? apontamento.cliente_id : null;
}

export function textoDiariaComValor(
  apontamento: Partial<Apontamento>,
  valores: ValorVigencia[],
  opts?: OpcoesTabela,
): string {
  const tipo = apontamento.diaria_tipo ?? "nenhuma";
  const rotulo = rotuloDiariaTipo(tipo);
  if (!["meia", "janta", "inteira", "diaria"].includes(tipo)) return rotulo;
  if (apontamento.diaria_moeda === "USD") {
    const valor = apontamento.diaria_valor_usd;
    return typeof valor === "number" && Number.isFinite(valor) && valor > 0
      ? `${rotulo} · ${formatUsd(valor)} (convertida no relatório)` : rotulo;
  }
  const tarifa = valorVigente(apontamento.data ?? "", valores, clienteDaTabela(apontamento, opts));
  if (!tarifa) return rotulo;
  const campos = tipo === "meia" ? [tarifa.valor_meia_diaria]
    : tipo === "janta" ? [tarifa.valor_diaria_inteira, tarifa.valor_meia_diaria]
      : [tarifa.valor_diaria_inteira];
  if (!campos.every((valor) => typeof valor === "number" && Number.isFinite(valor))) return rotulo;
  const valor = calcularValoresPeriodo([apontamento], valores, opts).valorDiarias;
  return Number.isFinite(valor) ? `${rotulo} · ${formatCurrency(valor)}` : rotulo;
}

export type LinhaRefeicao = {
  descricao: string;
  quantidade: number;
  unitario: number;
  total: number;
};

// A diária inteira cobre almoço + janta; a meia diária cobre só o almoço.
// As linhas derivam os valores unitários dos totais já calculados, preservando o total das diárias.
export function linhasRefeicoes(
  financeiro: Pick<TotaisFinanceiros, "diariasInteiras" | "meiasDiarias" | "valorDiariasInteiras" | "valorMeiasDiarias" | "jantasAvulsas" | "valorJantasAvulsas" | "diariasIndependentes" | "valorDiariasIndependentes">,
  tarifa?: Pick<ValorVigencia, "valor_diaria_inteira" | "valor_meia_diaria"> | null,
): LinhaRefeicao[] {
  const inteiras = financeiro.diariasInteiras;
  const meias = financeiro.meiasDiarias;
  const jantasAvulsas = financeiro.jantasAvulsas ?? 0;
  const valorJantasAvulsas = financeiro.valorJantasAvulsas ?? 0;
  const independentes = financeiro.diariasIndependentes ?? 0;
  const valorIndependentes = financeiro.valorDiariasIndependentes ?? 0;
  const linhasIndependentes: LinhaRefeicao[] = independentes > 0 ? [{
    descricao: "Diária", quantidade: independentes,
    unitario: valorIndependentes / independentes, total: valorIndependentes,
  }] : [];
  if (inteiras <= 0 && meias <= 0) {
    if (jantasAvulsas > 0) linhasIndependentes.push({
      descricao: "Janta (alimentação)", quantidade: jantasAvulsas,
      unitario: valorJantasAvulsas / jantasAvulsas, total: valorJantasAvulsas,
    });
    return linhasIndependentes;
  }
  const unitInteira = inteiras > 0 ? financeiro.valorDiariasInteiras / inteiras : null;
  const almoco = (meias > 0 ? financeiro.valorMeiasDiarias / meias : null)
    ?? (tarifa ? tarifa.valor_meia_diaria : null)
    ?? (unitInteira !== null ? unitInteira / 2 : null);
  if (almoco === null || !Number.isFinite(almoco) || almoco < 0) return [];
  const linhas: LinhaRefeicao[] = [...linhasIndependentes, {
    descricao: "Almoço (alimentação)",
    quantidade: inteiras + meias,
    unitario: almoco,
    total: almoco * (inteiras + meias),
  }];
  if (inteiras > 0 || jantasAvulsas > 0) {
    const janta = (unitInteira !== null ? unitInteira - almoco : null)
      ?? (jantasAvulsas > 0 ? valorJantasAvulsas / jantasAvulsas : null)
      ?? (tarifa ? tarifa.valor_diaria_inteira - tarifa.valor_meia_diaria : null);
    if (janta === null || !Number.isFinite(janta) || janta < 0) return [];
    const quantidade = inteiras + jantasAvulsas;
    const total = janta * inteiras + valorJantasAvulsas;
    linhas.push({ descricao: "Janta (alimentação)", quantidade, unitario: total / quantidade, total });
  }
  return linhas;
}

export function calcularValoresPeriodo(
  apontamentos: Partial<Apontamento>[],
  valores: ValorVigencia[],
  opts?: OpcoesTabela,
): TotaisFinanceiros {
  const total = apontamentos.reduce<TotaisFinanceiros>((acc, apontamento) => {
    const quantidades = calcularTotais(apontamento);
    const tarifa = valorVigente(apontamento.data ?? "", valores, clienteDaTabela(apontamento, opts));
    const diariaTipo = apontamento.diaria_tipo ?? "nenhuma";
    const diariaEmUsd = diariaTipo !== "nenhuma" && apontamento.diaria_moeda === "USD";
    const cotacaoUsd = Number.isFinite(opts?.cotacaoUsd) && (opts?.cotacaoUsd ?? 0) > 0 ? opts!.cotacaoUsd! : 0;
    const valorDiariaUsd = Number.isFinite(apontamento.diaria_valor_usd) && (apontamento.diaria_valor_usd ?? 0) > 0 ? apontamento.diaria_valor_usd! : 0;
    const valorDiaria = diariaEmUsd
      ? valorDiariaUsd * cotacaoUsd
      : diariaTipo === "inteira" || diariaTipo === "diaria"
        ? (tarifa?.valor_diaria_inteira ?? 0)
        : diariaTipo === "meia"
          ? (tarifa?.valor_meia_diaria ?? 0)
          : diariaTipo === "janta"
            ? Math.max(0, (tarifa?.valor_diaria_inteira ?? 0) - (tarifa?.valor_meia_diaria ?? 0))
            : 0;
    if (diariaEmUsd) {
      acc.diariasUsd = acc.diariasUsd ?? [];
      acc.diariasUsd.push({
        data: apontamento.data ?? "",
        tipo: diariaTipo,
        valor_usd: valorDiariaUsd,
        cotacao_usd: cotacaoUsd,
        valor_brl: valorDiaria,
      });
    }

    acc.horasTrabalhadas += quantidades.trabalho;
    acc.horasViagem += quantidades.viagem;
    acc.km += quantidades.km;
    acc.diariasInteiras += diariaTipo === "inteira" ? 1 : 0;
    acc.meiasDiarias += diariaTipo === "meia" ? 1 : 0;
    acc.jantasAvulsas = (acc.jantasAvulsas ?? 0) + (diariaTipo === "janta" ? 1 : 0);
    acc.valorJantasAvulsas = (acc.valorJantasAvulsas ?? 0) + (diariaTipo === "janta" ? valorDiaria : 0);
    acc.diariasIndependentes = (acc.diariasIndependentes ?? 0) + (diariaTipo === "diaria" ? 1 : 0);
    acc.valorDiariasIndependentes = (acc.valorDiariasIndependentes ?? 0) + (diariaTipo === "diaria" ? valorDiaria : 0);
    acc.valorTrabalho += (quantidades.trabalho / 60) * (tarifa?.valor_hora_trabalhada ?? 0);
    acc.valorViagem += (quantidades.viagem / 60) * (tarifa?.valor_hora_viagem ?? 0);
    acc.valorKm += quantidades.km * (tarifa?.valor_km ?? 0);
    acc.valorDiariasInteiras += diariaTipo === "inteira" ? valorDiaria : 0;
    acc.valorMeiasDiarias += diariaTipo === "meia" ? valorDiaria : 0;
    acc.valorDiarias += valorDiaria;
    const pedagio = Number.isFinite(apontamento.pedagio) ? (apontamento.pedagio ?? 0) : 0;
    const outrasDespesas = Number.isFinite(apontamento.outras_despesas) ? (apontamento.outras_despesas ?? 0) : 0;
    if (apontamento.despesas_moeda === "USD") {
      acc.pedagios += pedagio * cotacaoUsd;
      acc.outrasDespesas += outrasDespesas * cotacaoUsd;
      acc.despesasUsd = acc.despesasUsd ?? [];
      for (const despesa of [
        { descricao: "Pedágio", valor: pedagio },
        { descricao: apontamento.outras_despesas_descricao?.trim() || "Outras despesas", valor: outrasDespesas },
      ]) {
        if (despesa.valor === 0) continue;
        acc.despesasUsd.push({
          data: apontamento.data ?? "",
          descricao: despesa.descricao,
          valor_usd: despesa.valor,
          cotacao_usd: cotacaoUsd,
          valor_brl: despesa.valor * cotacaoUsd,
        });
      }
    } else {
      acc.pedagios += pedagio;
      acc.outrasDespesas += outrasDespesas;
    }
    return acc;
  }, {
    horasTrabalhadas: 0,
    horasViagem: 0,
    km: 0,
    diariasInteiras: 0,
    meiasDiarias: 0,
    jantasAvulsas: 0,
    valorJantasAvulsas: 0,
    diariasIndependentes: 0,
    valorDiariasIndependentes: 0,
    valorTrabalho: 0,
    valorViagem: 0,
    valorKm: 0,
    valorDiariasInteiras: 0,
    valorMeiasDiarias: 0,
    valorDiarias: 0,
    pedagios: 0,
    outrasDespesas: 0,
    totalGeral: 0,
    diariasUsd: [],
    despesasUsd: [],
  });

  total.totalGeral = total.valorTrabalho + total.valorViagem + total.valorKm +
    total.valorDiarias + total.pedagios + total.outrasDespesas;
  return total;
}

export function calcularValorApontamento(
  apontamento: Partial<Apontamento>,
  valores: ValorVigencia[],
  pecas: Pick<ApontamentoPeca, "apontamento_id" | "quantidade" | "valor_unitario">[],
  opts?: OpcoesTabela,
) {
  const financeiro = calcularValoresPeriodo([apontamento], valores, opts);
  const totalPecas = pecas.reduce((total, peca) =>
    apontamento.id && peca.apontamento_id === apontamento.id
      ? total + peca.quantidade * peca.valor_unitario
      : total, 0);
  return {
    financeiro,
    totalPecas,
    totalGeral: financeiro.totalGeral + totalPecas,
    tarifaDisponivel: valorVigente(apontamento.data ?? "", valores, clienteDaTabela(apontamento, opts)) !== null,
  };
}