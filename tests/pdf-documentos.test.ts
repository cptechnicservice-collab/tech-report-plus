import { beforeEach, expect, test, vi } from "vitest";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";
import { calcularValoresPeriodo } from "@/lib/financeiro";
import { normalizarOpcoes, opcoesDisponiveis, OPCOES_PADRAO } from "@/lib/pdf-opcoes";
import { telefoneBr } from "@/lib/pdf-kit";
import { abrirPrevia, registrarPrevia } from "@/lib/pdf-previa";
import { generatePaymentReceipt } from "@/lib/pdf-report.documents";
import { generateClientReport } from "@/lib/pdf-report.report";

const m = vi.hoisted(() => ({ share: vi.fn() }));
vi.mock("@/lib/arquivos", () => ({ obterArquivoDataUrl: async () => null }));
vi.mock("@/lib/empresa", () => ({ ensureEmpresa: async () => ({ telefone: "54999999999", email: "contato@exemplo.com", contato: "Técnico" }) }));
vi.mock("@/lib/pdf-report.utils", async (original) => ({ ...await original<typeof import("@/lib/pdf-report.utils")>(), imageUrlToDataUrl: async () => "", fallbackLogo: async () => "", shareOrDownloadPdf: m.share, shareOrDownloadBlob: m.share }));

const cliente = { id: "c", nome: "CLIENTE", cnpj: null } as Cliente;
const dia = (n: number, extra: object = {}) => ({ id: `d${n}`, data: `2026-12-${String(n).padStart(2, "0")}`, cliente_id: "c", clientes: cliente, diaria_tipo: "nenhuma", trabalho_inicio: "08:00", trabalho_fim: "12:00", ...extra }) as ApontamentoComCliente;
const texto = () => String((m.share.mock.calls.at(-1)?.[0] as import("jspdf").jsPDF).output());
const gerar = (lista: ApontamentoComCliente[], obs = "") => generateClientReport(cliente, lista, [], [], "2026-12-01", "2026-12-31", calcularValoresPeriodo(lista, []), obs, [], "RT-1");
beforeEach(() => { m.share.mockClear(); vi.unstubAllGlobals(); });

test("máquina, série e cliente final saem no dia certo; observação só quando escolhida", async () => {
  const lista = [dia(1, { maquina_servico: "SAWTEQ B-400", numero_serie: "0-241", observacoes: "nota interna", cliente_final: "FINAL A" }), dia(2, { maquina_servico: "EDGETEQ S-500" })];
  await gerar(lista);
  expect(texto()).toContain("SAWTEQ B-400"); expect(texto()).toContain("rie 0-241"); expect(texto()).toContain("EDGETEQ S-500"); expect(texto()).toContain("Cliente final: FINAL A");
  expect(texto()).not.toContain("nota interna");
  const guardado = new Map<string, string>(); vi.stubGlobal("window", { localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v) } });
  const extras = m.share.mock.calls.at(-1)?.[3] as import("@/lib/pdf-previa").ExtrasPrevia;
  expect(extras.opcoes?.map((item) => item.id)).toEqual(["maquina", "serie", "observacoes", "extenso"]);
  await extras.refazer?.({ observacoes: true, maquina: false });
  await gerar(lista); expect(texto()).toContain("nota interna"); expect(texto()).not.toContain("SAWTEQ B-400");
});
test("máquina igual em todos os dias aparece uma vez; relatório longo repete o cabeçalho e mantém o total", async () => {
  await gerar([dia(1, { maquina_servico: "SAWTEQ B-400" }), dia(2, { maquina_servico: "SAWTEQ B-400" })]);
  expect(texto().split("SAWTEQ B-400")).toHaveLength(2);
  await gerar(Array.from({ length: 31 }, (_, i) => dia(i + 1, { maquina_servico: `Máquina ${i} ${"ajuste ".repeat(30)}` })));
  const doc = m.share.mock.calls.at(-1)?.[0] as import("jspdf").jsPDF;
  expect(doc.getNumberOfPages()).toBeGreaterThan(2); expect(texto()).toContain(`de ${doc.getNumberOfPages()}`); expect(texto()).toContain("124h00");
});
test("nenhum caractere fora da fonte padrão do PDF e dados de contato vindos do cadastro", async () => {
  await gerar([dia(1, { cliente_final: "A" }), dia(2, { cliente_final: "B" })]);
  expect(texto()).toContain("contato@exemplo.com"); expect(texto()).toContain("99999-9999"); expect(texto()).not.toMatch(/\u0021\u0092|→/);
  await generatePaymentReceipt({ cliente, inicio: "2026-12-01", fim: "2026-12-02", valorRecebido: 1500.5, formaPagamento: "Pix", dataRecebimento: "2026-12-20" });
  expect(texto()).toContain("quinhentos reais e cinquenta"); expect(texto()).toContain("1.500,50");
  expect(telefoneBr("5554999999999")).toBe("+55 (54) 99999-9999"); expect(telefoneBr(null)).toBe("");
});
test("opções inválidas voltam ao padrão e só aparece o que o relatório tem", () => {
  expect(normalizarOpcoes({ maquina: "x", serie: false })).toEqual({ ...OPCOES_PADRAO, serie: false });
  expect(opcoesDisponiveis(OPCOES_PADRAO, [dia(1)], false, true).map((item) => item.id)).toEqual(["comprovantes", "extenso"]);
});
test("prévia recebe o arquivo; sem tela aberta, o PDF segue para compartilhar", () => {
  const pedido = { arquivo: new File(["x"], "a.pdf", { type: "application/pdf" }), titulo: "A" };
  expect(abrirPrevia(pedido)).toBe(false);
  const abrir = vi.fn(); const sair = registrarPrevia(abrir);
  expect(abrirPrevia(pedido)).toBe(true); expect(abrir).toHaveBeenCalledWith(pedido); sair(); expect(abrirPrevia(pedido)).toBe(false);
});
