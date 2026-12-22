import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { montarRestauracaoVersao, type RegistroVersao } from "@/lib/versoes";

const migration = readFileSync(new URL("../../drizzle/migrations/0041_registros_versoes.sql", import.meta.url), "utf8");
const owner = "10000000-0000-0000-0000-000000000001";
const other = "10000000-0000-0000-0000-000000000002";
const apontamentoId = "20000000-0000-0000-0000-000000000001";
const pecaId = "30000000-0000-0000-0000-000000000001";
let db: PGlite;

async function asUser(userId: string) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [userId]);
  await db.exec("SET ROLE authenticated");
}

async function versoes() {
  return (await db.query<RegistroVersao>("SELECT * FROM public.registros_versoes ORDER BY created_at, id")).rows;
}

describe("proteção automática de versões e exclusões", () => {
  beforeEach(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      CREATE FUNCTION public.has_app_access() RETURNS boolean LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '') IS NOT NULL $$;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      GRANT EXECUTE ON FUNCTION public.has_app_access() TO authenticated;
      CREATE TABLE public.clientes(id uuid PRIMARY KEY, user_id uuid, nome text, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.valores_vigencia(id uuid PRIMARY KEY, user_id uuid, nome text, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.recebimentos_avulsos(id uuid PRIMARY KEY, user_id uuid, nome text, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.pecas(id uuid PRIMARY KEY, user_id uuid, descricao text, preco numeric, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.orcamentos(id uuid PRIMARY KEY, user_id uuid, cliente_nome text, total numeric, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.relatorios_salvos(id uuid PRIMARY KEY, user_id uuid, cliente_nome text, total_geral numeric, source_orcamento_id uuid, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.apontamentos(id uuid PRIMARY KEY, user_id uuid, cliente_nome text, data date, total_geral numeric, updated_at timestamptz DEFAULT now(), sync_status text, synced_at timestamptz, alertas_confirmados jsonb DEFAULT '[]');
      CREATE TABLE public.apontamento_pecas(id uuid PRIMARY KEY, user_id uuid, apontamento_id uuid REFERENCES public.apontamentos(id) ON DELETE CASCADE, peca_id uuid, descricao text, quantidade numeric, valor_unitario numeric, updated_at timestamptz DEFAULT now());
      CREATE TABLE public.orcamento_itens(id uuid PRIMARY KEY, user_id uuid, orcamento_id uuid REFERENCES public.orcamentos(id) ON DELETE CASCADE, peca_id uuid, nome text, quantidade numeric, valor_unitario numeric, updated_at timestamptz DEFAULT now());
    `);
    await db.exec(migration);
    await db.exec(`GRANT SELECT, DELETE ON public.apontamentos, public.apontamento_pecas TO authenticated;`);
  }, 20_000);

  afterEach(async () => { await db.close(); });

  it("guarda update relevante, mas ignora somente campos técnicos e confirmações", async () => {
    await db.query("INSERT INTO public.clientes(id,user_id,nome) VALUES ($1,$2,'ANTES')", [apontamentoId, owner]);
    await db.query("UPDATE public.clientes SET nome='DEPOIS' WHERE id=$1", [apontamentoId]);
    expect(await versoes()).toHaveLength(1);
    expect((await versoes())[0]?.dados).toMatchObject({ id: apontamentoId, nome: "ANTES" });

    await db.query("UPDATE public.clientes SET updated_at=now(), sync_status='ok', synced_at=now(), alertas_confirmados='[\"a\"]' WHERE id=$1", [apontamentoId]);
    expect(await versoes()).toHaveLength(1);
  });

  it("delete de apontamento guarda peças e a restauração devolve tudo igual", async () => {
    await db.query("INSERT INTO public.apontamentos(id,user_id,cliente_nome,data,total_geral) VALUES ($1,$2,'CLIENTE','2026-12-22',123.45)", [apontamentoId, owner]);
    await db.query("INSERT INTO public.apontamento_pecas(id,user_id,apontamento_id,peca_id,descricao,quantidade,valor_unitario) VALUES ($1,$2,$3,$4,'PEÇA',2,10.50)", [pecaId, owner, apontamentoId, pecaId]);
    const antes = (await db.query<{ dados: Record<string, unknown> }>("SELECT to_jsonb(a) AS dados FROM public.apontamentos a WHERE id=$1", [apontamentoId])).rows[0]?.dados;
    const pecasAntes = (await db.query<{ dados: Record<string, unknown> }>("SELECT to_jsonb(p) AS dados FROM public.apontamento_pecas p WHERE apontamento_id=$1", [apontamentoId])).rows.map(row => row.dados);

    await asUser(owner);
    await db.query("DELETE FROM public.apontamentos WHERE id=$1", [apontamentoId]);
    await db.exec("RESET ROLE");
    const versao = (await versoes()).find(item => item.operacao === "delete");
    expect(versao?.dados).toMatchObject({ id: apontamentoId, _pecas: [expect.objectContaining({ id: pecaId })] });

    const restauracao = montarRestauracaoVersao(versao!, { usuarioId: owner, pecaIdsExistentes: new Set([pecaId]) });
    await db.query("INSERT INTO public.apontamentos SELECT * FROM jsonb_populate_record(null::public.apontamentos,$1::jsonb)", [JSON.stringify(restauracao.dados)]);
    for (const filho of restauracao.filhos) {
      await db.query("INSERT INTO public.apontamento_pecas SELECT * FROM jsonb_populate_record(null::public.apontamento_pecas,$1::jsonb)", [JSON.stringify(filho.dados)]);
    }
    const depois = (await db.query<{ dados: Record<string, unknown> }>("SELECT to_jsonb(a) AS dados FROM public.apontamentos a WHERE id=$1", [apontamentoId])).rows[0]?.dados;
    const pecasDepois = (await db.query<{ dados: Record<string, unknown> }>("SELECT to_jsonb(p) AS dados FROM public.apontamento_pecas p WHERE apontamento_id=$1", [apontamentoId])).rows.map(row => row.dados);
    expect(depois).toEqual(antes);
    expect(pecasDepois).toEqual(pecasAntes);
  });

  it("outro usuário não lê versões e authenticated não pode inserir, alterar nem apagar", async () => {
    await db.query("INSERT INTO public.clientes(id,user_id,nome) VALUES ($1,$2,'DONO'),($3,$4,'OUTRO')", [apontamentoId, owner, pecaId, other]);
    await db.query("UPDATE public.clientes SET nome='MUDOU' WHERE id=$1", [apontamentoId]);
    await db.query("UPDATE public.clientes SET nome='MUDOU' WHERE id=$1", [pecaId]);
    await asUser(other);
    expect(await versoes()).toHaveLength(1);
    expect((await versoes())[0]?.user_id).toBe(other);
    const id = (await versoes())[0]!.id;
    await expect(db.query("INSERT INTO public.registros_versoes(user_id,tabela,registro_id,operacao,dados) VALUES ($1,'clientes',$2,'delete','{}')", [other, pecaId])).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("UPDATE public.registros_versoes SET dados='{}' WHERE id=$1", [id])).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("DELETE FROM public.registros_versoes WHERE id=$1", [id])).rejects.toMatchObject({ code: "42501" });
  });

  it("o delete nunca é bloqueado pela proteção", async () => {
    await db.query("INSERT INTO public.apontamentos(id,user_id,cliente_nome,data) VALUES ($1,$2,'CLIENTE','2026-12-22')", [apontamentoId, owner]);
    await asUser(owner);
    await expect(db.query("DELETE FROM public.apontamentos WHERE id=$1", [apontamentoId])).resolves.toBeDefined();
    await db.exec("RESET ROLE");
    expect((await db.query("SELECT COUNT(*)::int AS total FROM public.apontamentos")).rows[0]).toEqual({ total: 0 });
    expect(await versoes()).toHaveLength(1);
  });
});
