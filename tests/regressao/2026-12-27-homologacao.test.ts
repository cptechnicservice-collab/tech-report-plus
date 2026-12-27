import "fake-indexeddb/auto";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clienteFalso, CONTA, criarBanco } from "../helpers/pg-supabase";

const m = vi.hoisted(() => ({ db: null as unknown, uid: "", antes: 0, depois: 0, aoLer: null as null | (() => void), upload: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabela: string) => {
    const consulta = clienteFalso(() => m.db as PGlite).from(tabela); const executar = consulta.then;
    // `antes`: the request never reaches the server. `depois`: it is written, but the answer is lost.
    consulta.then = (ok, erro) => (async () => {
      if (m.antes > 0) { m.antes -= 1; throw new Error("Failed to fetch"); }
      const resposta = await new Promise((resolver) => executar(resolver)); m.aoLer?.();
      if (m.depois > 0) { m.depois -= 1; throw new Error("Failed to fetch"); }
      return resposta;
    })().then(ok as never, erro);
    return consulta;
  },
  storage: { from: () => ({ upload: m.upload, list: async () => ({ data: [], error: null }) }) },
} }));
vi.mock("@/lib/auth-session", () => ({ activeAppUserId: async () => m.uid }));
vi.mock("@/lib/arquivos", () => ({ hashArquivo: async (blob: Blob) => (await blob.text() === "certo" ? "a" : "b").repeat(64), obterArquivoDataUrl: async () => null, salvarArquivo: async () => "" }));
import { lerBackup, restaurarBackup } from "@/lib/backup";
import { mergeListCache } from "@/lib/list-cache";
import { readCached, writeCached } from "@/lib/offline.cache";
import { discardQueueItem, getQueueItems as fila, retryQueueItem } from "@/lib/offline.queue";
import { deleteApontamentoOffline, saveApontamentoOffline as salvar, saveApontamentoPecasOffline as salvarPecas, saveRelatorioOffline } from "@/lib/offline.records";
import { database } from "@/lib/offline.storage";
import { esquecerRevisoes } from "@/lib/offline.enviar";
import { syncOfflineQueue } from "@/lib/offline.sync";
import { fetchRelatorioSalvo, type RelatorioSalvo } from "@/lib/relatorios";
import { limparAoSair } from "@/lib/sair";

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [CLIENTE, APONT, PECA] = [id(1), id(3), id(31)];
let db: PGlite;
const sql = async (texto: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(texto, params)).rows;
const internet = (onLine: boolean) => vi.stubGlobal("navigator", { onLine });
const sincronizar = () => syncOfflineQueue({ force: true });
const pausa = () => new Promise((resolver) => setTimeout(resolver, 20));
const naFila = async (operacao: Record<string, unknown>) => { await (await database()).add("queue", { userId: CONTA, createdAt: Date.now(), ...operacao } as never); };
const apontamento = (fim: string, revisao?: string) => ({ id: APONT, data: "2026-12-20", cliente_id: CLIENTE, maquina_servico: "Seccionadora", trabalho_inicio: "08:00", trabalho_fim: fim, diaria_tipo: "nenhuma", sync_status: "pending", ...(revisao ? { updated_at: revisao } : {}) }) as Parameters<typeof salvar>[0];
const fim = async () => (await sql("SELECT trabalho_fim::text f FROM apontamentos"))[0]?.["f"];
const revisao = async () => String((await sql("SELECT to_jsonb(updated_at)#>>'{}' r FROM apontamentos"))[0]?.["r"]);
const outroAparelho = (hora: string) => sql("UPDATE apontamentos SET trabalho_fim=$1", [hora]);
const peca = { id: PECA, apontamento_id: APONT, peca_id: null, descricao: "Original", codigo: null, unidade: "un", valor_unitario: 1, quantidade: 1, foto_data_url: null };
const conflitos = async () => (await fila()).filter((item) => item.conflito).map((item) => item.conflito!.tipo);

beforeEach(async () => {
  esquecerRevisoes(); db = await criarBanco(); m.db = db; m.uid = CONTA; m.antes = 0; m.depois = 0; m.aoLer = null; internet(true); m.upload.mockReset().mockResolvedValue({ error: null });
  const local = await database(); await local.clear("queue"); await local.clear("cache");
  await sql("INSERT INTO clientes(id,user_id,nome) VALUES($1,$2,'HOMAG')", [CLIENTE, CONTA]);
}, 30_000);
afterEach(async () => { vi.unstubAllGlobals(); await db.close(); });

test("N1: exclusão antiga de peça, sem o apontamento anotado, espera o conflito e sai junto com ele", async () => {
  await salvar(apontamento("10:00")); await salvarPecas(APONT, [peca]); const aberta = await revisao();
  await outroAparelho("12:00"); await salvar(apontamento("11:00", aberta));
  await naFila({ entity: "apontamento_pecas", action: "delete", recordId: PECA });
  await sincronizar();
  expect([await sql("SELECT descricao FROM apontamento_pecas"), await conflitos()]).toEqual([[{ descricao: "Original" }], ["alterado"]]);
  await discardQueueItem((await fila()).find((item) => item.conflito)!.queueId!);
  expect(await fila()).toEqual([]);
});
test.each(["alterado", "excluido"])("N2: alteração antiga sem versão de origem, editada de novo, não passa por cima de registro %s", async (tipo) => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  internet(false); await naFila({ entity: "apontamentos", action: "upsert", recordId: APONT, payload: apontamento("11:00") }); await pausa();
  if (tipo === "alterado") await outroAparelho("12:00"); else await sql("DELETE FROM apontamentos");
  await pausa(); await salvar(apontamento("13:00", aberta)); await salvar(apontamento("14:00", aberta));
  internet(true); await sincronizar();
  expect([await fim(), await conflitos()]).toEqual([tipo === "alterado" ? "12:00:00" : undefined, [tipo]]);
});
test("N3: resposta perdida, nova edição e outra queda de sinal não criam conflito falso", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  m.depois = 1; await salvar(apontamento("11:00", aberta));
  internet(false); await salvar(apontamento("13:00", aberta)); internet(true);
  m.antes = 1; await sincronizar(); m.depois = 1; await sincronizar();
  internet(false); await salvar(apontamento("14:00", aberta)); internet(true);
  m.antes = 1; await sincronizar(); await sincronizar();
  expect([await fim(), await fila()]).toEqual(["14:00:00", []]);
});
test("N5: resposta ou sincronização de uma conta não termina em outra", async () => {
  const lista = mergeListCache("relatorios-salvos", "relatorios_salvos", [{ id: "r", user_id: CONTA } as { id: string }]); m.uid = "outra"; await lista;
  expect(await readCached("relatorios-salvos")).toBeUndefined();
  m.uid = CONTA; await salvar(apontamento("10:00")); const aberta = await revisao();
  internet(false); await salvar(apontamento("11:00", aberta)); internet(true);
  m.aoLer = () => { m.uid = "outra"; }; await sincronizar(); m.aoLer = null; m.uid = CONTA;
  expect([(await fila()).length, await conflitos()]).toEqual([1, []]);
  await sincronizar(); expect([await fim(), await fila()]).toEqual(["11:00:00", []]);
});
test("N6: sair com só um item de orçamento pendente mantém o orçamento no aparelho", async () => {
  await writeCached("orcamentos", [{ id: "o1", itens: [{ id: "i1" }] }, { id: "o2", itens: [] }]);
  await naFila({ entity: "orcamento_itens", action: "upsert", recordId: "i1", payload: { orcamento_id: "o1" } });
  await limparAoSair();
  expect(await readCached("orcamentos")).toEqual([{ id: "o1", itens: [{ id: "i1" }] }]);
});
test("N7: outra janela aberta na versão antiga recebe o aviso; a mesma tela continua salvando", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  await salvar(apontamento("11:00", aberta)); expect((await salvar(apontamento("12:00", aberta))).queued).toBe(false);
  vi.resetModules();
  const outraJanela = await import("@/lib/offline.records");
  expect((await outraJanela.saveApontamentoOffline(apontamento("13:00", aberta))).queued).toBe(true);
  expect([await fim(), await conflitos()]).toEqual(["12:00:00", ["alterado"]]);
});
test("N7: depois de sincronizar, a cópia do aparelho começa da versão do servidor", async () => {
  internet(false); await salvar(apontamento("10:00")); internet(true); await sincronizar();
  expect((await readCached<{ updated_at: string }[]>("apontamentos"))?.[0]?.updated_at).toBe(await revisao());
});
test("N10: PDF do backup que não é o original não sobe, e o local precisa ser a pasta protegida", async () => {
  const arquivo = (nome: string, pasta = "relatorios-enviados") => `storage:arquivos/${CONTA}/${pasta}/${nome}.pdf`;
  const enviado = (n: number, ref: string) => ({ id: id(n), user_id: CONTA, relatorio_id: id(60), arquivo: ref, sha256: "a".repeat(64), total_geral: 1 });
  const [certo, errado, fora] = [arquivo("a"), arquivo("b"), arquivo("c", "pecas")];
  const linha = { id: CLIENTE, user_id: CONTA, nome: "HOMAG", updated_at: "2026-12-27T00:00:00+00:00" };
  const backup = lerBackup(JSON.stringify({ app: "cp-technic-horas", formato: 2, pdfs_pendentes: 2, tabelas: { clientes: [linha] }, historico: [],
    enviados: [enviado(61, certo), { ...enviado(62, errado), relatorio_id: id(63) }, { ...enviado(64, fora), relatorio_id: id(65) }],
    arquivos: { [certo]: `data:application/pdf;base64,${btoa("certo")}`, [errado]: `data:application/pdf;base64,${btoa("trocado")}` } }));
  expect(backup.pdfsPendentes).toBe(2);
  const resultado = await restaurarBackup(backup, new Set());
  expect(m.upload.mock.calls.map(([caminho]) => caminho)).toEqual([certo.replace("storage:arquivos/", "")]);
  expect(resultado.falhas).toHaveLength(2);
  expect((await sql("SELECT arquivo FROM relatorios_enviados ORDER BY arquivo")).map((item) => item["arquivo"])).toEqual([certo, errado]);
});
test("P1: excluir com internet pergunta quando outro aparelho mudou o registro", async () => {
  await salvar(apontamento("10:00")); await outroAparelho("12:00");
  expect((await deleteApontamentoOffline(APONT)).queued).toBe(true);
  expect([await fim(), await conflitos()]).toEqual(["12:00:00", ["alterado"]]);
  await retryQueueItem((await fila())[0]!.queueId!); await sincronizar();
  expect([await fim(), await fila()]).toEqual([undefined, []]);
  await salvar(apontamento("10:00")); expect((await deleteApontamentoOffline(APONT)).queued).toBe(false); expect(await fim()).toBeUndefined();
});
test.each([3, 8])("F1: %s edições com queda de sinal depois de uma resposta perdida não criam conflito", async (vezes) => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  m.depois = 1; await salvar(apontamento("11:00", aberta));
  for (let i = 0; i < vezes; i += 1) { m.antes = 1; await salvar(apontamento(`${12 + i}:00`, aberta)); m.antes = 1; await sincronizar(); }
  await sincronizar();
  expect([await fim(), await fila()]).toEqual([`${11 + vezes}:00:00`, []]);
});
test("F2: salvar muitas vezes na mesma tela não cria conflito", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  for (let hora = 11; hora < 23; hora += 1) expect((await salvar(apontamento(`${hora}:00`, aberta))).queued).toBe(false);
  expect(await fim()).toBe("22:00:00");
});
test("F3: relatório com versão nova ainda não aberta mostra a cópia guardada sem internet, e salvar dela pergunta", async () => {
  const linha = { user_id: CONTA, cliente_id: CLIENTE, cliente_nome: "HOMAG", inicio: "2026-12-01", fim: "2026-12-01", cliente_snapshot: { id: CLIENTE, nome: "HOMAG" }, created_at: "2026-12-01T00:00:00+00:00" };
  await sql("INSERT INTO relatorios_salvos(id,user_id,cliente_id,cliente_nome,inicio,fim,cliente_snapshot,total_geral) VALUES($1,$2,$3,'HOMAG','2026-12-01','2026-12-01','{\"nome\":\"HOMAG\"}',200)", [id(60), CONTA, CLIENTE]);
  const completo = { ...linha, id: id(60), total_geral: 100, financeiro_snapshot: { totalGeral: 100 }, apontamentos_snapshot: [], valores_snapshot: [], pecas_snapshot: [], updated_at: "2026-12-01T00:00:00.000Z" };
  await writeCached("relatorios-salvos", [completo]);
  await mergeListCache("relatorios-salvos", "relatorios_salvos", [{ id: id(60), user_id: CONTA, total_geral: 200, updated_at: "2026-12-02T00:00:00+00:00" } as { id: string; updated_at: string }]);
  internet(false); m.antes = 9;
  const copia = await fetchRelatorioSalvo(id(60)); m.antes = 0;
  expect([copia.total_geral, copia.financeiro_snapshot.totalGeral]).toEqual([100, 100]);
  internet(true); expect((await saveRelatorioOffline({ ...copia, observacao_relatorio: "Editado" })).queued).toBe(true);
  expect([await conflitos(), (await sql("SELECT total_geral::int t FROM relatorios_salvos"))[0]]).toEqual([["alterado"], { t: 200 }]);
});
test("F4: fila da versão anterior passa para o formato novo sem acumular repetidos", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  internet(false); await salvar(apontamento("13:00", aberta)); internet(true);
  const [item] = await fila(); await (await database()).put("queue", { ...item!, tentado: apontamento("11:00") });
  for (let i = 0; i < 4; i += 1) { m.antes = 1; await sincronizar(); }
  const [depois] = await fila(); expect([depois?.tentados?.length, depois?.tentado]).toEqual([2, undefined]);
  await sincronizar(); expect([await fim(), await fila()]).toEqual(["13:00:00", []]);
});
test("R1: descartar o apontamento em conflito leva junto a exclusão antiga de peça; sem internet, espera", async () => {
  await salvar(apontamento("10:00")); await salvarPecas(APONT, [peca]); const aberta = await revisao();
  await outroAparelho("12:00"); await salvar(apontamento("11:00", aberta));
  await naFila({ entity: "apontamento_pecas", action: "delete", recordId: PECA });
  const conflito = (await fila()).find((item) => item.conflito)!.queueId!;
  internet(false); await expect(discardQueueItem(conflito)).rejects.toThrow("Conecte-se"); expect(await fila()).toHaveLength(2);
  internet(true); await discardQueueItem(conflito); await sincronizar();
  expect([await fila(), await sql("SELECT descricao FROM apontamento_pecas")]).toEqual([[], [{ descricao: "Original" }]]);
});
const relatorioFicticio = (total: number, revisao: string) => ({ id: id(60), user_id: CONTA, cliente_id: CLIENTE, cliente_nome: "HOMAG", inicio: "2026-12-01", fim: "2026-12-01", cliente_snapshot: { id: CLIENTE, nome: "HOMAG" }, created_at: "2026-12-01T00:00:00+00:00",
  total_geral: total, financeiro_snapshot: { totalGeral: total }, apontamentos_snapshot: [], valores_snapshot: [], pecas_snapshot: [], updated_at: revisao }) as unknown as RelatorioSalvo;
const totalNoServidor = async () => (await sql("SELECT total_geral::int t FROM relatorios_salvos"))[0]?.["t"];
const listar = async () => { const linhas = await sql("SELECT to_jsonb(r)-'financeiro_snapshot'-'apontamentos_snapshot'-'valores_snapshot'-'pecas_snapshot'-'cliente_snapshot' l FROM relatorios_salvos r"); return mergeListCache("relatorios-salvos", "relatorios_salvos", linhas.map((linha) => linha["l"] as { id: string; updated_at: string })); };
const abrirSemRede = async () => { internet(false); m.antes = 9; try { return await fetchRelatorioSalvo(id(60)); } finally { m.antes = 0; internet(true); } };
test("G1: cópia antiga nunca vira versão própria; salvar dela sempre pergunta", async () => {
  await saveRelatorioOffline(relatorioFicticio(100, "")); await saveRelatorioOffline(await fetchRelatorioSalvo(id(60))); const completo = await fetchRelatorioSalvo(id(60));
  await writeCached("relatorios-salvos", [{ ...completo, updated_at: "2026-12-01T00:00:00.000Z" }]); await listar();
  const copia = await abrirSemRede();
  expect((await saveRelatorioOffline(copia)).queued).toBe(false);
  const novo = await fetchRelatorioSalvo(id(60)); await saveRelatorioOffline({ ...novo, total_geral: 200 }); expect(await totalNoServidor()).toBe(200);
  expect((await saveRelatorioOffline({ ...copia, observacao_relatorio: "Editado" })).queued).toBe(true);
  expect([await totalNoServidor(), await conflitos()]).toEqual([200, ["alterado"]]);
});
test("G2: edição descartada não volta como cópia guardada; a última cópia confirmada continua", async () => {
  await saveRelatorioOffline(relatorioFicticio(200, "")); await writeCached("relatorios-salvos", [relatorioFicticio(100, "2026-12-01T00:00:00.000Z")]); await listar();
  const copia = await abrirSemRede();
  await saveRelatorioOffline({ ...copia, total_geral: 110, financeiro_snapshot: { ...copia.financeiro_snapshot, totalGeral: 110 } });
  await discardQueueItem((await fila())[0]!.queueId!); await listar();
  const depois = await abrirSemRede();
  expect([await totalNoServidor(), depois.total_geral, depois.financeiro_snapshot.totalGeral]).toEqual([200, 100, 100]);
});
test("G2: descartar uma alteração sem conflito também não mistura itens dela com o relatório do servidor", async () => {
  await saveRelatorioOffline(relatorioFicticio(200, "")); const aberto = await fetchRelatorioSalvo(id(60));
  internet(false); await saveRelatorioOffline({ ...aberto, total_geral: 110, financeiro_snapshot: { ...aberto.financeiro_snapshot, totalGeral: 110 } }); internet(true);
  await discardQueueItem((await fila())[0]!.queueId!); await listar();
  await expect(abrirSemRede()).rejects.toThrow();
  expect((await fetchRelatorioSalvo(id(60))).financeiro_snapshot.totalGeral).toBe(200);
});
test("F1: com foto grande, nenhum envio sem resposta é esquecido e a fila continua pequena", async () => {
  await saveRelatorioOffline(relatorioFicticio(1, "")); const aberto = await fetchRelatorioSalvo(id(60));
  const edicao = (total: number) => ({ ...aberto, total_geral: total, pecas_snapshot: [{ foto_data_url: "x".repeat(310_000) }] }) as unknown as RelatorioSalvo;
  m.antes = 1; await saveRelatorioOffline(edicao(2)); m.depois = 1; await saveRelatorioOffline(edicao(3));
  for (let total = 4; total < 12; total += 1) { m.antes = 1; await saveRelatorioOffline(edicao(total)); }
  expect(JSON.stringify((await fila())[0]?.tentados).length).toBeLessThan(100_000);
  await sincronizar(); expect([await totalNoServidor(), await fila()]).toEqual([11, []]);
});
