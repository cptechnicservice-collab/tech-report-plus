import { somarTotais, type Cliente } from "@/lib/apontamentos";
import { caixaDoMes } from "@/lib/caixa-do-mes";
import { SEM_REVISAO } from "@/lib/offline.versao";
import { centavos } from "@/lib/financeiro";
import type { RecebimentoAvulso } from "@/lib/recebimentos-avulsos";
import { relatoriosConfirmados, saldoRelatorio, type RelatorioResumo, type RelatorioSalvo } from "@/lib/relatorios";

export type PeriodoDesempenho = { tipo: "mensal" | "anual"; valor: string };
export type RelatorioDesempenho = RelatorioResumo & Partial<Pick<RelatorioSalvo, "financeiro_snapshot" | "apontamentos_snapshot">>;
export type RankingCliente = { clienteId: string | null; nome: string; faturamento: number; pendencia: number };
export type EvolucaoMes = { mes: string; faturamento: number; recebido: number };

/** Only matching confirmed revisions may supply technical snapshots; the summary owns financial fields. */
export function comporFonteDesempenho(resumo: RelatorioResumo, completo?: RelatorioSalvo): RelatorioDesempenho {
  const fonte: RelatorioDesempenho = { ...resumo };
  // List caches can carry full records at runtime. Never trust their extra snapshots.
  for (const chave of Object.keys(fonte)) if (chave.endsWith("_snapshot")) Reflect.deleteProperty(fonte, chave);
  if (completo && completo.id === resumo.id && resumo.updated_at && resumo.updated_at !== SEM_REVISAO && completo.updated_at === resumo.updated_at) {
    fonte.financeiro_snapshot = completo.financeiro_snapshot;
    fonte.apontamentos_snapshot = completo.apontamentos_snapshot;
  }
  return fonte;
}

const valido = (valor: unknown): valor is number => typeof valor === "number" && Number.isFinite(valor);
const somaCentavos = (valores: number[]) => valores.reduce((total, valor) => total + centavos(valor), 0) / 100;

export function mesesDoPeriodo(periodo: PeriodoDesempenho): string[] {
  if (periodo.tipo === "mensal" && /^\d{4}-\d{2}$/.test(periodo.valor)) return [periodo.valor];
  if (periodo.tipo === "anual" && /^\d{4}$/.test(periodo.valor)) {
    return Array.from({ length: 12 }, (_, index) => `${periodo.valor}-${String(index + 1).padStart(2, "0")}`);
  }
  return [];
}

function somarMeses(mes: string, diferenca: number): string {
  const [ano = 2000, numero = 1] = mes.split("-").map(Number);
  const data = new Date(Date.UTC(ano, numero - 1 + diferenca, 1));
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function mesesEvolucao(periodo: PeriodoDesempenho, quantidade: 6 | 12): string[] {
  const fim = periodo.tipo === "anual" ? `${periodo.valor}-12` : periodo.valor;
  if (!/^\d{4}-\d{2}$/.test(fim)) return [];
  return Array.from({ length: quantidade }, (_, index) => somarMeses(fim, index - quantidade + 1));
}

function noPeriodo(relatorio: RelatorioResumo, periodo: PeriodoDesempenho): boolean {
  return periodo.tipo === "mensal" ? relatorio.fim.startsWith(periodo.valor) : relatorio.fim.startsWith(`${periodo.valor}-`);
}

/** Recebido segue o caixa existente: parcela paga, recebimento único ou avulso, uma única vez. */
export function recebidoNoPeriodo(
  relatorios: RelatorioResumo[],
  avulsos: RecebimentoAvulso[],
  clientes: Pick<Cliente, "id" | "nome">[],
  periodo: PeriodoDesempenho,
  hoje: string,
): number {
  return somaCentavos(mesesDoPeriodo(periodo).map((mes) => caixaDoMes(relatorios, mes, hoje, avulsos, clientes).recebido.total));
}

export function evolucaoMensal(
  relatorios: RelatorioResumo[],
  avulsos: RecebimentoAvulso[],
  clientes: Pick<Cliente, "id" | "nome">[],
  periodo: PeriodoDesempenho,
  quantidade: 6 | 12,
  hoje: string,
): EvolucaoMes[] {
  const confirmados = relatoriosConfirmados(relatorios);
  return mesesEvolucao(periodo, quantidade).map((mes) => ({
    mes,
    faturamento: somaCentavos(confirmados.filter((item) => item.fim.startsWith(mes)).map((item) => item.total_geral)),
    recebido: caixaDoMes(confirmados, mes, hoje, avulsos, clientes).recebido.total,
  }));
}

export function rankingClientes(relatorios: RelatorioResumo[], periodo: PeriodoDesempenho): RankingCliente[] {
  const grupos = new Map<string, RankingCliente>();
  for (const relatorio of relatoriosConfirmados(relatorios).filter((item) => noPeriodo(item, periodo))) {
    const chave = relatorio.cliente_id ?? `nome:${relatorio.cliente_nome}`;
    const atual = grupos.get(chave) ?? { clienteId: relatorio.cliente_id, nome: relatorio.cliente_nome, faturamento: 0, pendencia: 0 };
    atual.faturamento = somaCentavos([atual.faturamento, relatorio.total_geral]);
    atual.pendencia = somaCentavos([atual.pendencia, saldoRelatorio(relatorio)]);
    grupos.set(chave, atual);
  }
  return [...grupos.values()];
}

export function resumoDesempenho(
  relatorios: RelatorioDesempenho[],
  avulsos: RecebimentoAvulso[],
  clientes: Pick<Cliente, "id" | "nome">[],
  periodo: PeriodoDesempenho,
  hoje: string,
  disponivel = { relatorios: true, avulsos: true },
) {
  const confirmados = relatoriosConfirmados(relatorios);
  const doPeriodo = confirmados.filter((item) => noPeriodo(item, periodo));
  let minutosTrabalho = 0;
  let minutosViagem = 0;
  let trabalhoDisponivel = true;
  let viagemDisponivel = true;
  let receitaTrabalho = 0;
  let receitaDisponivel = true;
  let despesas = 0;
  let despesasIncompletas = 0;
  let snapshotsIncompletos = 0;

  for (const relatorio of doPeriodo) {
    const financeiro = relatorio.financeiro_snapshot;
    const apontamentos = relatorio.apontamentos_snapshot;
    if (financeiro && valido(financeiro.horasTrabalhadas) && valido(financeiro.horasViagem)) {
      minutosTrabalho += financeiro.horasTrabalhadas;
      minutosViagem += financeiro.horasViagem;
    } else if (Array.isArray(apontamentos)) {
      const totais = somarTotais(apontamentos);
      minutosTrabalho += totais.trabalho;
      minutosViagem += totais.viagem;
      if (!financeiro) snapshotsIncompletos += 1;
    } else {
      trabalhoDisponivel = false;
      viagemDisponivel = false;
      snapshotsIncompletos += 1;
    }
    if (financeiro && valido(financeiro.valorTrabalho)) receitaTrabalho += financeiro.valorTrabalho;
    else receitaDisponivel = false;

    despesas += centavos(relatorio.total_despesas);
    if (financeiro && valido(financeiro.pedagios) && valido(financeiro.outrasDespesas)) {
      despesas += centavos(financeiro.pedagios + financeiro.outrasDespesas);
    } else despesasIncompletas += 1;
  }

  const receitaHora = receitaDisponivel && trabalhoDisponivel && minutosTrabalho > 0
    ? somaCentavos([receitaTrabalho]) / (minutosTrabalho / 60)
    : null;
  return {
    faturamento: disponivel.relatorios ? somaCentavos(doPeriodo.map((item) => item.total_geral)) : null,
    recebido: disponivel.relatorios && disponivel.avulsos ? recebidoNoPeriodo(confirmados, avulsos, clientes, periodo, hoje) : null,
    aReceber: disponivel.relatorios ? somaCentavos(doPeriodo.map((item) => saldoRelatorio(item))) : null,
    horasTrabalhadas: disponivel.relatorios && trabalhoDisponivel ? minutosTrabalho : null,
    horasViagem: disponivel.relatorios && viagemDisponivel ? minutosViagem : null,
    receitaHora: disponivel.relatorios ? receitaHora : null,
    despesas: disponivel.relatorios ? despesas / 100 : null,
    despesasIncompletas,
    snapshotsIncompletos,
    quantidade: doPeriodo.length,
  };
}
