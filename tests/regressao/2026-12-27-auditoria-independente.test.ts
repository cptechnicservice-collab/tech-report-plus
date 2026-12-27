import "fake-indexeddb/auto";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clienteFalso, CONTA, criarBanco, entrar, OUTRA_CONTA } from "../helpers/pg-supabase";

const m = vi.hoisted(() => ({ db: null as unknown, uid: "", perder: 0 }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabela: string) => {
  const consulta = clienteFalso(() => m.db as PGlite).from(tabela);
  const executar = consulta.then;
  // Weak signal: the server writes, but the answer never reaches the device.
  consulta.then = (ok, erro) => new Promise((resolver) => executar(resolver)).then((resposta) => { if (m.perder > 0) { m.perder -= 1; throw new Error("Failed to fetch"); } return resposta; }).then(ok, erro);
  return consulta;
} } }));
vi.mock("@/lib/auth-session", () => ({ activeAppUserId: async () => m.uid }));
vi.mock("@/lib/arquivos", () => ({ salvarArquivo: async () => "storage:x", hashArquivo: async () => "a".repeat(64) }));
import { saveLembreteOffline } from "@/lib/lembretes";
import { mergeListCache } from "@/lib/list-cache";
import { readCached, writeCached } from "@/lib/offline.cache";
import { discardQueueItem, getOfflineQueueStatus, getQueueItems as fila, retryQueueItem } from "@/lib/offline.queue";
import { deleteApontamentoOffline, saveApontamentoOffline as salvar, saveApontamentoPecasOffline as salvarPecas, saveClienteOffline } from "@/lib/offline.records";
import { database } from "@/lib/offline.storage";
import { esquecerRevisoes } from "@/lib/offline.enviar";
import { syncOfflineQueue } from "@/lib/offline.sync";
import { mesmoConteudo } from "@/lib/offline.versao";
import { guardarPdfEnviado } from "@/lib/pdf-enviados";
import { adotarRascunhoAntigo, chaveRascunho, dataDoRascunho } from "@/lib/rascunhos";
import { limparAoSair, pendentesAoSair } from "@/lib/sair";
import { saveRecebimentoAvulsoOffline } from "@/lib/recebimentos-avulsos";

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [CLIENTE, APONT] = [id(1), id(3)];
let db: PGlite;
const sql = async (texto: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(texto, params)).rows;
const internet = (onLine: boolean) => vi.stubGlobal("navigator", { onLine });
const sincronizar = () => syncOfflineQueue({ force: true });
type Entrada = Parameters<typeof salvar>[0];
const apontamento = (fim: string, revisao?: string) => ({ id: APONT, data: "2026-12-20", cliente_id: CLIENTE, maquina_servico: "Seccionadora", trabalho_inicio: "08:00", trabalho_fim: fim, diaria_tipo: "nenhuma", sync_status: "pending", ...(revisao ? { updated_at: revisao } : {}) }) as Entrada;
const fim = async () => (await sql("SELECT trabalho_fim::text f FROM apontamentos WHERE id=$1", [APONT]))[0]?.["f"];
const revisao = async (tabela = "apontamentos", registro = APONT) => String((await sql(`SELECT to_jsonb(updated_at)#>>'{}' r FROM ${tabela} WHERE id=$1`, [registro]))[0]?.["r"]);
const outroAparelho = (hora: string) => sql("UPDATE apontamentos SET trabalho_fim=$2 WHERE id=$1", [APONT, hora]);
const peca = (n: number) => ({ id: id(n), apontamento_id: APONT, peca_id: null, descricao: `Peça ${n}`, codigo: "0007", unidade: "un", valor_unitario: 1, quantidade: 1, foto_data_url: null });

beforeEach(async () => {
  esquecerRevisoes(); db = await criarBanco(); m.db = db; m.uid = CONTA; m.perder = 0; internet(true);
  const local = await database(); await local.clear("queue"); await local.clear("cache");
  await sql("INSERT INTO clientes(id,user_id,nome) VALUES($1,$2,'HOMAG')", [CLIENTE, CONTA]);
}, 30_000);
afterEach(async () => { vi.unstubAllGlobals(); await db.close(); });

test("A1: sair da conta guarda o que não foi enviado; outra conta não vê e a mesma conta envia ao voltar", async () => {
  await saveClienteOffline({ id: CLIENTE, nome: "HOMAG", ativo: true, updated_at: await revisao("clientes", CLIENTE) } as Parameters<typeof saveClienteOffline>[0]);
  internet(false); await salvar(apontamento("10:00"));
  await guardarPdfEnviado(new Blob(["%PDF-1"]), { id: id(9), total_geral: 5 });
  expect(await pendentesAoSair()).toBe(2); await limparAoSair();
  expect(await readCached("clientes")).toBeUndefined();
  m.uid = OUTRA_CONTA; await entrar(db, OUTRA_CONTA); internet(true);
  await sincronizar();
  expect([await fila(), (await getOfflineQueueStatus()).pending, await readCached("apontamentos")]).toEqual([[], 0, undefined]);
  m.uid = CONTA; await entrar(db, CONTA);
  expect((await getOfflineQueueStatus()).pending).toBe(2);
  expect((await readCached<unknown[]>("apontamentos"))?.length).toBe(1);
  await sincronizar(); expect(await fim()).toBe("10:00:00");
});
test("A3: texto com zeros, espaço ou formato de hora é diferente; só colunas de hora e de número aceitam outra grafia", () => {
  for (const [a, b] of [["00123", "123"], ["0007", "7"], ["1e3", "1000"], ["08:00:00", "08:00"], ["12 ", "12"]]) expect(mesmoConteudo({ numero_serie: a }, { numero_serie: b })).toBe(false);
  expect(mesmoConteudo({ snap: [{ codigo: "007" }] }, { snap: [{ codigo: "7" }] })).toBe(false);
  expect(mesmoConteudo({ trabalho_fim: "10:00", km: 10.5, obs: "" }, { trabalho_fim: "10:00:00", km: "10.50", obs: null })).toBe(true);
});
test("A3: corrigir só os zeros do número de série sem internet chega ao servidor", async () => {
  await salvar({ ...apontamento("10:00"), numero_serie: "123" } as Entrada);
  internet(false); await salvar({ ...apontamento("10:00", await revisao()), numero_serie: "00123" } as Entrada);
  internet(true); await sincronizar();
  expect(await sql("SELECT numero_serie FROM apontamentos")).toEqual([{ numero_serie: "00123" }]);
});
test("A5: formulário aberto antes da alteração de outro aparelho não a sobrescreve", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  await outroAparelho("12:00");
  expect((await salvar(apontamento("11:00", aberta))).queued).toBe(true);
  expect(await fim()).toBe("12:00:00");
  const [item] = await fila();
  expect(item).toMatchObject({ base: aberta, conflito: { tipo: "alterado" }, attempts: 3 });
  await retryQueueItem(item!.queueId!); await sincronizar();
  expect([await fim(), await fila()]).toEqual(["11:00:00", []]);
});
test("A5: relógio do celular adiantado não esconde a alteração feita em outro aparelho", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  internet(false); await salvar(apontamento("11:00", aberta)); await outroAparelho("12:00");
  const [item] = await fila(); await (await database()).put("queue", { ...item!, createdAt: Date.now() + 86_400_000 });
  internet(true); await sincronizar();
  expect([await fim(), (await fila())[0]?.conflito?.tipo]).toEqual(["12:00:00", "alterado"]);
});
test("A5: salvar várias vezes na mesma tela, online e offline, não cria conflito falso", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  for (const hora of ["11:00", "12:00"]) expect((await salvar(apontamento(hora, aberta))).queued).toBe(false);
  internet(false); await salvar(apontamento("13:00", aberta)); await salvar(apontamento("14:00", aberta));
  internet(true); await sincronizar();
  expect((await salvar(apontamento("15:00", new Date().toISOString()))).queued).toBe(false);
  expect([await fim(), await fila()]).toEqual(["15:00:00", []]);
});
test("A5: sinal ruim que grava sem responder não duplica nem gera conflito", async () => {
  m.perder = 1; expect((await salvar(apontamento("10:00"))).queued).toBe(true);
  await sincronizar(); const aberta = await revisao();
  m.perder = 1; expect((await salvar(apontamento("11:00", aberta))).queued).toBe(true);
  await sincronizar();
  expect([await fim(), await fila()]).toEqual(["11:00:00", []]);
  // Without the answer, the user edits again: the version in the server is this device's own.
  m.perder = 1; await salvar(apontamento("12:00", aberta));
  internet(false); await salvar(apontamento("13:00", aberta)); internet(true);
  await sincronizar();
  expect([await fim(), await fila()]).toEqual(["13:00:00", []]);
});
test("A5: registro excluído em outro aparelho não volta sozinho; exclusão offline não apaga versão nova", async () => {
  await salvar(apontamento("10:00")); const aberta = await revisao();
  internet(false); await deleteApontamentoOffline(APONT); await outroAparelho("12:00");
  internet(true); await sincronizar();
  expect([await fim(), (await fila())[0]?.conflito?.tipo]).toEqual(["12:00:00", "alterado"]);
  await discardQueueItem((await fila())[0]!.queueId!);
  await sql("DELETE FROM apontamentos");
  expect((await salvar(apontamento("11:00", aberta))).queued).toBe(true);
  expect([await fim(), (await fila())[0]?.conflito?.tipo]).toEqual([undefined, "excluido"]);
});
test("A5: peças esperam o apontamento em conflito e saem junto se a versão deste aparelho for descartada", async () => {
  await salvar(apontamento("10:00")); await salvarPecas(APONT, [peca(31)]); const aberta = await revisao();
  await outroAparelho("12:00");
  await salvar(apontamento("11:00", aberta));
  expect((await salvarPecas(APONT, [peca(32)])).queued).toBe(true);
  await sincronizar();
  expect(await sql("SELECT descricao FROM apontamento_pecas")).toEqual([{ descricao: "Peça 31" }]);
  const conflito = (await fila()).find((item) => item.conflito)!;
  await discardQueueItem(conflito.queueId!);
  expect(await fila()).toEqual([]);
});
test("A5: recebimentos avulsos e lembretes também avisam sobre alteração em outro aparelho", async () => {
  const avulso = { id: id(7), cliente_id: CLIENTE, valor: 100, data_recebimento: "2026-12-20", forma_pagamento: "pix", observacao: null };
  const lembrete = { id: id(8), titulo: "Nota", data_prevista: null, concluido: false };
  expect([(await saveRecebimentoAvulsoOffline(avulso)).queued, (await saveLembreteOffline(lembrete)).queued]).toEqual([false, false]);
  const [ra, rl] = [await revisao("recebimentos_avulsos", id(7)), await revisao("lembretes", id(8))];
  await sql("UPDATE recebimentos_avulsos SET valor=300"); await sql("UPDATE lembretes SET titulo='Outro'");
  await saveRecebimentoAvulsoOffline({ ...avulso, valor: 200, updated_at: ra }); await saveLembreteOffline({ ...lembrete, concluido: true, updated_at: rl });
  expect((await fila()).map((item) => item.conflito?.tipo)).toEqual(["alterado", "alterado"]);
  expect([await sql("SELECT valor::int v FROM recebimentos_avulsos"), await sql("SELECT concluido FROM lembretes")]).toEqual([[{ v: 300 }], [{ concluido: false }]]);
});
test("P2: lista resumida nunca mistura totais novos com cópias de outra versão", async () => {
  await writeCached("relatorios-salvos", [{ id: "r", total: 1, snapshot: [1], updated_at: "2026-12-01T00:00:00+00:00" }]);
  const [linha] = await mergeListCache("relatorios-salvos", "relatorios_salvos", [{ id: "r", total: 2, updated_at: "2026-12-02T00:00:00+00:00" } as { id: string; updated_at: string }]);
  expect(linha).toEqual({ id: "r", total: 2, updated_at: "2026-12-02T00:00:00+00:00" });
  await writeCached("relatorios-salvos", [{ id: "r", total: 2, snapshot: [1], updated_at: "2026-12-02T00:00:00+00:00" }]);
  expect((await mergeListCache("relatorios-salvos", "relatorios_salvos", [linha!]))[0]).toMatchObject({ snapshot: [1] });
});
test("A6: rascunho pertence à conta; o antigo só é adotado quando identifica um registro", () => {
  const dados = new Map([[`cp-technic-draft:apontamento:${APONT}`, "antigo"], ["cp-technic-draft:apontamento:novo", "de quem?"]]);
  const guarda = { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => { dados.set(k, v); }, removeItem: (k: string) => { dados.delete(k); } };
  adotarRascunhoAntigo(guarda, CONTA, `apontamento:${APONT}`); adotarRascunhoAntigo(guarda, CONTA, "apontamento:novo");
  expect(guarda.getItem(chaveRascunho(CONTA, `apontamento:${APONT}`))).toBe("antigo");
  expect(guarda.getItem(chaveRascunho(OUTRA_CONTA, `apontamento:${APONT}`))).toBeNull();
  expect(guarda.getItem(chaveRascunho(CONTA, "apontamento:novo"))).toBeNull();
  expect([dataDoRascunho(undefined, "2026-12-23", "2026-12-20"), dataDoRascunho(2, "2026-12-23", "2026-12-20"), dataDoRascunho(undefined, "2026-12-23")]).toEqual(["2026-12-20", "2026-12-23", "2026-12-23"]);
});
test("A7: PDF enviado não pode ser trocado nem apagado; fotos continuam livres e visitante não lê tabelas", async () => {
  for (const pasta of ["relatorios-enviados", "pecas"]) await sql("INSERT INTO storage.objects(bucket_id,name) VALUES('arquivos',$1)", [`${CONTA}/${pasta}/a`]);
  await sql("UPDATE storage.objects SET name=name||'x'"); await sql("DELETE FROM storage.objects");
  expect(await sql("SELECT name FROM storage.objects")).toEqual([{ name: `${CONTA}/relatorios-enviados/a` }]);
  await db.exec("RESET ROLE; GRANT USAGE ON SCHEMA public TO anon; SET ROLE anon;");
  for (const tabela of ["relatorios_salvos", "recebimentos_avulsos", "pecas", "lembretes"]) await expect(sql(`SELECT 1 FROM ${tabela}`)).rejects.toThrow("permission denied");
});
