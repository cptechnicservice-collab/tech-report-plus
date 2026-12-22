import { supabase } from "@/integrations/supabase/client";
import { requireUserId } from "@/lib/offline.queue";

export const TABELAS_VERSIONADAS = [
  "relatorios_salvos",
  "apontamentos",
  "clientes",
  "valores_vigencia",
  "recebimentos_avulsos",
  "orcamentos",
  "pecas",
] as const;

export type TabelaVersionada = typeof TABELAS_VERSIONADAS[number];
export type DadosRegistro = { id: string; user_id?: string | null; [key: string]: unknown };
export type RegistroVersao = {
  id: string;
  user_id: string;
  tabela: TabelaVersionada;
  registro_id: string;
  operacao: "update" | "delete";
  dados: DadosRegistro & { _pecas?: DadosRegistro[]; _itens?: DadosRegistro[] };
  nome_exibicao?: string;
  created_at: string;
};

export type RestauracaoVersao = {
  dados: DadosRegistro;
  filhos: Array<{ tabela: "apontamento_pecas" | "orcamento_itens"; dados: DadosRegistro }>;
};

function exigirInternet() {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error("Conecte-se à internet para consultar ou restaurar versões.");
  }
}

export async function listarVersoesRelatorio(id: string): Promise<RegistroVersao[]> {
  exigirInternet();
  const { data, error } = await supabase
    .from("registros_versoes")
    .select("*")
    .eq("tabela", "relatorios_salvos")
    .eq("registro_id", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as RegistroVersao[];
}

export async function listarLixeira(): Promise<RegistroVersao[]> {
  exigirInternet();
  const { data, error } = await supabase
    .from("registros_versoes")
    .select("*")
    .eq("operacao", "delete")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  const recentes = new Map<string, RegistroVersao>();
  for (const versao of (data ?? []) as unknown as RegistroVersao[]) {
    const chave = `${versao.tabela}:${versao.registro_id}`;
    if (!recentes.has(chave)) recentes.set(chave, versao);
  }
  const resultado: RegistroVersao[] = [];
  for (const tabela of TABELAS_VERSIONADAS) {
    const versoes = [...recentes.values()].filter(item => item.tabela === tabela);
    if (versoes.length === 0) continue;
    const { data: existentes, error: erroExistentes } = await supabase
      .from(tabela)
      .select("id")
      .in("id", versoes.map(item => item.registro_id));
    if (erroExistentes) throw erroExistentes;
    const ids = new Set((existentes ?? []).map(item => item.id));
    resultado.push(...versoes.filter(item => !ids.has(item.registro_id)));
  }
  const clienteIds = [...new Set(resultado.map(item => item.dados["cliente_id"]).filter((id): id is string => typeof id === "string"))];
  const nomesClientes = new Map<string, string>();
  for (const versao of recentes.values()) {
    if (versao.tabela === "clientes" && typeof versao.dados["nome"] === "string") nomesClientes.set(versao.registro_id, versao.dados["nome"]);
  }
  if (clienteIds.length > 0) {
    const { data: clientes, error: erroClientes } = await supabase.from("clientes").select("id,nome").in("id", clienteIds);
    if (erroClientes) throw erroClientes;
    for (const cliente of clientes ?? []) nomesClientes.set(cliente.id, cliente.nome);
  }
  return resultado
    .map(item => {
      const clienteId = item.dados["cliente_id"];
      const nome = typeof clienteId === "string" ? nomesClientes.get(clienteId) : undefined;
      return nome ? { ...item, nome_exibicao: nome } : item;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
}

export function montarRestauracaoVersao(
  versao: RegistroVersao,
  opcoes: { usuarioId: string; sourceOrcamentoExiste?: boolean; pecaIdsExistentes?: Set<string> },
): RestauracaoVersao {
  const { _pecas = [], _itens = [], ...originais } = versao.dados;
  const dados: DadosRegistro = { ...originais, user_id: opcoes.usuarioId };
  if (versao.tabela === "relatorios_salvos" && dados["source_orcamento_id"] && opcoes.sourceOrcamentoExiste === false) {
    dados["source_orcamento_id"] = null;
  }
  const tabelaFilhos: "apontamento_pecas" | "orcamento_itens" | null = versao.tabela === "apontamentos" ? "apontamento_pecas" : versao.tabela === "orcamentos" ? "orcamento_itens" : null;
  const originaisFilhos = versao.tabela === "apontamentos" ? _pecas : _itens;
  const filhos = tabelaFilhos
    ? originaisFilhos.map(item => {
        const dadosFilho: DadosRegistro = { ...item, user_id: opcoes.usuarioId };
        const pecaId = dadosFilho["peca_id"];
        if (typeof pecaId === "string" && opcoes.pecaIdsExistentes && !opcoes.pecaIdsExistentes.has(pecaId)) dadosFilho["peca_id"] = null;
        return { tabela: tabelaFilhos, dados: dadosFilho };
      })
    : [];
  return { dados, filhos };
}

async function existe(tabela: "orcamentos" | "pecas", id: string) {
  const { data, error } = await supabase.from(tabela).select("id").eq("id", id).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function restaurarRegistro(versao: RegistroVersao): Promise<void> {
  exigirInternet();
  const usuarioId = await requireUserId();
  const sourceId = versao.dados["source_orcamento_id"];
  const sourceOrcamentoExiste = versao.tabela !== "relatorios_salvos" || typeof sourceId !== "string"
    ? undefined
    : await existe("orcamentos", sourceId);
  const filhos = [...(versao.dados._pecas ?? []), ...(versao.dados._itens ?? [])];
  const pecaIds = [...new Set(filhos.map(item => item["peca_id"]).filter((id): id is string => typeof id === "string"))];
  const pecaIdsExistentes = new Set<string>();
  for (const id of pecaIds) if (await existe("pecas", id)) pecaIdsExistentes.add(id);
  const restauracao = montarRestauracaoVersao(versao, {
    usuarioId,
    ...(sourceOrcamentoExiste === undefined ? {} : { sourceOrcamentoExiste }),
    pecaIdsExistentes,
  });
  const { error } = await supabase.from(versao.tabela).upsert(restauracao.dados as never, { onConflict: "id" });
  if (error) throw error;
  for (const filho of restauracao.filhos) {
    const { error: erroFilho } = await supabase.from(filho.tabela).upsert(filho.dados as never, { onConflict: "id" });
    if (erroFilho) throw erroFilho;
  }
}

export const NOMES_TABELAS: Record<TabelaVersionada, string> = {
  relatorios_salvos: "Relatório",
  apontamentos: "Apontamento",
  clientes: "Cliente",
  valores_vigencia: "Tabela de valores",
  recebimentos_avulsos: "Recebimento avulso",
  orcamentos: "Orçamento",
  pecas: "Peça",
};

export function nomeDoRegistro(versao: RegistroVersao): string {
  const dados = versao.dados;
  const clientes = dados["clientes"];
  const clienteAninhado = clientes && typeof clientes === "object" && "nome" in clientes ? String(clientes.nome) : "";
  const nome = dados["cliente_nome"] ?? dados["nome"] ?? dados["descricao"] ?? dados["titulo"] ?? clienteAninhado ?? dados["numero_relatorio"] ?? dados["numero"];
  return String(nome || versao.nome_exibicao || "Registro");
}

export function valorDoRegistro(versao: RegistroVersao): number | null {
  for (const chave of ["total_geral", "total", "valor", "preco"]) {
    const valor = Number(versao.dados[chave]);
    if (Number.isFinite(valor) && versao.dados[chave] != null) return valor;
  }
  return null;
}
