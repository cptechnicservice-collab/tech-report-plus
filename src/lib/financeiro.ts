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
  valoresEmCentavos?: boolean;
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

/** Decimal shift plus scaled tolerance avoids binary ties such as 1.005. */
export function arredondarCentavos(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const magnitude = Math.abs(v) * 100;
  return Math.sign(v) * Math.round(magnitude + Number.EPSILON * Math.max(1, magnitude) * 4) / 100;
}

export const centavos = (v: number) => Math.round(arredondarCentavos(v) * 100);

export type FontesTotalGeral = {
  servicos: number;
  pecas: number;
  despesas: number;
  desconto: number;
  valoresEmCentavos?: boolean;
};

/** Uma única composição do Total geral; snapshots antigos podem manter a precisão original. */
export function calcularTotalGeral({ servicos, pecas, despesas, desconto, valoresEmCentavos }: FontesTotalGeral) {
  const arredondar = valoresEmCentavos ? arredondarCentavos : (valor: number) => valor;
  const subtotal = arredondar(servicos + pecas + despesas);
  const descontoAplicado = Math.min(Math.max(0, desconto), subtotal);
  return { subtotal, descontoAplicado, total: arredondar(Math.max(0, subtotal - descontoAplicado)) };
}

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
function linhasRefeicoesBase(
  financeiro: Pick<TotaisFinanceiros, "diariasInteiras" | "meiasDiarias" | "valorDiariasInteiras" | "valorMeiasDiarias" | "jantasAvulsas" | "valorJantasAvulsas" | "diariasIndependentes" | "valorDiariasIndependentes" | "diariasUsd" | "valoresEmCentavos">,
  tarifa?: Pick<ValorVigencia, "valor_diaria_inteira" | "valor_meia_diaria"> | null,
): LinhaRefeicao[] {
  if (financeiro.diariasUsd?.length) {
    const usd = financeiro.diariasUsd;
    const arredondar = financeiro.valoresEmCentavos ? arredondarCentavos : (v: number) => v;
    const porTipo = (tipo: string) => usd.filter(linha => linha.tipo === tipo);
    const soma = (tipo: string) => arredondar(porTipo(tipo).reduce((v, linha) => v + linha.valor_brl, 0));
    const brl = linhasRefeicoes({ ...financeiro, diariasUsd: [],
      diariasInteiras: financeiro.diariasInteiras - porTipo("inteira").length,
      meiasDiarias: financeiro.meiasDiarias - porTipo("meia").length,
      jantasAvulsas: (financeiro.jantasAvulsas ?? 0) - porTipo("janta").length,
      diariasIndependentes: (financeiro.diariasIndependentes ?? 0) - porTipo("diaria").length,
      valorDiariasInteiras: arredondar(financeiro.valorDiariasInteiras - soma("inteira")),
      valorMeiasDiarias: arredondar(financeiro.valorMeiasDiarias - soma("meia")),
      valorJantasAvulsas: arredondar((financeiro.valorJantasAvulsas ?? 0) - soma("janta")),
      valorDiariasIndependentes: arredondar((financeiro.valorDiariasIndependentes ?? 0) - soma("diaria")),
    }, tarifa);
    const grupos = new Map<string, LinhaRefeicao>();
    for (const linha of usd) {
      const key = `${linha.tipo}:${centavos(linha.valor_brl)}`;
      const grupo = grupos.get(key) ?? { descricao: `${rotuloDiariaTipo(linha.tipo)} (US$)`, quantidade: 0, unitario: linha.valor_brl, total: 0 };
      grupo.quantidade++;
      grupo.total = arredondar(grupo.total + linha.valor_brl);
      grupos.set(key, grupo);
    }
    return [...brl, ...grupos.values()];
  }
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

/** New calculations close line totals in cents; old snapshots keep their original lines. */
export function linhasRefeicoes(financeiro: Parameters<typeof linhasRefeicoesBase>[0], tarifa?: Parameters<typeof linhasRefeicoesBase>[1]): LinhaRefeicao[] {
  const linhas = linhasRefeicoesBase(financeiro, tarifa);
  if (!financeiro.valoresEmCentavos || !linhas.length) return linhas;
  const alvo = centavos(financeiro.valorDiariasInteiras + financeiro.valorMeiasDiarias + (financeiro.valorJantasAvulsas ?? 0) + (financeiro.valorDiariasIndependentes ?? 0));
  for (const linha of linhas) { linha.total = arredondarCentavos(linha.total); linha.unitario = arredondarCentavos(linha.unitario); }
  const ultima = [...linhas].reverse().find(l => l.total !== 0);
  if (ultima) ultima.total = (centavos(ultima.total) + alvo - linhas.reduce((v,l) => v + centavos(l.total),0)) / 100;
  return linhas;
}

export function calcularValoresPeriodo(
  apontamentos: Partial<Apontamento>[],
  valores: ValorVigencia[],
  opts?: OpcoesTabela,
): TotaisFinanceiros {
  const pedagiosUsd: DespesaUsdDetalhe[] = [];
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
        { descricao: "Pedágio", valor: pedagio, pedagio: true },
        { descricao: apontamento.outras_despesas_descricao?.trim() || "Outras despesas", valor: outrasDespesas, pedagio: false },
      ]) {
        if (despesa.valor === 0) continue;
        const linha: DespesaUsdDetalhe = {
          data: apontamento.data ?? "",
          descricao: despesa.descricao,
          valor_usd: despesa.valor,
          cotacao_usd: cotacaoUsd,
          valor_brl: despesa.valor * cotacaoUsd,
        };
        acc.despesasUsd.push(linha);
        if (despesa.pedagio) pedagiosUsd.push(linha);
      }
    } else {
      acc.pedagios += pedagio;
      acc.outrasDespesas += outrasDespesas;
    }
    return acc;
  }, {
    valoresEmCentavos: true,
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

  // Round period categories, never individual appointments.
  const diarias = total.diariasUsd ?? [];
  const despesas = total.despesasUsd ?? [];
  const categorias = [
    { campo: "valorDiariasInteiras" as const, linhas: diarias.filter(l => l.tipo === "inteira") },
    { campo: "valorMeiasDiarias" as const, linhas: diarias.filter(l => l.tipo === "meia") },
    { campo: "valorJantasAvulsas" as const, linhas: diarias.filter(l => l.tipo === "janta") },
    { campo: "valorDiariasIndependentes" as const, linhas: diarias.filter(l => l.tipo === "diaria") },
    { campo: "pedagios" as const, linhas: despesas.filter(l => pedagiosUsd.includes(l)) },
    { campo: "outrasDespesas" as const, linhas: despesas.filter(l => !pedagiosUsd.includes(l)) },
  ];
  const partes = categorias.map(categoria => {
    const bruto = categoria.linhas.reduce((v, l) => v + l.valor_brl, 0);
    const brl = (total[categoria.campo] ?? 0) - bruto;
    total[categoria.campo] = arredondarCentavos(total[categoria.campo] ?? 0);
    return { ...categoria, convertido: centavos(total[categoria.campo] ?? 0) - centavos(brl) };
  });
  const linhasUsd = [...diarias, ...despesas];
  if (linhasUsd.length) {
    const subtotal = linhasUsd.reduce((v, l) => v + l.valor_usd, 0);
    const alvo = centavos(arredondarCentavos(subtotal) * (opts?.cotacaoUsd ?? 0));
    const diferenca = alvo - partes.reduce((v, p) => v + p.convertido, 0);
    const ultima = [...partes].reverse().find(p => p.linhas.some(l => l.valor_usd !== 0));
    if (ultima) {
      ultima.convertido += diferenca;
      total[ultima.campo] = arredondarCentavos((total[ultima.campo] ?? 0) + diferenca / 100);
    }
    for (const parte of partes) {
      let acumulado = 0;
      let distribuido = 0;
      parte.linhas.forEach((linha, index) => {
        acumulado += linha.valor_brl;
        const proximo = index === parte.linhas.length - 1 ? parte.convertido : centavos(acumulado);
        linha.valor_brl = (proximo - distribuido) / 100;
        distribuido = proximo;
      });
    }
  }
  for (const campo of ["valorTrabalho", "valorViagem", "valorKm"] as const) total[campo] = arredondarCentavos(total[campo]);
  total.valorDiarias = arredondarCentavos(total.valorDiariasInteiras + total.valorMeiasDiarias + (total.valorJantasAvulsas ?? 0) + (total.valorDiariasIndependentes ?? 0));
  total.totalGeral = arredondarCentavos(total.valorTrabalho + total.valorViagem + total.valorKm +
    total.valorDiarias + total.pedagios + total.outrasDespesas);
  return total;
}

export function calcularValorApontamento(
  apontamento: Partial<Apontamento>,
  valores: ValorVigencia[],
  pecas: Pick<ApontamentoPeca, "apontamento_id" | "quantidade" | "valor_unitario">[],
  opts?: OpcoesTabela,
) {
  const financeiro = calcularValoresPeriodo([apontamento], valores, opts);
  const totalPecas = arredondarCentavos(pecas.reduce((total, peca) =>
    apontamento.id && peca.apontamento_id === apontamento.id
      ? total + peca.quantidade * peca.valor_unitario
      : total, 0));
  return {
    financeiro,
    totalPecas,
    totalGeral: arredondarCentavos(financeiro.totalGeral + totalPecas),
    tarifaDisponivel: valorVigente(apontamento.data ?? "", valores, clienteDaTabela(apontamento, opts)) !== null,
  };
}