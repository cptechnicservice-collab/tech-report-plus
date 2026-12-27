import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { abrirArquivoBackup, arquivosFaltando, conferirBackup, gerarBackup, lerBackup, restaurarBackup } from "@/lib/backup";
import { TABELAS } from "@/lib/registros";
import { listarLixeira, listarVersoesRelatorio, obterVersaoRelatorio, restaurarDaLixeira, restaurarVersaoRelatorio } from "@/lib/versoes";
import { clienteFalso, CONTA, criarBanco, entrar, OUTRA_CONTA } from "./helpers/pg-supabase";

const m = vi.hoisted(() => ({ db: null as unknown, uid: "", pendentes: 0, fila: new Set<string>(), upload: vi.fn(), listar: vi.fn(), foto: vi.fn(), recusar: "" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabela: string) => {
    const consulta = clienteFalso(() => m.db as PGlite).from(tabela);
    if (tabela === m.recusar) consulta.upsert = () => ({ ...consulta, then: (ok: (valor: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "conexão recusada" } }).then(ok) }) as typeof consulta;
    return consulta;
  },
  storage: { from: () => ({ upload: m.upload, list: m.listar }) },
} }));
vi.mock("@/lib/auth-session", () => ({ activeAppUserId: async () => m.uid }));
vi.mock("@/lib/arquivos", () => ({ obterArquivoDataUrl: m.foto, hashArquivo: async () => "a".repeat(64) }));
vi.mock("@/lib/offline.queue", () => ({
  pendingCount: async () => m.pendentes, isRecordPending: async (tabela: string, id: string) => m.fila.has(`${tabela}:${id}`),
  requireUserId: async () => m.uid, enqueue: vi.fn(), getQueueItems: async () => [],
}));

const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CLIENTE = id(1), PECA = id(2), APONT = id(3), ORC = id(4), REL = id(5);
const FOTO = `storage:arquivos/${CONTA}/pecas/a.jpg`;
let db: PGlite;
const sql = async (texto: string, params: unknown[] = []) => (await db.query<Record<string, unknown>>(texto, params)).rows;
const contar = async (tabela: string) => Number((await sql(`SELECT count(*) n FROM public.${tabela}`))[0]!["n"]);
/** Whole database content, to prove that nothing else changed. */
const retrato = async () => Object.fromEntries(await Promise.all(TABELAS.map(async (tabela) => [tabela, (await sql(`SELECT to_jsonb(r) l FROM public.${tabela} r ORDER BY id`)).map((row) => row["l"])])));

beforeEach(async () => {
  db = await criarBanco();
  m.db = db; m.uid = CONTA; m.pendentes = 0; m.fila.clear();
  m.upload.mockReset().mockResolvedValue({ error: null });
  m.listar.mockReset().mockResolvedValue({ data: [], error: null }); m.recusar = "";
  m.foto.mockReset().mockResolvedValue("data:image/jpeg;base64,YQ==");
  vi.stubGlobal("navigator", { onLine: true });
  const u = CONTA;
  await sql("INSERT INTO clientes(id,user_id,nome) VALUES($1,$2,'HOMAG')", [CLIENTE, u]);
  await sql("INSERT INTO pecas(id,user_id,descricao,preco,foto_data_url) VALUES($1,$2,'Correia',10.5,$3)", [PECA, u, FOTO]);
  await sql("INSERT INTO apontamentos(id,user_id,cliente_id,data,maquina_servico) VALUES($1,$2,$3,'2026-12-20','Seccionadora')", [APONT, u, CLIENTE]);
  await sql("INSERT INTO apontamento_pecas(id,user_id,apontamento_id,peca_id,descricao,quantidade,valor_unitario) VALUES($1,$2,$3,$4,'Correia',2,10.5),($5,$2,$3,null,'Parafuso',1,1)", [id(31), u, APONT, PECA, id(32)]);
  await sql("INSERT INTO orcamentos(id,user_id,cliente_id,numero,data,cliente_snapshot,total) VALUES($1,$2,$3,'ORC-1','2026-12-01','{\"nome\":\"HOMAG\"}',21)", [ORC, u, CLIENTE]);
  await sql("INSERT INTO orcamento_itens(id,user_id,orcamento_id,peca_id,tipo,nome,quantidade,valor_unitario) VALUES($1,$2,$3,$4,'produto','Correia',2,10.5)", [id(41), u, ORC, PECA]);
  await sql(`INSERT INTO relatorios_salvos(id,user_id,cliente_id,cliente_nome,inicio,fim,total_servicos,total_pecas,total_geral,numero_relatorio,cliente_snapshot,apontamentos_snapshot,valores_snapshot,pecas_snapshot,financeiro_snapshot)
    VALUES($1,$2,$3,'HOMAG','2026-12-08','2026-12-11',6570,0,6570,'RT-2026-TESTE','{"nome":"HOMAG"}','[]','[]','[]','{"totalGeral":6570}')`, [REL, u, CLIENTE]);
}, 30_000);
afterEach(async () => { vi.unstubAllGlobals(); await db.close(); });

test("lixeira: apontamento excluído volta igual, com as peças, e sai da lista", async () => {
  const antes = await retrato();
  await sql("DELETE FROM apontamentos WHERE id=$1", [APONT]);
  expect(await contar("apontamento_pecas")).toBe(0);
  const [item] = await listarLixeira();
  expect(item).toMatchObject({ tabela: "apontamentos", registroId: APONT, nome: "20/12/2026 · HOMAG · Seccionadora" });
  await restaurarDaLixeira(item!.versaoId);
  expect(await retrato()).toEqual(antes);
  expect(await listarLixeira()).toEqual([]);
});
test("lixeira: orçamento volta com os itens; peça apagada depois não impede", async () => {
  await sql("DELETE FROM orcamentos WHERE id=$1", [ORC]);
  await sql("DELETE FROM pecas WHERE id=$1", [PECA]);
  const itens = await listarLixeira();
  expect(itens.map((item) => item.nome)).toEqual(expect.arrayContaining(["Orçamento ORC-1 · HOMAG", "Correia"]));
  await restaurarDaLixeira(itens.find((item) => item.tabela === "orcamentos")!.versaoId);
  expect(await sql("SELECT nome,peca_id,quantidade::float q FROM orcamento_itens")).toEqual([{ nome: "Correia", peca_id: null, q: 2 }]);
});
test("lixeira: apontamento sem cliente explica o motivo e volta depois do cliente", async () => {
  await sql("DELETE FROM apontamentos"); await sql("DELETE FROM clientes");
  const lista = await listarLixeira();
  const de = (tabela: string) => lista.find((item) => item.tabela === tabela)!.versaoId;
  await expect(restaurarDaLixeira(de("apontamentos"))).rejects.toThrow("clientes");
  await restaurarDaLixeira(de("clientes"));
  await restaurarDaLixeira(de("apontamentos"));
  expect(await contar("apontamento_pecas")).toBe(2);
});
test("lixeira: número de orçamento já reutilizado não sobrescreve o novo", async () => {
  await sql("DELETE FROM orcamentos WHERE id=$1", [ORC]);
  await sql("INSERT INTO orcamentos(id,user_id,numero,data,cliente_snapshot,total) VALUES($1,$2,'ORC-1','2026-12-05','{}',99)", [id(49), CONTA]);
  await expect(restaurarDaLixeira((await listarLixeira())[0]!.versaoId)).rejects.toThrow("mesmo número");
  expect(await sql("SELECT total::float t FROM orcamentos")).toEqual([{ t: 99 }]);
});
test("lixeira: exclusão ainda na fila offline e outra conta são recusadas", async () => {
  await sql("DELETE FROM relatorios_salvos WHERE id=$1", [REL]);
  const [item] = await listarLixeira();
  expect(item).toMatchObject({ nome: "HOMAG · 08/12/2026 a 11/12/2026", valor: 6570 });
  m.fila.add(`relatorios_salvos:${REL}`);
  await expect(restaurarDaLixeira(item!.versaoId)).rejects.toThrow("sincronização");
  m.fila.clear(); m.uid = OUTRA_CONTA; await entrar(db, OUTRA_CONTA);
  expect(await listarLixeira()).toEqual([]);
  await expect(restaurarDaLixeira(item!.versaoId)).rejects.toMatchObject({ code: "PGRST116" });
});
test("versões: restaurar traz o conteúdo antigo e guarda o atual, então dá para desfazer", async () => {
  await sql("UPDATE relatorios_salvos SET total_servicos=7000,total_geral=7000,valor_recebido=7000,pagamento_status='pago',data_recebimento='2026-12-22',forma_pagamento='pix' WHERE id=$1", [REL]);
  const [versao] = await listarVersoesRelatorio(REL);
  expect(versao).toMatchObject({ totalGeral: 6570, valorRecebido: 0, inicio: "2026-12-08" });
  expect((await obterVersaoRelatorio(versao!.id)).numero_relatorio).toBe("RT-2026-TESTE");
  await restaurarVersaoRelatorio(versao!.id);
  expect(await sql("SELECT total_geral::float t,pagamento_status p,numero_relatorio n FROM relatorios_salvos")).toEqual([{ t: 6570, p: "pendente", n: "RT-2026-TESTE" }]);
  const depois = await listarVersoesRelatorio(REL);
  expect(depois.map((item) => item.totalGeral)).toEqual([7000, 6570]);
  await restaurarVersaoRelatorio(depois[0]!.id);
  expect(await sql("SELECT total_geral::float t,valor_recebido::float r,pagamento_status p FROM relatorios_salvos")).toEqual([{ t: 7000, r: 7000, p: "pago" }]);
});
test("backup: gerar, apagar tudo e restaurar devolve o banco idêntico, com as fotos", async () => {
  const antes = await retrato();
  const { arquivo, arquivos, ausentes } = await gerarBackup(true);
  expect({ arquivos, ausentes }).toEqual({ arquivos: 1, ausentes: 0 });
  for (const tabela of [...TABELAS].reverse()) await sql(`DELETE FROM ${tabela}`);
  const backup = lerBackup(await arquivo.text());
  const resultado = await restaurarBackup(backup, new Set(TABELAS));
  expect(resultado).toMatchObject({ arquivos: 1, falhas: [] });
  expect(await retrato()).toEqual(antes);
  expect(m.upload.mock.calls[0]?.[0]).toBe(`${CONTA}/pecas/a.jpg`);
});
test("backup: nunca altera o que existe nem devolve item retirado de orçamento existente", async () => {
  const backup = lerBackup(await (await gerarBackup(false)).arquivo.text());
  await sql("UPDATE pecas SET preco=99"); await sql("DELETE FROM orcamento_itens"); await sql("DELETE FROM apontamentos");
  const conferencia = await conferirBackup(backup);
  expect(conferencia.find((item) => item.tabela === "pecas")).toMatchObject({ diferentes: 1, ausentes: [] });
  await restaurarBackup(backup, new Set(TABELAS));
  expect(await sql("SELECT preco::float p FROM pecas")).toEqual([{ p: 99 }]);
  expect(await contar("orcamento_itens")).toBe(0);
  expect(await contar("apontamento_pecas")).toBe(2);
});
test("backup: respeita as tabelas desmarcadas", async () => {
  const backup = lerBackup(await (await gerarBackup(false)).arquivo.text());
  await sql("DELETE FROM apontamentos"); await sql("DELETE FROM relatorios_salvos");
  await restaurarBackup(backup, new Set(["relatorios_salvos"] as const));
  expect([await contar("relatorios_salvos"), await contar("apontamentos"), await contar("apontamento_pecas")]).toEqual([1, 0, 0]);
});
test("backup: recusa arquivo inválido, de outra conta, com fila pendente e sem internet", async () => {
  expect(() => lerBackup("x")).toThrow("válido");
  expect(() => lerBackup('{"a":1}')).toThrow("deste app");
  expect(() => lerBackup('{"clientes":[{"nome":"sem id"}]}')).toThrow("incompleto");
  await expect(conferirBackup(lerBackup(JSON.stringify({ clientes: [{ id: id(9), user_id: OUTRA_CONTA }] })))).rejects.toThrow("outra conta");
  m.pendentes = 1;
  await expect(gerarBackup(false)).rejects.toThrow("sincronização");
  vi.stubGlobal("navigator", { onLine: false });
  await expect(listarLixeira()).rejects.toThrow("internet");
});
test("backup: foto que falhou no envio pode ser recuperada depois, com o registro já restaurado", async () => {
  const backup = lerBackup(await (await gerarBackup(true)).arquivo.text());
  await sql("DELETE FROM orcamento_itens"); await sql("DELETE FROM apontamento_pecas"); await sql("DELETE FROM pecas");
  m.upload.mockResolvedValue({ error: { message: "sem conexão" } });
  const primeira = await restaurarBackup(backup, new Set(TABELAS));
  expect(primeira).toMatchObject({ restaurados: 1, arquivos: 0 }); expect(primeira.falhas[0]).toContain("tentar só o que falta");
  m.upload.mockReset().mockResolvedValue({ error: null });
  expect(await arquivosFaltando(backup)).toEqual([FOTO]);
  expect(await restaurarBackup(backup, new Set())).toMatchObject({ restaurados: 0, arquivos: 1, falhas: [] });
  // Once stored, nothing is uploaded again.
  m.listar.mockImplementation(async (pasta: string) => ({ data: pasta === CONTA ? [{ id: null, name: "pecas" }] : [{ id: "x", name: "a.jpg" }], error: null }));
  expect(await arquivosFaltando(backup)).toEqual([]);
});
test("backup: itens que faltaram num registro restaurado podem ser completados, só por escolha", async () => {
  const antes = await retrato();
  const backup = lerBackup(await (await gerarBackup(false)).arquivo.text());
  await sql("DELETE FROM apontamentos"); m.recusar = "apontamento_pecas";
  expect((await restaurarBackup(backup, new Set(TABELAS))).falhas).toHaveLength(2); m.recusar = "";
  await restaurarBackup(backup, new Set(TABELAS)); expect(await contar("apontamento_pecas")).toBe(0);
  expect((await conferirBackup(backup)).find((item) => item.tabela === "apontamento_pecas")).toMatchObject({ ausentes: [], nomesAvulsos: ["Correia", "Parafuso"] });
  expect(await restaurarBackup(backup, new Set(), undefined, { itensAvulsos: true })).toMatchObject({ restaurados: 2, falhas: [] });
  expect(await retrato()).toEqual(antes);
});
test("lixeira: registro que voltou sem os itens continua na lista até completar", async () => {
  const guardado = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: { getItem: (chave: string) => guardado.get(chave) ?? null, setItem: (chave: string, valor: string) => guardado.set(chave, valor) } });
  await sql("DELETE FROM apontamentos WHERE id=$1", [APONT]); m.recusar = "apontamento_pecas";
  const versao = (await listarLixeira())[0]!.versaoId;
  await expect(restaurarDaLixeira(versao)).rejects.toThrow("continua na Lixeira"); m.recusar = "";
  expect(await listarLixeira()).toMatchObject([{ versaoId: versao, incompleto: true }]);
  await restaurarDaLixeira(versao);
  expect([await contar("apontamento_pecas"), await listarLixeira()]).toEqual([2, []]);
});
test("backup protegido: leva o histórico, exige a senha, detecta alteração e não regrava versões", async () => {
  await sql("UPDATE relatorios_salvos SET total_geral=7000 WHERE id=$1", [REL]);
  const { arquivo, historico } = await gerarBackup(true, undefined, "seccionadora 2026");
  expect([historico, arquivo.name.endsWith(".cpbackup")]).toEqual([1, true]);
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  expect(new TextDecoder("latin1").decode(bytes)).not.toMatch(/HOMAG|clientes/);
  await expect(abrirArquivoBackup(arquivo)).rejects.toThrow("protegido");
  await expect(abrirArquivoBackup(arquivo, "outra senha")).rejects.toThrow("incorreta");
  bytes[bytes.length - 20]! ^= 1;
  await expect(abrirArquivoBackup(new Blob([bytes]), "seccionadora 2026")).rejects.toThrow("danificado");
  const backup = await abrirArquivoBackup(arquivo, "seccionadora 2026");
  expect(backup.historico[0]).toMatchObject({ registro_id: REL, operacao: "update", dados: { total_geral: 6570 } });
  await restaurarBackup(backup, new Set(TABELAS));
  expect(await contar("registros_versoes")).toBe(1);
  await expect(sql("UPDATE registros_versoes SET dados='{}'")).rejects.toThrow("permission denied");
  await expect(gerarBackup(false, undefined, "curta")).rejects.toThrow("8 caracteres");
});
test("PDF enviado: vai no backup, volta se faltar e não pode ser trocado nem apagado", async () => {
  const pdf = `storage:arquivos/${CONTA}/relatorios-enviados/a.pdf`;
  const gravar = (arquivo: string) => sql("INSERT INTO relatorios_enviados(id,user_id,relatorio_id,arquivo,sha256,total_geral) VALUES($1,$2,$3,$4,$5,6570)", [id(61), CONTA, REL, arquivo, "a".repeat(64)]);
  await expect(gravar(`storage:arquivos/${OUTRA_CONTA}/x.pdf`)).rejects.toThrow("check");
  await gravar(pdf);
  await expect(sql("UPDATE relatorios_enviados SET total_geral=1")).rejects.toThrow("permission denied");
  await expect(sql("DELETE FROM relatorios_enviados")).rejects.toThrow("permission denied");
  const backup = lerBackup(await (await gerarBackup(true)).arquivo.text());
  expect(backup.enviados).toHaveLength(1);
  await db.exec("RESET ROLE; DELETE FROM relatorios_enviados;"); await entrar(db, CONTA);
  expect(await arquivosFaltando(backup)).toContain(pdf);
  expect((await restaurarBackup(backup, new Set())).falhas).toEqual([]);
  expect(await sql("SELECT arquivo FROM relatorios_enviados")).toEqual([{ arquivo: pdf }]);
  await entrar(db, OUTRA_CONTA); expect(await contar("relatorios_enviados")).toBe(0);
});
test("backup: arquivo cortado ou com contagem diferente é recusado", async () => {
  const bruto = JSON.parse(await (await gerarBackup(false)).arquivo.text()); bruto.tabelas.pecas = [];
  expect(() => lerBackup(JSON.stringify(bruto))).toThrow("incompleto");
});
