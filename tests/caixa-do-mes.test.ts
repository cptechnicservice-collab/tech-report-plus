import { describe, expect, test } from "vitest";
import { caixaDoMes } from "@/lib/caixa-do-mes";
import type { Parcela } from "@/lib/parcelas";
import type { RelatorioResumo } from "@/lib/relatorios";

const relatorio = (overrides: Partial<RelatorioResumo> = {}): RelatorioResumo => ({
  id: "r1", numero_relatorio: "RT-2026-1", user_id: "u1", cliente_id: "c1", cliente_nome: "Cliente Teste",
  inicio: "2026-12-01", fim: "2026-12-31", total_servicos: 100, total_pecas: 0, total_geral: 100,
  total_despesas: 0, desconto: 0, cotacao_usd: null, cotacao_data: null, observacao_relatorio: "",
  status_relatorio: "aguardando_pagamento", pagamento_status: "pendente", valor_recebido: 0,
  data_recebimento: null, forma_pagamento: null, source_orcamento_id: null, parcelas: [],
  data_pagamento_prevista: null, created_at: "2026-12-01", updated_at: "2026-12-01", ...overrides,
});

const parcela = (overrides: Partial<Parcela> = {}): Parcela => ({
  id: "p1", numero: 1, total: 1, valor: 100, vencimento: "2026-12-20", pago_em: null, forma_pagamento: null, ...overrides,
});

describe("Caixa do mês", () => {
  test("com parcelas, recebe pela data de cada pagamento e prevê somente parcelas abertas do mês", () => {
    const resultado = caixaDoMes([relatorio({
      total_geral: 300,
      pagamento_status: "parcial",
      valor_recebido: 200,
      parcelas: [
        parcela({ id: "p1", numero: 1, total: 3, pago_em: "2026-12-05", forma_pagamento: "pix" }),
        parcela({ id: "p2", numero: 2, total: 3, vencimento: "2026-11-20", pago_em: "2026-11-30", forma_pagamento: "pix" }),
        parcela({ id: "p3", numero: 3, total: 3 }),
      ],
    })], "2026-12", "2026-12-18");

    expect(resultado.recebido.total).toBe(100);
    expect(resultado.recebido.itens.map((item) => item.descricao)).toEqual(["Parcela 1/3"]);
    expect(resultado.previsto.total).toBe(100);
    expect(resultado.previsto.itens[0]).toMatchObject({ data: "2026-12-20", status: "Previsto" });
  });

  test("sem parcelas, usa o recebimento datado e o saldo com previsão no mês", () => {
    const resultado = caixaDoMes([relatorio({
      total_geral: 250, valor_recebido: 100, pagamento_status: "parcial",
      data_recebimento: "2026-12-10", data_pagamento_prevista: "2026-12-25",
    })], "2026-12", "2026-12-18");

    expect(resultado.recebido).toMatchObject({ total: 100 });
    expect(resultado.previsto).toMatchObject({ total: 150, atrasados: 0 });
    expect(resultado.semData.total).toBe(0);
  });

  test("inclui parcela vencida e não paga mesmo quando o vencimento é de outro mês", () => {
    const resultado = caixaDoMes([relatorio({
      total_geral: 80,
      parcelas: [parcela({ valor: 80, vencimento: "2026-11-30" })],
    })], "2026-12", "2026-12-18");

    expect(resultado.previsto.total).toBe(80);
    expect(resultado.previsto.atrasados).toBe(1);
    expect(resultado.previsto.itens[0]?.status).toBe("Atrasado");
  });

  test("separa o saldo de relatório pendente sem nenhuma data prevista", () => {
    const resultado = caixaDoMes([relatorio({ status_relatorio: "pendente", total_geral: 120 })], "2026-12", "2026-12-18");

    expect(resultado.semData.total).toBe(120);
    expect(resultado.semData.itens[0]).toMatchObject({ data: null, status: "Sem data", valor: 120 });
  });

  test("ignora orçamento não confirmado em todos os grupos", () => {
    const resultado = caixaDoMes([relatorio({
      status_relatorio: "orcamento_nao_confirmado", valor_recebido: 100,
      data_recebimento: "2026-12-10", data_pagamento_prevista: "2026-12-20",
    })], "2026-12", "2026-12-18");

    expect(resultado).toEqual({
      recebido: { total: 0, itens: [] },
      previsto: { total: 0, itens: [], atrasados: 0 },
      semData: { total: 0, itens: [] },
    });
  });
});
