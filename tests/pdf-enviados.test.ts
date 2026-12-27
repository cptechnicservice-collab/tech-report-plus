import "fake-indexeddb/auto";
import { beforeEach, expect, test, vi } from "vitest";
const m = vi.hoisted(() => ({ from: vi.fn(), salvar: vi.fn(), inserir: vi.fn(), existentes: [] as unknown[], uid: "conta" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from } }));
vi.mock("@/lib/auth-session", () => ({ activeAppUserId: async () => m.uid }));
vi.mock("@/lib/arquivos", () => ({ salvarArquivo: m.salvar, hashArquivo: async () => "a".repeat(64) }));
import { lerPdfsPendentes } from "@/lib/offline.pdfs";
import { getOfflineQueueStatus } from "@/lib/offline.queue";
import { database } from "@/lib/offline.storage";
import { enviarPdfsPendentes, guardarPdfEnviado } from "@/lib/pdf-enviados";

const pdf = () => new Blob(["%PDF-1.7"]);
const internet = (onLine: boolean) => vi.stubGlobal("navigator", { onLine });
beforeEach(async () => {
  await (await database()).clear("cache"); vi.resetAllMocks(); m.existentes = []; m.uid = "conta";
  const consulta = { select: () => consulta, eq: () => consulta, limit: () => ({ abortSignal: async () => ({ data: m.existentes, error: null }) }), insert: (linha: unknown) => ({ abortSignal: async () => m.inserir(linha) }) };
  m.from.mockReturnValue(consulta); m.inserir.mockResolvedValue({ error: null }); m.salvar.mockResolvedValue("storage:arquivos/conta/relatorios-enviados/a.pdf");
});
test("PDF enviado fica no aparelho sem internet, conta como pendente e sobe uma única vez", async () => {
  internet(false); await guardarPdfEnviado(pdf(), { id: "r", numero_relatorio: "RT-1", total_geral: 10 });
  expect([(await getOfflineQueueStatus()).pending, m.inserir.mock.calls.length]).toEqual([1, 0]);
  internet(true); m.salvar.mockRejectedValueOnce(new Error("falhou"));
  await enviarPdfsPendentes(true);
  expect(await getOfflineQueueStatus()).toMatchObject({ pending: 1, failed: 1, attention: 0, firstError: "falhou" });
  await enviarPdfsPendentes(); expect(m.salvar).toHaveBeenCalledTimes(1);
  await enviarPdfsPendentes(true);
  expect(await lerPdfsPendentes()).toEqual([]);
  expect(m.inserir).toHaveBeenCalledWith(expect.objectContaining({ relatorio_id: "r", total_geral: 10, sha256: "a".repeat(64), origem: "compartilhado" }));
  m.existentes = [{ id: "x" }]; await guardarPdfEnviado(pdf(), { id: "r", total_geral: 10 });
  expect([(await lerPdfsPendentes()).length, m.inserir.mock.calls.length]).toEqual([0, 1]);
});
test("arquivo que já subiu não é enviado de novo quando só o registro falhou; dois PDFs ao mesmo tempo não se perdem", async () => {
  internet(true); m.inserir.mockResolvedValueOnce({ error: { code: "XX000", message: "indisponível" } });
  await guardarPdfEnviado(pdf(), { id: "r", total_geral: 10 }); await enviarPdfsPendentes(true);
  expect([m.salvar.mock.calls.length, m.inserir.mock.calls.length, await lerPdfsPendentes()]).toEqual([1, 2, []]);
  internet(false); await Promise.all(["a", "b"].map((id) => guardarPdfEnviado(pdf(), { id, total_geral: 1 }, "anexado")));
  expect((await lerPdfsPendentes()).map((item) => item.relatorioId).sort()).toEqual(["a", "b"]);
  await expect(guardarPdfEnviado(new Blob(["foto"]), { id: "r", total_geral: 1 })).rejects.toThrow("não é um PDF");
});
test("PDF lido enquanto a conta muda fica com a conta que o enviou", async () => {
  internet(false); const lento = { size: 8, arrayBuffer: async () => { m.uid = "outra"; return new TextEncoder().encode("%PDF-1.7").buffer; } } as unknown as Blob;
  await guardarPdfEnviado(lento, { id: "r", total_geral: 1 });
  expect([(await lerPdfsPendentes("conta")).length, (await lerPdfsPendentes()).length]).toEqual([1, 0]);
});
