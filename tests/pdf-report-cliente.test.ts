import { expect, test, vi } from "vitest";
import { generateClientReport } from "@/lib/pdf-report.report";
import { completarClienteSnapshot } from "@/lib/relatorios";
import { calcularValoresPeriodo } from "@/lib/financeiro";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";

const { compartilhar, compartilharBlob } = vi.hoisted(() => ({ compartilhar: vi.fn(), compartilharBlob: vi.fn() }));
vi.mock("@/lib/arquivos", () => ({ obterArquivoDataUrl: vi.fn(async (ref: string | null) => ref?.startsWith("data:") ? ref : null) }));
vi.mock("@/lib/empresa", () => ({ ensureEmpresa: vi.fn(async () => ({})) }));
vi.mock("@/lib/pdf-report.utils", async (original) => ({
  ...await original<typeof import("@/lib/pdf-report.utils")>(),
  imageUrlToDataUrl: vi.fn(async () => ""),
  shareOrDownloadPdf: compartilhar,
  shareOrDownloadBlob: compartilharBlob,
}));

test("PDF do relatório mantém razão social e CNPJ recuperados sem dados adicionais", async () => {
  const snapshot: Cliente = { id: "cliente", nome: "SIMONETTO", cidade: null, cnpj: null,
    contato: null, telefone: null, ativo: true, observacoes: null, user_id: "user",
    created_at: "2026-12-01", updated_at: "2026-12-01" };
  const cliente = completarClienteSnapshot(snapshot, { ...snapshot,
    razao_social: "SIMONETTO LTDA", cnpj: "12.345.678/0001-90", logradouro: "Rua Um", numero: "92",
    cidade: "Mondai", uf: "SC", cep: "89893-000", email: "fiscal@example.com", telefone: "49999999999" });
  const financeiro = { ...calcularValoresPeriodo([], []), valorTrabalho: 200, totalGeral: 200 };
  await generateClientReport(cliente, [], [], [], "2026-12-01", "2026-12-01", financeiro, "", [], "RT-2026-TESTE");
  expect(compartilhar).toHaveBeenCalledOnce();
  const doc = compartilhar.mock.calls[0]?.[0] as import("jspdf").jsPDF | undefined;
  expect(doc).toBeDefined();
  if (!doc) throw new Error("PDF não gerado");
  const pdf = doc.output();
  expect(pdf).toContain("12.345.678/0001-90");
  expect(pdf).toContain("SIMONETTO LTDA");
  expect(pdf).not.toContain("Rua Um");
  expect(pdf).not.toContain("fiscal@example.com");
  expect(pdf).not.toContain("(49999999999) Tj");
  expect(pdf).toContain("RT-2026-TESTE");
  expect(financeiro.totalGeral).toBe(200);
});

test("PDF inclui cliente final e conversão das diárias em dólar", async () => {
  compartilhar.mockClear();
  const cliente = { id: "cliente", nome: "HOMAG", cnpj: null } as Cliente;
  const apontamento = { id: "dia", data: "2026-12-01", cliente_id: cliente.id, clientes: cliente,
    cliente_final: "Cliente no Panamá", diaria_tipo: "inteira", diaria_moeda: "USD", diaria_valor_usd: 45,
  } as ApontamentoComCliente;
  const financeiro = calcularValoresPeriodo([apontamento], [], { cotacaoUsd: 5.4321, cotacaoData: "2026-12-01" });
  await generateClientReport(cliente, [apontamento], [], [], "2026-12-01", "2026-12-01", financeiro,
    "", [], "RT-2026-USD", 0, { cotacaoUsd: 5.4321, cotacaoData: "2026-12-01" });
  const doc = compartilhar.mock.calls[0]?.[0] as import("jspdf").jsPDF | undefined;
  const pdf = doc?.output() ?? "";
  expect(pdf).toContain("Cliente final: Cliente no Panamá");
  expect(pdf).toContain("DIÁRIAS EM DÓLAR");
  expect(pdf).toContain("5,4321");
  expect(pdf).toContain("244,44");
});

test("PDF identifica a opção Diária no resumo e na conversão em dólar", async () => {
  compartilhar.mockClear();
  const cliente = { id: "cliente", nome: "HOMAG", cnpj: null } as Cliente;
  const apontamento = { id: "dia-diaria", data: "2026-12-01", cliente_id: cliente.id, clientes: cliente,
    diaria_tipo: "diaria", diaria_moeda: "USD", diaria_valor_usd: 45,
  } as ApontamentoComCliente;
  const financeiro = calcularValoresPeriodo([apontamento], [], { cotacaoUsd: 5, cotacaoData: "2026-12-01" });
  await generateClientReport(cliente, [apontamento], [], [], "2026-12-01", "2026-12-01", financeiro,
    "", [], "RT-2026-DIARIA", 0, { cotacaoUsd: 5, cotacaoData: "2026-12-01" });
  const doc = compartilhar.mock.calls[0]?.[0] as import("jspdf").jsPDF | undefined;
  const pdf = doc?.output() ?? "";
  expect(pdf).toContain("Diária");
  expect(pdf).toContain("225,00");
});

test("PDF resume diária e despesas em dólar com o mesmo total calculado", async () => {
  compartilhar.mockClear();
  const cliente = { id: "cliente", nome: "HOMAG", cnpj: null } as Cliente;
  const apontamento = { id: "dia-misto", data: "2026-12-01", cliente_id: cliente.id, clientes: cliente,
    diaria_tipo: "diaria", diaria_moeda: "USD", diaria_valor_usd: 45,
    despesas_moeda: "USD", pedagio: 10, outras_despesas: 5, outras_despesas_descricao: "Uber",
  } as ApontamentoComCliente;
  const financeiro = calcularValoresPeriodo([apontamento], [], { cotacaoUsd: 5.5, cotacaoData: "2026-12-01" });
  await generateClientReport(cliente, [apontamento], [], [], "2026-12-01", "2026-12-01", financeiro,
    "", [], "RT-2026-MISTO", 0, { cotacaoUsd: 5.5, cotacaoData: "2026-12-01" });
  const doc = compartilhar.mock.calls[0]?.[0] as import("jspdf").jsPDF | undefined;
  const pdf = doc?.output() ?? "";
  expect(pdf).toContain("VALORES EM DÓLAR");
  expect(pdf).toContain("Despesas \\(Pedágio, Uber\\)");
  expect(pdf).toContain("Subtotal");
  expect(pdf).toContain("330,00");
});

test("PDF continua disponível sem foto e sem comprovante Storage no cache", async () => {
  compartilhar.mockClear();
  compartilharBlob.mockClear();
  const cliente = { id: "cliente", nome: "CLIENTE", cnpj: null } as Cliente;
  await generateClientReport(cliente, [], [], [{ id: "peca", descricao: "Peça", codigo: null,
    unidade: "un", preco: 20, quantidade: 1, foto_data_url: "storage:arquivos/user/pecas/ausente.jpg" }],
    "2026-12-01", "2026-12-01", undefined, "", [{ id: "despesa", descricao: "Estacionamento", valor: 10,
      anexos: [{ tipo: "pdf", nome: "comprovante.pdf", conteudo: "storage:arquivos/user/comprovantes/ausente.pdf" }] }]);
  expect(compartilharBlob).toHaveBeenCalledOnce();
  expect((compartilharBlob.mock.calls[0]?.[0] as Blob).size).toBeGreaterThan(100);
});
