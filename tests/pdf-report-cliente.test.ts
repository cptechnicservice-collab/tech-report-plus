import { expect, test, vi } from "vitest";
import { generateClientReport } from "@/lib/pdf-report.report";
import { completarClienteSnapshot } from "@/lib/relatorios";
import { calcularValoresPeriodo } from "@/lib/financeiro";
import type { Cliente } from "@/lib/apontamentos";

const { compartilhar } = vi.hoisted(() => ({ compartilhar: vi.fn() }));
vi.mock("@/lib/empresa", () => ({ ensureEmpresa: vi.fn(async () => ({})) }));
vi.mock("@/lib/pdf-report.utils", async (original) => ({
  ...await original<typeof import("@/lib/pdf-report.utils")>(),
  imageUrlToDataUrl: vi.fn(async () => ""),
  shareOrDownloadPdf: compartilhar,
}));

test("PDF do relatório de orçamento recebe CNPJ e endereço recuperados sem gravar dados", async () => {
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
  expect(pdf).toContain("Rua Um, 92, Mondai / SC, CEP: 89893-000");
  expect(pdf).toContain("fiscal@example.com");
  expect(pdf).toContain("49999999999");
  expect(pdf).toContain("RT-2026-TESTE");
  expect(financeiro.totalGeral).toBe(200);
});