import { supabase } from "@/integrations/supabase/client";
import { isRecordPending } from "@/lib/offline.queue";
import { saveRelatorioOffline } from "@/lib/offline.records";
import type { Entity } from "@/lib/offline.types";
import { normalizeRelatorio, type RelatorioSalvo } from "@/lib/relatorios";
import { ajustarVinculos, contaOnline, idsExistentes, inserirAusentes, nomeRegistro, texto, type Linha } from "@/lib/registros";

export type ItemLixeira = { versaoId: string; tabela: Entity; registroId: string; nome: string; valor: number | null; excluidoEm: string; incompleto?: boolean };

/** Records that came back without all their items stay in the trash until a new try completes them. */
const incompletas = {
  chave: (uid: string) => `cp-restauracao-incompleta:${uid}`,
  ler(uid: string): string[] { try { const lista: unknown = JSON.parse(window.localStorage.getItem(this.chave(uid)) ?? "[]"); return Array.isArray(lista) ? lista.filter((id): id is string => typeof id === "string") : []; } catch { return []; } },
  marcar(uid: string, versaoId: string, falta: boolean) {
    try { window.localStorage.setItem(this.chave(uid), JSON.stringify([...this.ler(uid).filter((id) => id !== versaoId), ...(falta ? [versaoId] : [])])); } catch { /* The error message still tells what to do. */ }
  },
};
export type VersaoRelatorio = { id: string; guardadaEm: string; inicio: string; fim: string; totalGeral: number; valorRecebido: number };

const campo = (nome: string) => `${nome}:dados->>${nome}`;
/** Only short fields: `dados` may hold photos and whole reports. */
const COLUNAS_LIXEIRA = ["id", "tabela", "registro_id", "created_at", ...["nome", "descricao", "codigo", "numero", "data", "inicio", "fim", "vigencia", "cliente_nome", "maquina_servico", "data_recebimento", "cliente_id", "total_geral", "total", "valor"].map(campo), "cliente_orcamento:dados->cliente_snapshot->>nome"].join(",");
const COLUNAS_VERSAO = ["id", "created_at", "inicio", "fim", "total_geral", "valor_recebido"].map((nome) => (nome === "id" || nome === "created_at" ? nome : campo(nome))).join(",");

async function paginar(colunas: string, uid: string, operacao: "update" | "delete", registroId?: string): Promise<Linha[]> {
  const linhas: Linha[] = [];
  for (let de = 0; ; de += 200) {
    let consulta = supabase.from("registros_versoes").select(colunas).eq("user_id", uid).eq("operacao", operacao);
    if (registroId) consulta = consulta.eq("tabela", "relatorios_salvos").eq("registro_id", registroId);
    const { data, error } = await consulta.order("created_at", { ascending: false }).order("id").range(de, de + 199);
    if (error) throw error;
    const pagina = (data ?? []) as unknown as Linha[];
    linhas.push(...pagina);
    if (pagina.length < 200) return linhas;
  }
}

async function lerVersao(versaoId: string) {
  const uid = await contaOnline();
  const { data, error } = await supabase.from("registros_versoes").select("*").eq("user_id", uid).eq("id", versaoId).single();
  if (error) throw error;
  return { tabela: data.tabela as Entity, registroId: data.registro_id, dados: data.dados as unknown as Linha };
}

/** Latest deletion of each record that is still absent today. */
export async function listarLixeira(): Promise<ItemLixeira[]> {
  const uid = await contaOnline();
  const recentes = new Map<string, Linha>();
  for (const linha of await paginar(COLUNAS_LIXEIRA, uid, "delete")) {
    const chave = `${texto(linha["tabela"])}:${texto(linha["registro_id"])}`;
    if (!recentes.has(chave)) recentes.set(chave, linha);
  }
  const linhas = [...recentes.values()];
  const presentes = new Set<string>();
  for (const tabela of new Set(linhas.map((linha) => linha["tabela"] as Entity))) {
    const ids = linhas.filter((linha) => linha["tabela"] === tabela).map((linha) => texto(linha["registro_id"]));
    for (const id of await idsExistentes(tabela, ids)) presentes.add(`${tabela}:${id}`);
  }
  const clientes = new Map<string, string>();
  const idsClientes = [...new Set(linhas.map((linha) => texto(linha["cliente_id"])).filter(Boolean))];
  for (let i = 0; i < idsClientes.length; i += 50) {
    const { data, error } = await supabase.from("clientes").select("id,nome").in("id", idsClientes.slice(i, i + 50));
    if (error) throw error;
    for (const cliente of data ?? []) clientes.set(cliente.id, cliente.nome);
  }
  const faltam = new Set(incompletas.ler(uid));
  return linhas
    .filter((linha) => faltam.has(linha.id) || !presentes.has(`${texto(linha["tabela"])}:${texto(linha["registro_id"])}`))
    .map((linha) => {
      const tabela = linha["tabela"] as Entity;
      const valor = linha["total_geral"] ?? linha["total"] ?? linha["valor"];
      return {
        versaoId: linha.id, tabela, registroId: texto(linha["registro_id"]), excluidoEm: texto(linha["created_at"]),
        nome: nomeRegistro(tabela, linha, clientes.get(texto(linha["cliente_id"])) ?? texto(linha["cliente_orcamento"])),
        valor: valor == null ? null : Number(valor),
        ...(faltam.has(linha.id) ? { incompleto: true } : {}),
      };
    });
}

/** Safe to repeat: existing rows are kept, so a second try only completes what is missing. */
export async function restaurarDaLixeira(versaoId: string) {
  const { tabela, registroId, dados } = await lerVersao(versaoId);
  if (await isRecordPending(tabela, registroId)) throw new Error("Há uma alteração deste registro esperando sincronização. Sincronize e tente de novo.");
  const { _pecas, _itens, ...linha } = dados;
  const principal = await inserirAusentes(tabela, [linha as Linha]);
  const falha = principal.falhas[0];
  if (falha) throw new Error(`Não foi possível restaurar: ${falha.motivo}.`);
  const filhos = (Array.isArray(_pecas) ? _pecas : Array.isArray(_itens) ? _itens : []) as Linha[];
  if (filhos.length > 0) {
    const uid = await contaOnline();
    incompletas.marcar(uid, versaoId, true);
    const alvo = tabela === "apontamentos" ? "apontamento_pecas" : "orcamento_itens";
    let resultado = await inserirAusentes(alvo, filhos);
    if (resultado.gravados.size < filhos.length) resultado = await inserirAusentes(alvo, filhos);
    if (resultado.gravados.size < filhos.length)
      throw new Error("O registro voltou, mas faltaram itens dele. Ele continua na Lixeira: toque em Restaurar de novo para completar.");
    incompletas.marcar(uid, versaoId, false);
  }
  return tabela;
}

export async function listarVersoesRelatorio(relatorioId: string): Promise<VersaoRelatorio[]> {
  const uid = await contaOnline();
  return (await paginar(COLUNAS_VERSAO, uid, "update", relatorioId)).map((linha) => ({
    id: linha.id, guardadaEm: texto(linha["created_at"]), inicio: texto(linha["inicio"]), fim: texto(linha["fim"]),
    totalGeral: Number(linha["total_geral"] ?? 0), valorRecebido: Number(linha["valor_recebido"] ?? 0),
  }));
}

export async function obterVersaoRelatorio(versaoId: string): Promise<RelatorioSalvo> {
  const { tabela, dados } = await lerVersao(versaoId);
  if (tabela !== "relatorios_salvos") throw new Error("Esta versão não é de um relatório.");
  return normalizeRelatorio(dados as unknown as RelatorioSalvo);
}

/** The database trigger stores the current report before it is replaced, so this can be undone. */
export async function restaurarVersaoRelatorio(versaoId: string) {
  const versao = await obterVersaoRelatorio(versaoId);
  if (await isRecordPending("relatorios_salvos", versao.id)) throw new Error("Há uma alteração deste relatório esperando sincronização. Sincronize e tente de novo.");
  const { prontas } = await ajustarVinculos("relatorios_salvos", [versao as unknown as Linha]);
  // The choice is explicit, so it starts from what is in the server now, not from the old version's own revision.
  const { data: atual, error } = await supabase.from("relatorios_salvos").select("updated_at").eq("id", versao.id).maybeSingle();
  if (error) throw error;
  return saveRelatorioOffline({ ...(prontas[0] as unknown as RelatorioSalvo), updated_at: atual?.updated_at ?? "" });
}

// Compatibility with the regression suite for the original restore planner.
export type DadosRegistro = Linha & { user_id?: string | null; _pecas?: DadosRegistro[]; _itens?: DadosRegistro[] };
export type RegistroVersao = {
  id: string;
  user_id: string;
  tabela: Entity;
  registro_id: string;
  operacao: "update" | "delete";
  dados: DadosRegistro;
  nome_exibicao?: string;
  created_at: string;
};

export function montarRestauracaoVersao(
  versao: RegistroVersao,
  opcoes: { usuarioId: string; sourceOrcamentoExiste?: boolean; pecaIdsExistentes?: Set<string> },
) {
  const { _pecas = [], _itens = [], ...originais } = versao.dados;
  const dados: DadosRegistro = { ...originais, user_id: opcoes.usuarioId };
  if (versao.tabela === "relatorios_salvos" && dados["source_orcamento_id"] && opcoes.sourceOrcamentoExiste === false) dados["source_orcamento_id"] = null;
  const tabelaFilhos = versao.tabela === "apontamentos" ? "apontamento_pecas" as const : versao.tabela === "orcamentos" ? "orcamento_itens" as const : null;
  const originaisFilhos = versao.tabela === "apontamentos" ? _pecas : _itens;
  const filhos = tabelaFilhos ? originaisFilhos.map((item) => {
    const dadosFilho: DadosRegistro = { ...item, user_id: opcoes.usuarioId };
    const pecaId = dadosFilho["peca_id"];
    if (typeof pecaId === "string" && opcoes.pecaIdsExistentes && !opcoes.pecaIdsExistentes.has(pecaId)) dadosFilho["peca_id"] = null;
    return { tabela: tabelaFilhos, dados: dadosFilho };
  }) : [];
  return { dados, filhos };
}
