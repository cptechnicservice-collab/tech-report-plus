import { describe, expect, test } from "vitest";

import { formatCurrency } from "@/lib/financeiro";
import { etapaRelatorio, type RelatorioResumo } from "@/lib/relatorios";

const HOJE = "2026-12-14";

function relatorio(overrides: Partial<RelatorioResumo> = {}): RelatorioResumo {
  return {
    id: "relatorio",
    numero_relatorio: "RT-2026-TESTE",
    user_id: "usuario",
    cliente_id: "cliente",
    cliente_nome: "CLIENTE",
    inicio: "2026-12-01",
    fim: "2026-12-02",
    total_servicos: 300,
    total_pecas: 0,
    total_geral: 300,
    total_despesas: 0,
    desconto: 0,
    status_relatorio: "pendente",
    pagamento_status: "pendente",
    valor_recebido: 0,
    data_recebimento: null,
    forma_pagamento: null,
    source_orcamento_id: null,
    parcelas: [],
    data_pagamento_prevista: null,
    observacao_relatorio: "",
    created_at: "2026-12-10T12:00:00Z",
    updated_at: "2026-12-10T12:00:00Z",
    ...overrides,
  };
}

describe("Etapa visual do relatório", () => {
  test("separa orçamento não confirmado das cobranças", () => {
    const resultado = etapaRelatorio(relatorio({ status_relatorio: "orcamento_nao_confirmado" }), HOJE);
    expect(resultado).toMatchObject({ etapa: "orcamento", rotulo: "Orçamento não confirmado", faltaReceber: 300, diasAtraso: 0 });
  });

  test("considera concluído ou financeiramente pago como etapa paga", () => {
    expect(etapaRelatorio(relatorio({ status_relatorio: "concluido" }), HOJE).etapa).toBe("pago");
    const pago = etapaRelatorio(relatorio({
      pagamento_status: "pago",
      valor_recebido: 300,
      data_recebimento: "2026-12-13",
      forma_pagamento: "pix",
    }), HOJE);
    expect(pago.etapa).toBe("pago");
    expect(pago.detalhe).toBe("Recebido em 13/12 · Pix");
    expect(pago.faltaReceber).toBe(0);
  });

  test("identifica parcela vencida, dias de atraso e saldo", () => {
    const resultado = etapaRelatorio(relatorio({
      parcelas: [{ id: "1", numero: 1, total: 1, valor: 300, vencimento: "2026-12-10", pago_em: null, forma_pagamento: null }],
    }), HOJE);
    expect(resultado).toMatchObject({ etapa: "atrasado", rotulo: "Atrasado", proximoVencimento: "2026-12-10", diasAtraso: 4, faltaReceber: 300 });
    expect(resultado.detalhe).toBe(`Venceu 10/12 · há 4 dias · falta ${formatCurrency(300)}`);
  });

  test("identifica vencimento único atrasado", () => {
    expect(etapaRelatorio(relatorio({ data_pagamento_prevista: "2026-12-13" }), HOJE)).toMatchObject({ etapa: "atrasado", diasAtraso: 1 });
  });

  test("resume parcelas parcialmente pagas e aponta a próxima", () => {
    const resultado = etapaRelatorio(relatorio({
      status_relatorio: "aguardando_pagamento",
      pagamento_status: "parcial",
      valor_recebido: 100,
      parcelas: [
        { id: "1", numero: 1, total: 3, valor: 100, vencimento: "2026-12-01", pago_em: "2026-12-01", forma_pagamento: "pix" },
        { id: "2", numero: 2, total: 3, valor: 100, vencimento: "2026-12-20", pago_em: null, forma_pagamento: null },
        { id: "3", numero: 3, total: 3, valor: 100, vencimento: "2027-01-20", pago_em: null, forma_pagamento: null },
      ],
    }), HOJE);
    expect(resultado).toMatchObject({ etapa: "aguardando", rotulo: "1 de 3 parcelas pagas", pagas: 1, totalParcelas: 3, faltaReceber: 200, proximoVencimento: "2026-12-20", diasAtraso: 0 });
    expect(resultado.detalhe).toBe(`Próxima 20/12 · falta ${formatCurrency(200)}`);
  });

  test("mostra prazo e valores de um recebimento parcial sem parcelas", () => {
    const resultado = etapaRelatorio(relatorio({
      total_geral: 150,
      pagamento_status: "parcial",
      valor_recebido: 50,
      data_pagamento_prevista: "2026-12-20",
    }), HOJE);
    expect(resultado.etapa).toBe("aguardando");
    expect(resultado.detalhe).toBe(`Vence 20/12 · em 6 dias · Recebido ${formatCurrency(50)} · falta ${formatCurrency(100)}`);
  });

  test("classifica como a enviar somente pendente sem vencimento nem parcelas", () => {
    const resultado = etapaRelatorio(relatorio(), HOJE);
    expect(resultado).toMatchObject({ etapa: "enviar", rotulo: "A enviar", proximoVencimento: null });
    expect(resultado.detalhe).toBe("01/12 a 02/12 · pronto há 4 dias");
  });
});
