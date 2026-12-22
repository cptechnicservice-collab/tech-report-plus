import { expect, test, vi } from "vitest";
const m = vi.hoisted(() => ({ from: vi.fn(), cache: [] as unknown[], salvar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: m.from } }));
vi.mock("@/lib/auth-session", () => ({ activeAppUserId: async () => "conta" }));
vi.mock("@/lib/offline.cache", () => ({ readCached: async () => m.cache, writeCached: async (_c: string, v: unknown[]) => { m.cache = v; } }));
vi.mock("@/lib/arquivos", () => ({ salvarArquivo: m.salvar, hashArquivo: async () => "a".repeat(64) }));
import { enviarPdfsPendentes, guardarPdfEnviado } from "@/lib/pdf-enviados";

test("PDF enviado fica no aparelho sem internet e sobe uma única vez depois", async () => {
  const inserir = vi.fn(async () => ({ error: null })); let existentes: unknown[] = [];
  const consulta = { select: () => consulta, eq: () => consulta, limit: async () => ({ data: existentes, error: null }), insert: inserir };
  m.from.mockReturnValue(consulta); m.salvar.mockResolvedValue("storage:arquivos/conta/relatorios-enviados/a.pdf");
  vi.stubGlobal("navigator", { onLine: false });
  await guardarPdfEnviado(new Blob(["pdf"]), { id: "r", numero_relatorio: "RT-1", total_geral: 10 });
  expect([m.cache.length, inserir.mock.calls.length]).toEqual([1, 0]);
  vi.stubGlobal("navigator", { onLine: true }); m.salvar.mockRejectedValueOnce(new Error("falhou"));
  await enviarPdfsPendentes(); expect(m.cache).toHaveLength(1);
  await enviarPdfsPendentes();
  expect(m.cache).toEqual([]); expect(inserir).toHaveBeenCalledWith(expect.objectContaining({ relatorio_id: "r", total_geral: 10, sha256: "a".repeat(64) }));
  existentes = [{ id: "x" }]; await guardarPdfEnviado(new Blob(["pdf"]), { id: "r", total_geral: 10 });
  expect([m.cache.length, inserir.mock.calls.length]).toEqual([0, 1]);
});
