import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/** Minimal PostgREST double over a real in-memory PostgreSQL with the app's constraints, RLS and version triggers. */
export const CONTA = "10000000-0000-4000-8000-000000000001";
export const OUTRA_CONTA = "10000000-0000-4000-8000-000000000002";
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), "utf8");
type Filtro = { coluna: string; valores: unknown[]; negar?: boolean };
type Linha = Record<string, unknown>;

export async function criarBanco() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth, public TO authenticated;
    CREATE FUNCTION public.has_app_access() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;`);
  await db.exec(ler("./esquema-protecao.sql"));
  const { rows } = await db.query<{ t: string }>("SELECT tablename t FROM pg_tables WHERE schemaname='public'");
  for (const { t } of rows) await db.exec(`GRANT ALL ON public.${t} TO authenticated, anon; ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;
    CREATE POLICY dono ON public.${t} FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
    CREATE TRIGGER atualizado BEFORE UPDATE ON public.${t} FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();`);
  await db.exec(ler("../../drizzle/migrations/0041_registros_versoes.sql"));
  await db.exec(ler("../../drizzle/migrations/0042_relatorios_enviados.sql"));
  // Only the parts of the storage schema used by the policies of 0043.
  await db.exec(`CREATE SCHEMA storage; CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql AS $$ SELECT (string_to_array(name, '/'))[1:cardinality(string_to_array(name, '/')) - 1] $$;
    GRANT USAGE ON SCHEMA storage TO authenticated; GRANT ALL ON storage.objects TO authenticated; ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY proprio ON storage.objects FOR ALL TO authenticated USING ((storage.foldername(name))[1] = auth.uid()::text) WITH CHECK ((storage.foldername(name))[1] = auth.uid()::text);`);
  const migracao = ler("../../drizzle/migrations/0043_proteger_enviados.sql");
  // The reduced schema has no access tables: only the ones it knows lose the visitor permission here.
  const existentes = new Set(rows.map(({ t }) => t));
  await db.exec(migracao.replace(/REVOKE ALL ON ([^;]+) FROM anon;/, (_tudo, lista: string) => `REVOKE ALL ON ${lista.split(", ").filter((tabela) => existentes.has(tabela.replace("public.", ""))).join(", ")} FROM anon;`));
  await entrar(db, CONTA);
  return db;
}

export async function entrar(db: PGlite, uid: string) {
  await db.exec(`RESET ROLE; SELECT set_config('app.uid', '${uid}', false); SET ROLE authenticated;`);
}

const nome = (valor: string) => `"${valor.replaceAll('"', "")}"`;
/** Translates `alias:coluna->chave->>chave` into SQL, as PostgREST does. */
function coluna(texto: string) {
  if (texto === "*") return "to_jsonb(r)";
  const [alias, caminho] = texto.includes(":") ? texto.split(/:(.*)/s) as [string, string] : [texto, texto];
  const partes = caminho.split(/(->>|->)/);
  let sql = `r.${nome(partes[0]!)}`;
  for (let i = 1; i < partes.length; i += 2) sql += `${partes[i]}'${partes[i + 1]}'`;
  return `jsonb_build_object('${alias}', ${sql})`;
}

export function clienteFalso(banco: () => PGlite) {
  const executar = async (sql: string, params: unknown[]) => {
    try { return { data: (await banco().query<{ l: Linha }>(sql, params)).rows.map((row) => row.l), error: null }; }
    catch (error) { return { data: null, error: error as { code?: string; message: string } }; }
  };
  const from = (tabela: string) => {
    const filtros: Filtro[] = []; const ordens: string[] = [];
    let colunas = "*"; let limite = ""; let unico: "" | "um" | "talvez" = ""; let apagar = false; let mudancas: Linha | null = null; let chave = "id";
    let inserir: { linhas: Linha[]; ignorar: boolean; simples?: boolean } | null = null;
    const rodar = async () => {
      if (inserir) {
        const { linhas, ignorar, simples } = inserir;
        const campos = [...new Set(linhas.flatMap((linha) => Object.keys(linha)))];
        const lista = campos.map(nome).join(",");
        const conflito = ignorar ? "NOTHING" : `UPDATE SET ${campos.map((campo) => `${nome(campo)}=excluded.${nome(campo)}`).join(",")}`;
        return executar(`INSERT INTO public.${tabela}(${lista}) SELECT ${lista} FROM jsonb_populate_recordset(null::public.${tabela}, $1::jsonb) ${simples ? "" : `ON CONFLICT(${chave}) DO ${conflito}`} RETURNING to_jsonb(${tabela}) l`, [JSON.stringify(linhas)]);
      }
      const onde = filtros.map((filtro, i) => `${filtro.negar ? "NOT " : ""}r.${nome(filtro.coluna)}${filtro.coluna.endsWith("_at") ? " = ANY" : "::text = ANY"}($${i + 1}::${filtro.coluna.endsWith("_at") ? "timestamptz" : "text"}[])`).join(" AND ") || "true";
      const params = filtros.map((filtro) => filtro.valores.map(String));
      if (apagar) return executar(`DELETE FROM public.${tabela} r WHERE ${onde} RETURNING to_jsonb(r) l`, params);
      if (mudancas) {
        const campos = Object.keys(mudancas).filter((campo) => mudancas![campo] !== undefined);
        return executar(`UPDATE public.${tabela} r SET ${campos.map((campo) => `${nome(campo)}=n.${nome(campo)}`).join(",")} FROM jsonb_populate_record(null::public.${tabela}, $${params.length + 1}::jsonb) n WHERE ${onde} RETURNING to_jsonb(r) l`, [...params, JSON.stringify(mudancas)]);
      }
      const resposta = await executar(`SELECT ${colunas.split(",").map(coluna).join("||")} l FROM public.${tabela} r WHERE ${onde} ${ordens.length ? `ORDER BY ${ordens.join(",")}` : ""} ${limite}`, params);
      if (!unico || resposta.error) return resposta;
      if (unico === "talvez" && resposta.data?.length === 0) return { data: null, error: null };
      return resposta.data?.length === 1 ? { data: resposta.data[0], error: null } : { data: null, error: { code: "PGRST116", message: "Registro não encontrado" } };
    };
    const consulta = {
      select: (valor = "*") => { colunas = valor; return consulta; },
      eq: (campo: string, valor: unknown) => { filtros.push({ coluna: campo, valores: [valor] }); return consulta; },
      in: (campo: string, valores: unknown[]) => { filtros.push({ coluna: campo, valores }); return consulta; },
      order: (campo: string, opcoes?: { ascending?: boolean }) => { ordens.push(`r.${nome(campo)} ${opcoes?.ascending === false ? "DESC" : "ASC"}`); return consulta; },
      range: (de: number, ate: number) => { limite = `LIMIT ${ate - de + 1} OFFSET ${de}`; return consulta; },
      single: () => { unico = "um"; return consulta; },
      maybeSingle: () => { unico = "talvez"; return consulta; },
      limit: (quantos: number) => { limite = `LIMIT ${quantos}`; return consulta; },
      not: (campo: string, _operador: "in", lista: string) => { filtros.push({ coluna: campo, valores: lista.slice(1, -1).split(","), negar: true }); return consulta; },
      update: (linha: Linha) => { mudancas = linha; return consulta; },
      delete: () => { apagar = true; return consulta; },
      upsert: (linhas: Linha | Linha[], opcoes?: { ignoreDuplicates?: boolean; onConflict?: string }) => { chave = opcoes?.onConflict ?? "id"; inserir = { linhas: Array.isArray(linhas) ? linhas : [linhas], ignorar: opcoes?.ignoreDuplicates === true }; return consulta; },
      insert: (linhas: Linha | Linha[]) => { inserir = { linhas: Array.isArray(linhas) ? linhas : [linhas], ignorar: false, simples: true }; return consulta; },
      abortSignal: () => consulta,
      then: (ok: (valor: unknown) => unknown, falha?: (erro: unknown) => unknown) => rodar().then(ok, falha),
    };
    return consulta;
  };
  return { from };
}
