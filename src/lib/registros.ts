import { supabase } from "@/integrations/supabase/client";
import { activeAppUserId } from "@/lib/auth-session";
import type { Entity } from "@/lib/offline.types";

/** Shared by the trash, report versions and backup screens. Inserts never overwrite. */
export type Linha = Record<string, unknown> & { id: string };

/** Parents first, so every insert finds the record it points to. */
export const TABELAS: readonly Entity[] = [
  "clientes", "pecas", "valores_vigencia", "dados_empresa", "orcamentos", "orcamento_itens",
  "apontamentos", "apontamento_pecas", "relatorios_salvos", "recebimentos_avulsos", "agendamentos", "lembretes",
];

export const ROTULO_TABELA: Record<Entity, string> = {
  clientes: "Clientes", pecas: "Peças", valores_vigencia: "Valores", dados_empresa: "Dados da empresa",
  orcamentos: "Orçamentos", orcamento_itens: "Itens de orçamento", apontamentos: "Apontamentos",
  apontamento_pecas: "Peças dos apontamentos", relatorios_salvos: "Relatórios salvos",
  recebimentos_avulsos: "Recebimentos avulsos", agendamentos: "Agenda", lembretes: "Lembretes",
};

/** Children belong to their parent: they only come back together with it. */
export const PAI: Partial<Record<Entity, { tabela: Entity; campo: string }>> = {
  orcamento_itens: { tabela: "orcamentos", campo: "orcamento_id" },
  apontamento_pecas: { tabela: "apontamentos", campo: "apontamento_id" },
};

const VINCULOS: Partial<Record<Entity, Array<{ campo: string; tabela: Entity; obrigatorio: boolean }>>> = {
  valores_vigencia: [{ campo: "cliente_id", tabela: "clientes", obrigatorio: true }],
  apontamentos: [{ campo: "cliente_id", tabela: "clientes", obrigatorio: true }],
  agendamentos: [{ campo: "cliente_id", tabela: "clientes", obrigatorio: true }],
  recebimentos_avulsos: [{ campo: "cliente_id", tabela: "clientes", obrigatorio: true }],
  orcamentos: [{ campo: "cliente_id", tabela: "clientes", obrigatorio: false }],
  relatorios_salvos: [
    { campo: "cliente_id", tabela: "clientes", obrigatorio: false },
    { campo: "source_orcamento_id", tabela: "orcamentos", obrigatorio: false },
  ],
  orcamento_itens: [
    { campo: "orcamento_id", tabela: "orcamentos", obrigatorio: true },
    { campo: "peca_id", tabela: "pecas", obrigatorio: false },
  ],
  apontamento_pecas: [
    { campo: "apontamento_id", tabela: "apontamentos", obrigatorio: true },
    { campo: "peca_id", tabela: "pecas", obrigatorio: false },
  ],
};

export const texto = (value: unknown) => (typeof value === "string" ? value : "");
const LOTE = 50;

export async function contaOnline(): Promise<string> {
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Conecte-se à internet para continuar.");
  const uid = await activeAppUserId();
  if (!uid) throw new Error("Entre novamente na sua conta.");
  return uid;
}

export async function lerTabela(tabela: Entity, uid: string, colunas = "*"): Promise<Linha[]> {
  const linhas: Linha[] = [];
  for (let de = 0; ; de += 200) {
    const { data, error } = await supabase.from(tabela).select(colunas).eq("user_id", uid).order("id").range(de, de + 199);
    if (error) throw error;
    const pagina = (data ?? []) as unknown as Linha[];
    linhas.push(...pagina);
    if (pagina.length < 200) return linhas;
  }
}

export async function idsExistentes(tabela: Entity, ids: string[]): Promise<Set<string>> {
  const unicos = [...new Set(ids)];
  const achados = new Set<string>();
  for (let i = 0; i < unicos.length; i += LOTE) {
    const { data, error } = await supabase.from(tabela).select("id").in("id", unicos.slice(i, i + LOTE));
    if (error) throw error;
    for (const linha of data ?? []) achados.add(linha.id);
  }
  return achados;
}

/** Clears optional links whose target is gone and separates rows that cannot exist without one. */
export async function ajustarVinculos(tabela: Entity, linhas: Linha[]) {
  let prontas = linhas.map((linha) => ({ ...linha }) as Linha);
  const semVinculo: Array<{ linha: Linha; falta: Entity }> = [];
  for (const { campo, tabela: alvo, obrigatorio } of VINCULOS[tabela] ?? []) {
    const existentes = await idsExistentes(alvo, prontas.map((linha) => texto(linha[campo])).filter(Boolean));
    prontas = prontas.filter((linha) => {
      const id = texto(linha[campo]);
      if (!id || existentes.has(id)) return true;
      if (!obrigatorio) { linha[campo] = null; return true; }
      semVinculo.push({ linha, falta: alvo });
      return false;
    });
  }
  return { prontas, semVinculo };
}

/** ON CONFLICT DO NOTHING: an existing record always wins over the restored one. */
async function inserirLote(tabela: Entity, linhas: Linha[]) {
  const { error } = await supabase.from(tabela).upsert(linhas as never, { onConflict: "id", ignoreDuplicates: true });
  return error;
}

export function motivoErro(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  if (code === "23505") return "já existe outro registro com o mesmo número";
  if (code === "23503") return "falta um registro ligado a ele";
  if (code === "42501") return "sem permissão nesta conta";
  return error && typeof error === "object" && "message" in error ? String(error.message) : "erro desconhecido";
}

export async function inserirAusentes(tabela: Entity, linhas: Linha[]) {
  const falhas: Array<{ linha: Linha; motivo: string }> = [];
  const { prontas, semVinculo } = await ajustarVinculos(tabela, linhas);
  for (const { linha, falta } of semVinculo) falhas.push({ linha, motivo: `não existe mais: ${ROTULO_TABELA[falta].toLowerCase()}` });
  for (let i = 0; i < prontas.length; i += LOTE) {
    const lote = prontas.slice(i, i + LOTE);
    if (!(await inserirLote(tabela, lote))) continue;
    // One bad row must not hold back the other rows of its batch.
    for (const linha of lote) {
      const error = await inserirLote(tabela, [linha]);
      if (error) falhas.push({ linha, motivo: motivoErro(error) });
    }
  }
  const gravados = await idsExistentes(tabela, prontas.map((linha) => linha.id));
  return { gravados, falhas };
}

const dataBR = (value: unknown) => texto(value).slice(0, 10).split("-").reverse().join("/");

export function nomeRegistro(tabela: Entity, linha: Record<string, unknown>, cliente?: string): string {
  const t = (campo: string) => texto(linha[campo]).trim();
  const partes: Record<Entity, string[]> = {
    clientes: [t("nome")],
    pecas: [t("descricao"), t("codigo")],
    valores_vigencia: [`Valores a partir de ${dataBR(linha["vigencia"])}`, cliente ?? ""],
    dados_empresa: [t("nome_fantasia")],
    orcamentos: [`Orçamento ${t("numero")}`, cliente ?? ""],
    orcamento_itens: [t("nome")],
    apontamentos: [dataBR(linha["data"]), cliente ?? "", t("maquina_servico")],
    apontamento_pecas: [t("descricao")],
    relatorios_salvos: [t("cliente_nome"), `${dataBR(linha["inicio"])} a ${dataBR(linha["fim"])}`],
    recebimentos_avulsos: [dataBR(linha["data_recebimento"]), cliente ?? ""],
    agendamentos: [dataBR(linha["data"]), cliente ?? ""],
    lembretes: [t("titulo")],
  };
  return partes[tabela].filter(Boolean).join(" · ") || ROTULO_TABELA[tabela];
}
