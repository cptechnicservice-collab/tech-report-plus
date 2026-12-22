import { supabase } from "@/integrations/supabase/client";
import { obterArquivoDataUrl } from "@/lib/arquivos";
import { pendingCount } from "@/lib/offline.queue";
import type { Entity } from "@/lib/offline.types";
import { contaOnline, inserirAusentes, lerTabela, nomeRegistro, PAI, ROTULO_TABELA, TABELAS, texto, type Linha } from "@/lib/registros";

const APP = "cp-technic-horas";
const PREFIXO = "storage:arquivos/";
type Tabelas = Partial<Record<Entity, Linha[]>>;
export type Backup = { geradoEm: string; tabelas: Tabelas; arquivos: Record<string, string> };
export type ConferenciaTabela = { tabela: Entity; total: number; iguais: number; diferentes: number; ausentes: Linha[]; nomes: string[] };
export type ResultadoRestauracao = { restaurados: number; arquivos: number; falhas: string[] };

export function referenciasArquivos(value: unknown, refs = new Set<string>()): Set<string> {
  if (typeof value === "string") { if (value.startsWith(PREFIXO)) refs.add(value); }
  else if (Array.isArray(value)) for (const item of value) referenciasArquivos(item, refs);
  else if (value && typeof value === "object") for (const item of Object.values(value)) referenciasArquivos(item, refs);
  return refs;
}

export async function gerarBackup(comArquivos: boolean, aviso: (mensagem: string) => void = () => {}) {
  const uid = await contaOnline();
  if (await pendingCount() > 0) throw new Error("Há lançamentos esperando sincronização. Sincronize antes de fazer o backup.");
  const tabelas: Tabelas = {};
  let registros = 0;
  for (const tabela of TABELAS) {
    aviso(`Lendo ${ROTULO_TABELA[tabela].toLowerCase()}…`);
    const linhas = await lerTabela(tabela, uid);
    tabelas[tabela] = linhas;
    registros += linhas.length;
  }
  const arquivos: Record<string, string> = {};
  const ausentes: string[] = [];
  if (comArquivos) {
    const refs = [...referenciasArquivos(tabelas)];
    for (const [indice, ref] of refs.entries()) {
      aviso(`Lendo fotos e comprovantes ${indice + 1} de ${refs.length}…`);
      const conteudo = await obterArquivoDataUrl(ref);
      if (conteudo) arquivos[ref] = conteudo; else ausentes.push(ref);
    }
  }
  if (await contaOnline() !== uid) throw new Error("A conta mudou durante o backup. Comece de novo.");
  const geradoEm = new Date().toISOString();
  const conteudo = JSON.stringify({ app: APP, formato: 1, gerado_em: geradoEm, tabelas, arquivos, arquivos_ausentes: ausentes });
  return {
    arquivo: new File([conteudo], `backup-cp-technic-${geradoEm.slice(0, 10)}.json`, { type: "application/json" }),
    registros, arquivos: Object.keys(arquivos).length, ausentes: ausentes.length,
  };
}

/** Accepts the app's format and the first manual backup, which kept the tables at the root. */
export function lerBackup(conteudo: string): Backup {
  let raiz: Record<string, unknown>;
  try { raiz = JSON.parse(conteudo) as Record<string, unknown>; } catch { throw new Error("Este arquivo não é um backup válido."); }
  if (!raiz || typeof raiz !== "object" || Array.isArray(raiz) || (raiz["app"] !== undefined && raiz["app"] !== APP)) throw new Error("Este arquivo não é um backup deste app.");
  if (typeof raiz["formato"] === "number" && raiz["formato"] > 1) throw new Error("Este backup é de uma versão mais nova do app. Atualize o app.");
  const origem = (raiz["tabelas"] && typeof raiz["tabelas"] === "object" ? raiz["tabelas"] : raiz) as Record<string, unknown>;
  const tabelas: Tabelas = {};
  for (const tabela of TABELAS) {
    const linhas = origem[tabela];
    if (linhas === undefined) continue;
    if (!Array.isArray(linhas) || linhas.some((linha) => !linha || typeof linha !== "object" || !texto((linha as Linha).id) || !texto((linha as Linha)["user_id"])))
      throw new Error(`O backup está incompleto em ${ROTULO_TABELA[tabela]}. Nada foi alterado.`);
    tabelas[tabela] = linhas as Linha[];
  }
  if (Object.keys(tabelas).length === 0) throw new Error("Este arquivo não é um backup deste app.");
  return { geradoEm: texto(raiz["gerado_em"]), tabelas, arquivos: (raiz["arquivos"] ?? {}) as Record<string, string> };
}

/** Read-only comparison. Children count as missing only when their parent is missing too. */
export async function conferirBackup(backup: Backup): Promise<ConferenciaTabela[]> {
  const uid = await contaOnline();
  if (Object.values(backup.tabelas).some((linhas) => linhas.some((linha) => linha["user_id"] !== uid)))
    throw new Error("Este backup é de outra conta. Nada foi alterado.");
  const clientes = new Map((backup.tabelas.clientes ?? []).map((linha) => [linha.id, texto(linha["nome"])]));
  const paisAusentes = new Map<Entity, Set<string>>();
  const resultado: ConferenciaTabela[] = [];
  for (const tabela of TABELAS) {
    const linhas = backup.tabelas[tabela];
    if (!linhas) continue;
    const atuais = new Map((await lerTabela(tabela, uid, "id,updated_at")).map((linha) => [linha.id, Date.parse(texto(linha["updated_at"]))]));
    const pai = PAI[tabela];
    let ausentes = linhas.filter((linha) => !atuais.has(linha.id));
    if (pai) ausentes = ausentes.filter((linha) => paisAusentes.get(pai.tabela)?.has(texto(linha[pai.campo])));
    // One company record per account: the current one always stays.
    if (tabela === "dados_empresa" && atuais.size > 0) ausentes = [];
    paisAusentes.set(tabela, new Set(ausentes.map((linha) => linha.id)));
    const presentes = linhas.filter((linha) => atuais.has(linha.id));
    const iguais = presentes.filter((linha) => atuais.get(linha.id) === Date.parse(texto(linha["updated_at"]))).length;
    resultado.push({ tabela, total: linhas.length, iguais, diferentes: presentes.length - iguais, ausentes,
      nomes: ausentes.map((linha) => nomeRegistro(tabela, linha, clientes.get(texto(linha["cliente_id"])))) });
  }
  return resultado;
}

async function restaurarArquivos(backup: Backup, linhas: Linha[], uid: string) {
  let enviados = 0;
  const falhas: string[] = [];
  for (const ref of referenciasArquivos(linhas)) {
    const caminho = ref.slice(PREFIXO.length);
    const conteudo = backup.arquivos[ref];
    if (!conteudo || !conteudo.startsWith("data:") || !caminho.startsWith(`${uid}/`) || caminho.includes("..")) continue;
    const blob = await (await fetch(conteudo)).blob();
    const { error } = await supabase.storage.from("arquivos").upload(caminho, blob, { contentType: blob.type, upsert: false });
    if (!error) enviados++;
    else if (!/exists|duplicate/i.test(error.message)) falhas.push(`Uma foto ou comprovante: ${error.message}`);
  }
  return { enviados, falhas };
}

/** Inserts only what is missing in the chosen tables. Existing records are never touched. */
export async function restaurarBackup(backup: Backup, escolhidas: ReadonlySet<Entity>, aviso: (mensagem: string) => void = () => {}): Promise<ResultadoRestauracao> {
  const uid = await contaOnline();
  if (await pendingCount() > 0) throw new Error("Há lançamentos esperando sincronização. Sincronize antes de restaurar.");
  const conferencia = await conferirBackup(backup);
  const resultado: ResultadoRestauracao = { restaurados: 0, arquivos: 0, falhas: [] };
  const gravadas: Linha[] = [];
  for (const { tabela, ausentes } of conferencia) {
    if (ausentes.length === 0 || !escolhidas.has(PAI[tabela]?.tabela ?? tabela)) continue;
    aviso(`Restaurando ${ROTULO_TABELA[tabela].toLowerCase()}…`);
    const { gravados, falhas } = await inserirAusentes(tabela, ausentes);
    resultado.restaurados += gravados.size;
    gravadas.push(...ausentes.filter((linha) => gravados.has(linha.id)));
    for (const { linha, motivo } of falhas) resultado.falhas.push(`${ROTULO_TABELA[tabela]} — ${nomeRegistro(tabela, linha)}: ${motivo}`);
  }
  aviso("Conferindo fotos e comprovantes…");
  const arquivos = await restaurarArquivos(backup, gravadas, uid);
  resultado.arquivos = arquivos.enviados;
  resultado.falhas.push(...arquivos.falhas);
  return resultado;
}

/** Call straight from a tap: iPhone only opens the share sheet during a user gesture. */
export async function salvarArquivoBackup(arquivo: File) {
  if (navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo] }); return; }
    catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url; link.download = arquivo.name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Pure helpers kept for the original backup regression tests.
export type BackupRecord = Linha;
export type BackupTables = Partial<Record<Entity, BackupRecord[]>>;
export type BackupData = { formato: "cp-technic-backup"; versao: 1; gerado_em: string; tabelas: BackupTables; arquivos: Record<string, string> };
export type AnaliseBackup = Record<Entity, { novos: number; iguais: number; diferentes: number }>;

export function montarBackup(tabelas: BackupTables, geradoEm = new Date().toISOString()): BackupData {
  return { formato: "cp-technic-backup", versao: 1, gerado_em: geradoEm, tabelas, arquivos: {} };
}

export function parseBackup(input: unknown): BackupData {
  try {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("formato");
    const bruto = input as Record<string, unknown>;
    const novo = bruto["formato"] !== undefined;
    if (novo && (bruto["formato"] !== "cp-technic-backup" || bruto["versao"] !== 1 || !bruto["tabelas"] || typeof bruto["tabelas"] !== "object")) throw new Error("formato");
    const origem = (novo ? bruto["tabelas"] : bruto) as Record<string, unknown>;
    const tabelas: BackupTables = {};
    for (const tabela of TABELAS) {
      const linhas = origem[tabela];
      if (linhas === undefined) continue;
      if (!Array.isArray(linhas) || linhas.some((linha) => !linha || typeof linha !== "object" || !texto((linha as Linha).id))) throw new Error("formato");
      tabelas[tabela] = linhas as Linha[];
    }
    return { formato: "cp-technic-backup", versao: 1, gerado_em: texto(bruto["gerado_em"]), tabelas, arquivos: (novo ? bruto["arquivos"] ?? {} : {}) as Record<string, string> };
  } catch {
    throw new Error("Arquivo de backup inválido. Escolha um arquivo exportado pelo CP TECHNIC.");
  }
}

function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (valor && typeof valor === "object") return `{${Object.entries(valor).sort(([a], [b]) => a.localeCompare(b)).map(([chave, item]) => `${JSON.stringify(chave)}:${canonico(item)}`).join(",")}}`;
  return JSON.stringify(valor) ?? "null";
}

export function analisarBackup(backup: BackupData, atuais: BackupTables): AnaliseBackup {
  return Object.fromEntries(TABELAS.map((tabela) => {
    const existentes = new Map((atuais[tabela] ?? []).map((item) => [item.id, canonico(item)]));
    const resumo = { novos: 0, iguais: 0, diferentes: 0 };
    for (const registro of backup.tabelas[tabela] ?? []) {
      const atual = existentes.get(registro.id);
      if (atual === undefined) resumo.novos += 1;
      else if (atual === canonico(registro)) resumo.iguais += 1;
      else resumo.diferentes += 1;
    }
    return [tabela, resumo];
  })) as AnaliseBackup;
}

export function planejarRestauracaoBackup(backup: BackupData, atuais: BackupTables, usuarioId: string) {
  const idsExistentes = Object.fromEntries(TABELAS.map((tabela) => [tabela, new Set((atuais[tabela] ?? []).map((item) => item.id))])) as Record<Entity, Set<string>>;
  const idsDisponiveis = Object.fromEntries(TABELAS.map((tabela) => [tabela, new Set([...idsExistentes[tabela], ...(backup.tabelas[tabela] ?? []).map((item) => item.id)])])) as Record<Entity, Set<string>>;
  const plano: Array<{ tabela: Entity; dados: BackupRecord }> = [];
  for (const tabela of TABELAS) {
    for (const registro of backup.tabelas[tabela] ?? []) {
      if (idsExistentes[tabela].has(registro.id)) continue;
      const dados: BackupRecord = { ...registro, user_id: usuarioId };
      const sourceId = dados["source_orcamento_id"];
      if (typeof sourceId === "string" && !idsDisponiveis.orcamentos.has(sourceId)) dados["source_orcamento_id"] = null;
      const pecaId = dados["peca_id"];
      if (typeof pecaId === "string" && !idsDisponiveis.pecas.has(pecaId)) dados["peca_id"] = null;
      plano.push({ tabela, dados });
    }
  }
  return plano;
}
