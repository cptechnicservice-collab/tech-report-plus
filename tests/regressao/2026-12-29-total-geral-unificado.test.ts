import { expect, test, vi } from "vitest";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";
import { calcularValoresPeriodo, type ValorVigencia } from "@/lib/financeiro";
import { generateClientReport } from "@/lib/pdf-report.report";
import { reconstruirRelatorio, type RelatorioSalvo } from "@/lib/relatorios";

const { compartilhar, compartilharBlob } = vi.hoisted(() => ({ compartilhar: vi.fn(), compartilharBlob: vi.fn() }));
vi.mock("@/lib/empresa", () => ({ ensureEmpresa: vi.fn(async () => ({})) }));
vi.mock("@/lib/arquivos", () => ({ obterArquivoDataUrl: vi.fn(async () => null) }));
vi.mock("@/lib/pdf-report.utils", async (original) => ({
  ...await original<typeof import("@/lib/pdf-report.utils")>(),
  imageUrlToDataUrl: vi.fn(async () => ""),
  shareOrDownloadPdf: compartilhar,
  shareOrDownloadBlob: compartilharBlob,
}));

const cliente: Cliente = {
  id: "cliente-ficticio", nome: "CLIENTE FICTÍCIO", cidade: null, cnpj: null, contato: null,
  telefone: null, ativo: true, observacoes: null, created_at: "2026-12-01", updated_at: "2026-12-01", user_id: "user",
};
const tarifa: ValorVigencia = {
  id: "tarifa-ficticia", vigencia: "2026-01-01", valor_hora_trabalhada: 120, valor_hora_viagem: 50,
  valor_km: 2, valor_diaria_inteira: 100, valor_meia_diaria: 50,
  created_at: "2026-01-01", updated_at: "2026-01-01", user_id: "user",
};
const apontamento = {
  id: "dia-ficticio", data: "2026-12-01", cliente_id: cliente.id, clientes: cliente,
  trabalho_inicio: "08:00", trabalho_fim: "09:00", diaria_tipo: "nenhuma",
} as ApontamentoComCliente;

function relatorioFicticio(): RelatorioSalvo {
  const financeiro = calcularValoresPeriodo([apontamento], [tarifa]);
  return {
    id: "relatorio-ficticio", numero_relatorio: "RT-2026-FICTICIO", user_id: "user", cliente_id: cliente.id,
    cliente_nome: cliente.nome, inicio: "2026-12-01", fim: "2026-12-01", total_servicos: 120,
    total_pecas: 0, total_geral: 135, cliente_snapshot: cliente, apontamentos_snapshot: [apontamento],
    valores_snapshot: [tarifa], pecas_snapshot: [], financeiro_snapshot: financeiro,
    observacao_relatorio: "", despesas_snapshot: [{ id: "despesa-ficticia", descricao: "Estacionamento", valor: 15 }],
    total_despesas: 20, desconto: 5, status_relatorio: "concluido", pagamento_status: "pendente", valor_recebido: 0,
    data_recebimento: null, forma_pagamento: null, source_orcamento_id: null, parcelas: [], data_pagamento_prevista: null,
    created_at: "2026-12-01", updated_at: "2026-12-01",
  };
}

test("PDF usa o mesmo Total geral do relatório quando as despesas salvas diferem das linhas", async () => {
  const relatorio = relatorioFicticio();
  const reconstruido = reconstruirRelatorio(relatorio, [apontamento], [tarifa]);
  expect(reconstruido.total_geral).toBe(135);

  await generateClientReport(
    relatorio.cliente_snapshot, relatorio.apontamentos_snapshot, relatorio.valores_snapshot, relatorio.pecas_snapshot,
    relatorio.inicio, relatorio.fim, relatorio.financeiro_snapshot, relatorio.observacao_relatorio,
    relatorio.despesas_snapshot, relatorio.numero_relatorio, relatorio.desconto,
    { cotacaoUsd: null, cotacaoData: null }, "", undefined, relatorio.total_despesas,
  );

  const doc = compartilhar.mock.calls[0]?.[0] as import("jspdf").jsPDF | undefined;
  expect(doc).toBeDefined();
  expect(doc?.output()).toContain("135,00");
});
