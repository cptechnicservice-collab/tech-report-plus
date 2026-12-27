import { describe, expect, test } from "vitest";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";
import { evolucaoMensal, rankingClientes, resumoDesempenho, type RelatorioDesempenho } from "@/lib/desempenho";
import type { Parcela } from "@/lib/parcelas";
import type { RecebimentoAvulso } from "@/lib/recebimentos-avulsos";
import type { TotaisFinanceiros } from "@/lib/financeiro";

const clientes: Pick<Cliente, "id" | "nome">[] = [{ id: "c1", nome: "PAGADOR FICTÍCIO" }];
const relatorio = (overrides: Partial<RelatorioDesempenho> = {}): RelatorioDesempenho => ({
  id: "r1", numero_relatorio: "RT-FICTICIO", user_id: "u1", cliente_id: "c1", cliente_nome: "PAGADOR FICTÍCIO",
  inicio: "2026-12-01", fim: "2026-12-31", total_servicos: 100, total_pecas: 0, total_geral: 100,
  total_despesas: 0, desconto: 0, cotacao_usd: null, cotacao_data: null, observacao_relatorio: "",
  status_relatorio: "aguardando_pagamento", pagamento_status: "pendente", valor_recebido: 0,
  data_recebimento: null, forma_pagamento: null, source_orcamento_id: null, parcelas: [],
  data_pagamento_prevista: null, created_at: "2026-12-01", updated_at: "2026-12-01", ...overrides,
});
const avulso = (valor: number, data_recebimento: string): RecebimentoAvulso => ({
  id: `av-${data_recebimento}`, user_id: "u1", cliente_id: "c1", valor, data_recebimento,
  forma_pagamento: "pix", observacao: null, created_at: data_recebimento, updated_at: data_recebimento,
});
const financeiro = (overrides: Partial<TotaisFinanceiros> = {}): TotaisFinanceiros => ({
  horasTrabalhadas: 60, horasViagem: 30, km: 0, diariasInteiras: 0, meiasDiarias: 0,
  valorTrabalho: 500, valorViagem: 100, valorKm: 0, valorDiariasInteiras: 0, valorMeiasDiarias: 0,
  valorDiarias: 0, pedagios: 20, outrasDespesas: 30, totalGeral: 650, ...overrides,
});
const parcela = (overrides: Partial<Parcela>): Parcela => ({
  id: "p1", numero: 1, total: 3, valor: 100, vencimento: "2026-11-20", pago_em: null, forma_pagamento: null, ...overrides,
});

describe("Desempenho empresarial com dados fictícios", () => {
  test("competência usa o total salvo; caixa usa a data do pagamento e inclui avulso uma vez", () => {
    const resultado = resumoDesempenho([
      relatorio({ total_geral: 1000, valor_recebido: 300, data_recebimento: "2026-12-10", financeiro_snapshot: financeiro() }),
      relatorio({ id: "r2", fim: "2026-11-30", total_geral: 500, valor_recebido: 500, data_recebimento: "2026-12-05", financeiro_snapshot: financeiro() }),
    ], [avulso(50, "2026-12-20")], clientes, { tipo: "mensal", valor: "2026-12" }, "2026-12-27");
    expect(resultado.faturamento).toBe(1000);
    expect(resultado.recebido).toBe(850);
    expect(resultado.aReceber).toBe(700);
  });

  test("saldo não duplica parcelas atrasadas", () => {
    const resultado = resumoDesempenho([relatorio({
      total_geral: 300, valor_recebido: 100, financeiro_snapshot: financeiro(),
      parcelas: [parcela({ pago_em: "2026-11-05" }), parcela({ id: "p2", numero: 2 }), parcela({ id: "p3", numero: 3, vencimento: "2026-12-20" })],
    })], [], clientes, { tipo: "mensal", valor: "2026-12" }, "2026-12-27");
    expect(resultado.aReceber).toBe(200);
    expect(resultado.recebido).toBe(0);
  });

  test("relatório antigo ou alterado não é recalculado e mão de obra não mistura peças", () => {
    const resultado = resumoDesempenho([relatorio({
      total_geral: 1234.56, total_pecas: 900, total_servicos: 334.56,
      financeiro_snapshot: financeiro({ totalGeral: 99999, valorTrabalho: 500, horasTrabalhadas: 60 }),
    })], [], clientes, { tipo: "mensal", valor: "2026-12" }, "2026-12-27");
    expect(resultado.faturamento).toBe(1234.56);
    expect(resultado.receitaHora).toBe(500);
  });

  test("cache incompleto deixa horas e receita por hora indisponíveis sem inventar valores", () => {
    const resultado = resumoDesempenho([relatorio({ total_despesas: 40 })], [], clientes, { tipo: "mensal", valor: "2026-12" }, "2026-12-27");
    expect(resultado.horasTrabalhadas).toBeNull();
    expect(resultado.horasViagem).toBeNull();
    expect(resultado.receitaHora).toBeNull();
    expect(resultado.despesas).toBe(40);
    expect(resultado.snapshotsIncompletos).toBe(1);
  });

  test("evolução de 6/12 meses mantém competência e caixa separados", () => {
    const dados = [relatorio({ fim: "2026-12-31", total_geral: 100, valor_recebido: 100, data_recebimento: "2027-01-05" })];
    const evolucao = evolucaoMensal(dados, [avulso(20, "2026-12-15")], clientes, { tipo: "anual", valor: "2026" }, 12, "2027-01-27");
    expect(evolucao).toHaveLength(12);
    expect(evolucao.find((item) => item.mes === "2026-12")).toMatchObject({ faturamento: 100, recebido: 20 });
    expect(evolucao.find((item) => item.mes === "2027-01")).toBeUndefined();
  });

  test("ranking usa faturamento e pendência do mesmo período", () => {
    const ranking = rankingClientes([
      relatorio({ cliente_id: "c1", cliente_nome: "A", total_geral: 100, valor_recebido: 40 }),
      relatorio({ id: "r2", cliente_id: "c2", cliente_nome: "B", total_geral: 300, valor_recebido: 300 }),
    ], { tipo: "mensal", valor: "2026-12" });
    expect(ranking.sort((a, b) => b.faturamento - a.faturamento).map((item) => item.nome)).toEqual(["B", "A"]);
    expect(ranking.find((item) => item.nome === "A")?.pendencia).toBe(60);
  });
});

// Referência de tipo: os snapshots de apontamentos continuam sendo os mesmos registros já usados pelo app.
export type ApontamentoFicticio = ApontamentoComCliente;
