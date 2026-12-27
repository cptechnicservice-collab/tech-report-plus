import "fake-indexeddb/auto";
import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clienteFalso, CONTA, criarBanco } from "../helpers/pg-supabase";

const m = vi.hoisted(() => ({ db: null as unknown, falha: null as null | ((tabela: string) => void | Promise<void>) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (tabela: string) => {
  const consulta = clienteFalso(() => m.db as PGlite).from(tabela);
  const executar = consulta.then;
  consulta.then = (ok, erro) => (async () => { await m.falha?.(tabela); return new Promise((resolver) => executar(resolver)); })().then(ok, erro);
  return consulta;
} } }));
vi.mock("@/lib/auth-session", () => ({ activeAppUserId: async () => CONTA }));
import { deleteApontamentoOffline, saveClienteOffline, saveApontamentoOffline, saveApontamentoPecasOffline, saveOrcamentoOffline } from "@/lib/offline.records";
import { discardQueueItem, enqueue, getOfflineQueueStatus, getQueueItems, retryQueueItem } from "@/lib/offline.queue";
import { database } from "@/lib/offline.storage";
import { esquecerRevisoes } from "@/lib/offline.enviar";
import { syncOfflineQueue } from "@/lib/offline.sync";
import { mesmoConteudo } from "@/lib/offline.versao";

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [CLIENTE, APONT] = [id(1), id(3)];
let db: PGlite;
const sql = async (texto: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(texto, params)).rows;
const internet = (onLine: boolean) => vi.stubGlobal("navigator", { onLine });
const apontamento = (fim: string) => ({ id: APONT, data: "2026-12-20", cliente_id: CLIENTE, maquina_servico: "Seccionadora", trabalho_inicio: "08:00", trabalho_fim: fim, diaria_tipo: "nenhuma", sync_status: "pending" }) as Parameters<typeof saveApontamentoOffline>[0];
const fimNoServidor = async () => (await sql("SELECT trabalho_fim::text f FROM apontamentos WHERE id=$1", [APONT]))[0]?.["f"];
const peca = (n: number) => ({ id: id(n), apontamento_id: APONT, peca_id: null, descricao: `Peça ${n}`, codigo: null, unidade: "un", valor_unitario: 1, quantidade: 1, foto_data_url: null });
const pausa = () => new Promise((resolver) => setTimeout(resolver, 15));

beforeEach(async () => {
  esquecerRevisoes(); db = await criarBanco(); m.db = db; m.falha = null; internet(true);
  const fila = await database(); await fila.clear("queue"); await fila.clear("cache");
  await sql("INSERT INTO clientes(id,user_id,nome) VALUES($1,$2,'HOMAG')", [CLIENTE, CONTA]);
}, 30_000);
afterEach(async () => { vi.unstubAllGlobals(); await db.close(); });

test("correção online para 12:00 não volta para 10:00 quando a fila antiga sincroniza", async () => {
  internet(false); await saveApontamentoOffline(apontamento("10:00"));
  internet(true); expect((await saveApontamentoOffline(apontamento("12:00"))).queued).toBe(false);
  expect(await getQueueItems()).toEqual([]);
  await syncOfflineQueue({ force: true });
  expect(await fimNoServidor()).toBe("12:00:00");
});
test("app fechado antes de limpar a fila: a versão mais nova fica e o usuário escolhe", async () => {
  internet(false); await saveApontamentoOffline(apontamento("10:00")); await pausa();
  // The direct save reached the server, but this device kept the old queued change.
  await sql("INSERT INTO apontamentos(id,user_id,cliente_id,data,trabalho_inicio,trabalho_fim) VALUES($1,$2,$3,'2026-12-20','08:00','12:00')", [APONT, CONTA, CLIENTE]);
  internet(true); await syncOfflineQueue({ force: true }); await syncOfflineQueue({ force: true });
  expect(await fimNoServidor()).toBe("12:00:00");
  const [item] = await getQueueItems();
  expect(item).toMatchObject({ conflito: { tipo: "alterado" } });
  expect((await getOfflineQueueStatus()).attention).toBe(1);
  await retryQueueItem(item!.queueId!); await syncOfflineQueue({ force: true });
  expect(await fimNoServidor()).toBe("10:00:00");
  expect((await sql("SELECT dados->>'trabalho_fim' f FROM registros_versoes"))[0]).toEqual({ f: "12:00:00" });
  expect(await getQueueItems()).toEqual([]);
});
test("manter a versão do servidor descarta só a alteração antiga", async () => {
  internet(false); await saveApontamentoOffline(apontamento("10:00")); await pausa();
  await sql("INSERT INTO apontamentos(id,user_id,cliente_id,data,trabalho_inicio,trabalho_fim) VALUES($1,$2,$3,'2026-12-20','08:00','12:00')", [APONT, CONTA, CLIENTE]);
  internet(true); await syncOfflineQueue();
  await discardQueueItem((await getQueueItems())[0]!.queueId!); await syncOfflineQueue();
  expect([await fimNoServidor(), await getQueueItems()]).toEqual(["12:00:00", []]);
});
test("salvar durante um envio lento espera a vez e termina com o valor novo", async () => {
  internet(false); await saveApontamentoOffline(apontamento("10:00"));
  internet(true);
  let soltar = () => {}; const preso = new Promise<void>((resolver) => { soltar = resolver; }); let primeira = true;
  m.falha = async () => { if (primeira) { primeira = false; await preso; } };
  const envio = syncOfflineQueue({ force: true }); await pausa();
  const novo = saveApontamentoOffline(apontamento("12:00")); await pausa(); soltar();
  await Promise.all([envio, novo]); await syncOfflineQueue({ force: true });
  expect([await fimNoServidor(), await getQueueItems()]).toEqual(["12:00:00", []]);
});
test("edição offline feita depois da versão do servidor é enviada; resposta perdida não vira conflito", async () => {
  await saveApontamentoOffline(apontamento("09:00")); await pausa();
  internet(false); await saveApontamentoOffline(apontamento("10:00")); await pausa();
  internet(true);
  let chamadas = 0; m.falha = () => { chamadas += 1; if (chamadas === 1) throw new TypeError("Failed to fetch"); };
  await syncOfflineQueue({ force: true });
  expect((await getQueueItems())[0]).toMatchObject({ recordId: APONT }); m.falha = null;
  await sql("UPDATE apontamentos SET trabalho_fim='10:00', maquina_servico='Seccionadora' WHERE id=$1", [APONT]);
  await syncOfflineQueue({ force: true });
  expect([await fimNoServidor(), await getQueueItems()]).toEqual(["10:00:00", []]);
});
test("registro excluído depois da alteração offline não ressuscita; excluir online limpa a fila e as peças", async () => {
  await saveApontamentoOffline(apontamento("09:00"));
  internet(false); await saveApontamentoOffline(apontamento("10:00")); await pausa();
  await sql("DELETE FROM apontamentos");
  internet(true); await syncOfflineQueue({ force: true });
  expect(await fimNoServidor()).toBeUndefined();
  expect((await getQueueItems())[0]).toMatchObject({ conflito: { tipo: "excluido" } });
  internet(false); await saveApontamentoPecasOffline(APONT, [peca(31)]); internet(true);
  await discardQueueItem((await getQueueItems()).find((item) => item.conflito)!.queueId!);
  expect(await getQueueItems()).toEqual([]);
  internet(false); await saveApontamentoPecasOffline(APONT, [peca(31)]);
  internet(true); await deleteApontamentoOffline(APONT);
  expect(await getQueueItems()).toEqual([]);
});
test("troca na fila é atômica: interrupção no meio mantém a operação anterior", async () => {
  const op = (fim: string) => ({ entity: "apontamentos" as const, action: "upsert" as const, recordId: APONT, payload: { id: APONT, trabalho_fim: fim }, userId: CONTA });
  await enqueue(op("10:00"));
  // The app stops exactly between removing the old change and storing the new one.
  const add = vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(() => { throw new Error("interrompido"); });
  await expect(enqueue(op("11:00"))).rejects.toThrow("interrompido"); add.mockRestore();
  expect((await getQueueItems()).map((item) => item.payload?.["trabalho_fim"])).toEqual(["10:00"]);
  // The second write of the same transaction cannot be stored (functions are not cloneable).
  await expect(enqueue([op("12:00"), { ...op("x"), recordId: id(9), payload: { erro: () => 1 } }])).rejects.toThrow();
  expect((await getQueueItems()).map((item) => item.payload?.["trabalho_fim"])).toEqual(["10:00"]);
  await enqueue(op("12:00"));
  expect((await getQueueItems()).map((item) => item.payload?.["trabalho_fim"])).toEqual(["12:00"]);
});
test("orçamento: falha ao gravar os itens novos não apaga os itens que já existiam", async () => {
  const item = (n: number, tipo = "produto") => ({ id: id(n), orcamento_id: id(4), peca_id: null, tipo, nome: `Item ${n}`, codigo: null, quantidade: 1, unidade: "un", valor_unitario: 5, foto_data_url: null, ordem: 0 });
  const orcamento = (itens: unknown[]) => ({ id: id(4), numero: "0001-26", cliente_id: CLIENTE, cliente_snapshot: { nome: "HOMAG" }, data: "2026-12-20", validade_dias: 30, desconto_tipo: "valor", desconto_valor: 0, formas_pagamento: [], condicoes_pagamento: null, observacoes: null, status: "rascunho", total_produtos: 5, total_servicos: 0, subtotal: 5, total: 5, itens }) as unknown as Parameters<typeof saveOrcamentoOffline>[0];
  await sql("ALTER TABLE orcamentos ADD COLUMN IF NOT EXISTS condicoes_pagamento text, ADD COLUMN IF NOT EXISTS observacoes text").catch(async () => { await db.exec("RESET ROLE; ALTER TABLE orcamentos ADD COLUMN condicoes_pagamento text, ADD COLUMN observacoes text; SET ROLE authenticated;"); });
  await saveOrcamentoOffline(orcamento([item(41), item(42)]));
  m.falha = (tabela) => { if (tabela === "orcamento_itens") throw new Error("recusado"); };
  await expect(saveOrcamentoOffline(orcamento([item(43)]))).rejects.toThrow("recusado"); m.falha = null;
  expect(await sql("SELECT nome FROM orcamento_itens ORDER BY nome")).toEqual([{ nome: "Item 41" }, { nome: "Item 42" }]);
  await saveOrcamentoOffline(orcamento([item(42), item(43)]));
  expect(await sql("SELECT nome FROM orcamento_itens ORDER BY nome")).toEqual([{ nome: "Item 42" }, { nome: "Item 43" }]);
});
test("cliente novo ainda na fila: apontamento e peças salvos online esperam a vez em vez de falhar", async () => {
  internet(false); await saveClienteOffline({ id: id(2), nome: "NOVO", ativo: true } as Parameters<typeof saveClienteOffline>[0]);
  internet(true);
  expect((await saveApontamentoOffline({ ...apontamento("10:00"), cliente_id: id(2) })).queued).toBe(true);
  expect((await saveApontamentoPecasOffline(APONT, [peca(31)])).queued).toBe(true);
  await syncOfflineQueue({ force: true });
  expect([await fimNoServidor(), (await sql("SELECT descricao FROM apontamento_pecas")).length, await getQueueItems()]).toEqual(["10:00:00", 1, []]);
});
test("compara valores do app e do banco sem falsas diferenças", () => {
  expect(mesmoConteudo({ trabalho_fim: "10:00", km: 10.5, obs: "", x: undefined, l: [{ b: 1, a: 2 }], updated_at: "1" }, { trabalho_fim: "10:00:00", km: "10.50", obs: null, l: [{ a: 2, b: 1 }], updated_at: "2" })).toBe(true);
  expect(mesmoConteudo({ trabalho_fim: "10:00" }, { trabalho_fim: "12:00:00" })).toBe(false);
});
