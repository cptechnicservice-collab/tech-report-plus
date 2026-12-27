import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  calcularTotaisOrcamento,
  corrigirFinanceiroDoOrcamento,
  financeiroDoOrcamento,
  type OrcamentoItem,
} from "@/lib/orcamentos";
import type { RelatorioSalvo } from "@/lib/relatorios";
import { saveRelatorioOffline } from "@/lib/offline.records";

const mocks = vi.hoisted(() => ({
  readCached: vi.fn(),
  writeCached: vi.fn(),
  enqueue: vi.fn(),
  isOffline: vi.fn(),
  from: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/lib/offline.cache", () => ({
  readCached: mocks.readCached,
  writeCached: mocks.writeCached,
}));
vi.mock("@/lib/offline.queue", () => ({
  enqueue: mocks.enqueue,
  requireUserId: async () => "user",
}));
vi.mock("@/lib/offline.utils", () => ({
  isOffline: mocks.isOffline,
  isNetworkError: () => false,
  timeoutSignal: () => AbortSignal.timeout(1000),
}));
beforeEach(() => {
  vi.clearAllMocks();
});

function item(
  nome: string,
  unidade: OrcamentoItem["unidade"],
  quantidade: number,
  valor_unitario: number,
  tipo: OrcamentoItem["tipo"] = "servico",
): OrcamentoItem {
  return {
    id: nome,
    user_id: "user",
    orcamento_id: "quote",
    peca_id: null,
    tipo,
    nome,
    codigo: null,
    quantidade,
    unidade,
    valor_unitario,
    foto_data_url: null,
    ordem: 0,
    created_at: "",
    updated_at: "",
  };
}

describe("Financeiro do orçamento", () => {
  test("horas de trabalho são minutos e conservam o valor contratado", () => {
    const financeiro = financeiroDoOrcamento([item("Hora trabalhada", "h", 1.333, 100)]);
    expect(financeiro).toMatchObject({ horasTrabalhadas: 80, horasViagem: 0 });
    expect(financeiro.valorTrabalho).toBeCloseTo(133.3, 8);
  });
  test("viagem e viajada são reconhecidas sem acentos e sem distinguir maiúsculas", () => {
    expect(
      financeiroDoOrcamento([
        item("HORA DE VIÁGEM", "h", 1.5, 80),
        item("Hora viajada", "h", 2, 90),
      ]),
    ).toMatchObject({ horasViagem: 210, valorViagem: 300, valorTrabalho: 0 });
  });
  test("quilometragem conserva quantidade e valor unitário", () => {
    expect(financeiroDoOrcamento([item("Quilometragem", "km", 125.5, 2)])).toMatchObject({
      km: 125.5,
      valorKm: 251,
    });
  });
  test("diárias inteiras e meias são separadas e somadas", () => {
    expect(
      financeiroDoOrcamento([
        item("Diária inteira", "un", 2, 120),
        item("Meia diária", "un", 3, 60),
      ]),
    ).toMatchObject({
      diariasInteiras: 2,
      meiasDiarias: 3,
      valorDiariasInteiras: 240,
      valorMeiasDiarias: 180,
      valorDiarias: 420,
    });
  });
  test("outros serviços entram em despesas, não em pedágios", () => {
    expect(financeiroDoOrcamento([item("Estacionamento", "un", 2, 30)])).toMatchObject({
      outrasDespesas: 60,
      pedagios: 0,
    });
  });
  test("produtos não entram e a soma bate com total_servicos", () => {
    const itens = [
      item("Trabalho", "h", 2, 100),
      item("Viagem", "h", 1, 80),
      item("KM", "km", 100, 2),
      item("Diária inteira", "un", 1, 120),
      item("Meia diária", "un", 1, 60),
      item("Hotel", "un", 1, 150),
      item("Peça", "un", 2, 500, "produto"),
    ];
    expect(financeiroDoOrcamento(itens).totalGeral).toBe(810);
    expect(financeiroDoOrcamento(itens).totalGeral).toBe(
      calcularTotaisOrcamento(itens, "valor", 100).servicos,
    );
    expect(financeiroDoOrcamento([]).totalGeral).toBe(0);
  });
});

function relatorio(): RelatorioSalvo {
  return {
    id: "report",
    numero_relatorio: "RT-2026",
    user_id: "user",
    source_orcamento_id: "quote",
    cliente_id: null,
    cliente_nome: "CLIENTE",
    cliente_snapshot: {
      id: "client",
      nome: "CLIENTE",
      ativo: true,
      cidade: null,
      cnpj: null,
      telefone: null,
      contato: null,
      observacoes: null,
      user_id: "user",
      created_at: "",
      updated_at: "",
    },
    inicio: "2026-12-01",
    fim: "2026-12-01",
    total_servicos: 900,
    total_pecas: 500,
    total_despesas: 75,
    desconto: 50,
    total_geral: 1425,
    financeiro_snapshot: { ...financeiroDoOrcamento([]), valorTrabalho: 900, totalGeral: 900 },
    apontamentos_snapshot: [],
    valores_snapshot: [],
    pecas_snapshot: [],
    observacao_relatorio: "Observação editada",
    despesas_snapshot: [{ id: "expense", descricao: "Bagagem", valor: 75, anexos: ["foto"] }],
    status_relatorio: "concluido",
    pagamento_status: "parcial",
    valor_recebido: 300,
    data_recebimento: "2026-12-01",
    forma_pagamento: "pix",
    parcelas: [],
    data_pagamento_prevista: "2026-12-10",
    created_at: "original",
    updated_at: "original",
  };
}

describe("Reparo de relatório existente", () => {
  test("altera apenas snapshot e totais coerentes, preservando demais campos", () => {
    const original = relatorio();
    const financeiro = financeiroDoOrcamento([item("Trabalho", "h", 2, 100)]);
    const repaired = corrigirFinanceiroDoOrcamento(original, [item("Trabalho", "h", 2, 100)]);
    expect(repaired).toEqual({
      ...original,
      financeiro_snapshot: financeiro,
      total_servicos: 200,
      total_geral: 725,
    });
    expect(original.financeiro_snapshot.horasTrabalhadas).toBe(0);
  });
  test.each(["horasTrabalhadas", "horasViagem", "km"] as const)(
    "não altera snapshot com %s preenchido",
    (campo) => {
      const original = relatorio();
      original.financeiro_snapshot[campo] = 1;
      expect(corrigirFinanceiroDoOrcamento(original, [])).toBe(original);
    },
  );
  test("não altera relatório sem vínculo ao orçamento", () => {
    const original = { ...relatorio(), source_orcamento_id: null };
    expect(corrigirFinanceiroDoOrcamento(original, [])).toBe(original);
  });
  test.each([false, true])(
    "persiste reparo preservando campos e sem criar outro relatório; offline=%s",
    async (offline) => {
      const original = relatorio();
      mocks.readCached.mockResolvedValue([original]);
      mocks.isOffline.mockReturnValue(offline);
      mocks.from.mockReturnValue({ insert: mocks.insert });
      mocks.insert.mockReturnValue({ select: () => ({ abortSignal: async () => ({ error: null }) }) });
      const repaired = corrigirFinanceiroDoOrcamento(original, [
        item("Trabalho", "h", 2, 100),
        item("Viagem", "h", 1.5, 80),
        item("Quilometragem", "km", 100, 2),
      ]);
      const result = await saveRelatorioOffline(repaired);
      const stored = offline
        ? mocks.enqueue.mock.calls[0]?.[0]?.payload
        : mocks.insert.mock.calls[0]?.[0];
      expect(stored).toMatchObject({
        id: "report",
        source_orcamento_id: "quote",
        financeiro_snapshot: { horasTrabalhadas: 120, horasViagem: 90, km: 100, totalGeral: 520 },
        total_servicos: 520,
        total_geral: 1045,
      });
      for (const campo of [
        "observacao_relatorio",
        "despesas_snapshot",
        "total_despesas",
        "desconto",
        "status_relatorio",
        "pagamento_status",
        "valor_recebido",
        "data_recebimento",
        "forma_pagamento",
        "parcelas",
        "data_pagamento_prevista",
        "pecas_snapshot",
      ] as const) {
        expect(stored[campo]).toEqual(original[campo]);
        expect(result.record[campo]).toEqual(original[campo]);
      }
      expect(mocks.writeCached.mock.calls[0]?.[1]).toEqual([result.record]);
      expect(result.queued).toBe(offline);
    },
  );
});
