import { lerPdfsPendentes } from "@/lib/offline.pdfs";
import { enviarPdfsPendentes } from "@/lib/pdf-enviados";
import { supabase } from "@/integrations/supabase/client";
import { hashArquivo, obterArquivoDataUrl } from "@/lib/arquivos";
import { abrir, fechar, protegido, SenhaNecessaria } from "@/lib/backup-cofre";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { pendingCount } from "@/lib/offline.queue";
import type { Entity } from "@/lib/offline.types";
import { contaOnline, inserirAusentes, lerTabela, nomeRegistro, PAI, ROTULO_TABELA, TABELAS, texto, type Linha } from "@/lib/registros";

const APP = "cp-technic-horas";
const FORMATO = 2;
const PREFIXO = "storage:arquivos/";
type Tabelas = Partial<Record<Entity, Linha[]>>;
/**
 * `historico` is evidence kept by the database (registros_versoes): it is exported, and the app never writes it back.
 * `enviados` lists the original PDFs sent to customers; missing ones can be added again, never changed.
 */
export type Backup = { geradoEm: string; tabelas: Tabelas; arquivos: Record<string, string>; historico: Linha[]; enviados: Linha[]; pdfsPendentes: number };
export type ConferenciaTabela = {
  tabela: Entity; total: number; iguais: number; diferentes: number; ausentes: Linha[]; nomes: string[];
  /** Items missing from a record that still exists: removed on purpose, or left behind by a failed restore. */
  avulsos: Linha[]; nomesAvulsos: string[];
};
export type ResultadoRestauracao = { restaurados: number; arquivos: number; falhas: string[] };

export function referenciasArquivos(value: unknown, refs = new Set<string>()): Set<string> {
  if (typeof value === "string") { if (value.startsWith(PREFIXO)) refs.add(value); }
  else if (Array.isArray(value)) for (const item of value) referenciasArquivos(item, refs);
  else if (value && typeof value === "object") for (const item of Object.values(value)) referenciasArquivos(item, refs);
  return refs;
}

async function lerHistorico(uid: string): Promise<Linha[]> {
  return await fetchAllPages(() => supabase.from("registros_versoes").select("*").eq("user_id", uid).order("created_at").order("id")) as unknown as Linha[];
}

async function lerEnviados(uid: string): Promise<Linha[]> {
  return await fetchAllPages(() => supabase.from("relatorios_enviados").select("*").eq("user_id", uid).order("enviado_em").order("id")) as unknown as Linha[];
}

export async function gerarBackup(comArquivos: boolean, aviso: (mensagem: string) => void = () => {}, senha = "") {
  const uid = await contaOnline();
  if (await pendingCount() > 0) throw new Error("Há lançamentos esperando sincronização. Sincronize antes de fazer o backup.");
  // Originals still on this device go up first; what cannot go is reported, never left out in silence.
  await enviarPdfsPendentes(true);
  const pdfsPendentes = (await lerPdfsPendentes()).length;
  const tabelas: Tabelas = {};
  let registros = 0;
  for (const tabela of TABELAS) {
    aviso(`Lendo ${ROTULO_TABELA[tabela].toLowerCase()}…`);
    const linhas = await lerTabela(tabela, uid);
    tabelas[tabela] = linhas;
    registros += linhas.length;
  }
  aviso("Lendo o histórico de versões…");
  const historico = await lerHistorico(uid);
  const enviados = await lerEnviados(uid);
  const arquivos: Record<string, string> = {};
  const ausentes: string[] = [];
  if (comArquivos) {
    // Photos used only by an older version are included too.
    const refs = [...referenciasArquivos([tabelas, historico, enviados])];
    for (const [indice, ref] of refs.entries()) {
      aviso(`Lendo fotos e comprovantes ${indice + 1} de ${refs.length}…`);
      const conteudo = await obterArquivoDataUrl(ref);
      if (conteudo) arquivos[ref] = conteudo; else ausentes.push(ref);
    }
  }
  if (await contaOnline() !== uid) throw new Error("A conta mudou durante o backup. Comece de novo.");
  const geradoEm = new Date().toISOString();
  const totais = { registros, historico: historico.length, enviados: enviados.length, arquivos: Object.keys(arquivos).length };
  const conteudo = JSON.stringify({ app: APP, formato: FORMATO, gerado_em: geradoEm, pdfs_pendentes: pdfsPendentes, totais, tabelas, historico, enviados, arquivos, arquivos_ausentes: ausentes });
  const nome = `backup-cp-technic-${geradoEm.slice(0, 10)}`;
  aviso("Protegendo e conferindo o arquivo…");
  const arquivo = senha
    ? new File([await fechar(conteudo, senha)], `${nome}.cpbackup`, { type: "application/octet-stream" })
    : new File([conteudo], `${nome}.json`, { type: "application/json" });
  // The finished file is opened again, so a damaged backup is never handed over as good.
  await abrirArquivoBackup(arquivo, senha);
  return { arquivo, registros, historico: historico.length, arquivos: totais.arquivos, ausentes: ausentes.length, pdfsPendentes };
}

/** Reads both the protected and the plain file. Throws SenhaNecessaria when the password is missing or wrong. */
export async function abrirArquivoBackup(arquivo: Blob, senha = ""): Promise<Backup> {
  const bytes = new Uint8Array(await arquivo.arrayBuffer());
  if (!protegido(bytes)) return lerBackup(new TextDecoder().decode(bytes));
  if (!senha) throw new SenhaNecessaria();
  return lerBackup(await abrir(bytes, senha));
}

/** Accepts every format since the first manual backup, which kept the tables at the root. */
export function lerBackup(conteudo: string): Backup {
  let raiz: Record<string, unknown>;
  try { raiz = JSON.parse(conteudo) as Record<string, unknown>; } catch { throw new Error("Este arquivo não é um backup válido."); }
  if (!raiz || typeof raiz !== "object" || Array.isArray(raiz) || (raiz["app"] !== undefined && raiz["app"] !== APP)) throw new Error("Este arquivo não é um backup deste app.");
  if (typeof raiz["formato"] === "number" && raiz["formato"] > FORMATO) throw new Error("Este backup é de uma versão mais nova do app. Atualize o app.");
  const origem = (raiz["tabelas"] && typeof raiz["tabelas"] === "object" ? raiz["tabelas"] : raiz) as Record<string, unknown>;
  const conferir = (linhas: unknown, nome: string) => {
    if (!Array.isArray(linhas) || linhas.some((linha) => !linha || typeof linha !== "object" || !texto((linha as Linha).id) || !texto((linha as Linha)["user_id"])))
      throw new Error(`O backup está incompleto em ${nome}. Nada foi alterado.`);
    return linhas as Linha[];
  };
  const tabelas: Tabelas = {};
  for (const tabela of TABELAS) if (origem[tabela] !== undefined) tabelas[tabela] = conferir(origem[tabela], ROTULO_TABELA[tabela]);
  if (Object.keys(tabelas).length === 0) throw new Error("Este arquivo não é um backup deste app.");
  const historico = raiz["historico"] === undefined ? [] : conferir(raiz["historico"], "Histórico de versões");
  const enviados = raiz["enviados"] === undefined ? [] : conferir(raiz["enviados"], "PDFs enviados");
  const arquivos = (raiz["arquivos"] ?? {}) as Record<string, string>;
  const totais = raiz["totais"] as { registros?: number; historico?: number; enviados?: number; arquivos?: number } | undefined;
  if (totais && (totais.registros !== Object.values(tabelas).reduce((soma, linhas) => soma + linhas.length, 0) || totais.historico !== historico.length || totais.enviados !== enviados.length || totais.arquivos !== Object.keys(arquivos).length))
    throw new Error("O backup está incompleto. Nada foi alterado.");
  return { geradoEm: texto(raiz["gerado_em"]), tabelas, arquivos, historico, enviados, pdfsPendentes: Number(raiz["pdfs_pendentes"] ?? 0) };
}

/** Read-only comparison. */
export async function conferirBackup(backup: Backup): Promise<ConferenciaTabela[]> {
  const uid = await contaOnline();
  if ([...Object.values(backup.tabelas), backup.historico, backup.enviados].some((linhas) => linhas.some((linha) => linha["user_id"] !== uid)))
    throw new Error("Este backup é de outra conta. Nada foi alterado.");
  const clientes = new Map((backup.tabelas.clientes ?? []).map((linha) => [linha.id, texto(linha["nome"])]));
  const nomes = (tabela: Entity, linhas: Linha[]) => linhas.map((linha) => nomeRegistro(tabela, linha, clientes.get(texto(linha["cliente_id"]))));
  const paisAusentes = new Map<Entity, Set<string>>();
  const paisAtuais = new Map<Entity, ReadonlySet<string>>();
  const resultado: ConferenciaTabela[] = [];
  for (const tabela of TABELAS) {
    const linhas = backup.tabelas[tabela];
    if (!linhas) continue;
    const atuais = new Map((await lerTabela(tabela, uid, "id,updated_at")).map((linha) => [linha.id, Date.parse(texto(linha["updated_at"]))]));
    const pai = PAI[tabela];
    let ausentes = linhas.filter((linha) => !atuais.has(linha.id));
    let avulsos: Linha[] = [];
    if (pai) {
      avulsos = ausentes.filter((linha) => paisAtuais.get(pai.tabela)?.has(texto(linha[pai.campo])));
      ausentes = ausentes.filter((linha) => paisAusentes.get(pai.tabela)?.has(texto(linha[pai.campo])));
    }
    // One company record per account: the current one always stays.
    if (tabela === "dados_empresa" && atuais.size > 0) ausentes = [];
    paisAusentes.set(tabela, new Set(ausentes.map((linha) => linha.id)));
    paisAtuais.set(tabela, new Set(atuais.keys()));
    const presentes = linhas.filter((linha) => atuais.has(linha.id));
    const iguais = presentes.filter((linha) => atuais.get(linha.id) === Date.parse(texto(linha["updated_at"]))).length;
    resultado.push({ tabela, total: linhas.length, iguais, diferentes: presentes.length - iguais, ausentes, nomes: nomes(tabela, ausentes), avulsos, nomesAvulsos: nomes(tabela, avulsos) });
  }
  return resultado;
}

async function listarArquivos(pasta: string, achados = new Set<string>()): Promise<Set<string>> {
  for (let de = 0; ; de += 100) {
    const { data, error } = await supabase.storage.from("arquivos").list(pasta, { limit: 100, offset: de, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    // Folders come without an id.
    for (const item of data) { if (item.id) achados.add(`${PREFIXO}${pasta}/${item.name}`); else await listarArquivos(`${pasta}/${item.name}`, achados); }
    if (data.length < 100) return achados;
  }
}

/**
 * Files of the backup that are missing in the account today, for records that exist (restored now or long ago).
 * It is computed from the account itself, so a failed upload can always be tried again.
 */
export async function arquivosFaltando(backup: Backup): Promise<string[]> {
  const uid = await contaOnline();
  const usados: Linha[] = [];
  for (const tabela of TABELAS) {
    const linhas = (backup.tabelas[tabela] ?? []).filter((linha) => referenciasArquivos(linha).size > 0);
    if (linhas.length === 0) continue;
    const atuais = new Set((await lerTabela(tabela, uid, "id")).map((linha) => linha.id));
    usados.push(...linhas.filter((linha) => atuais.has(linha.id)));
  }
  const refs = [...referenciasArquivos([usados, backup.historico, backup.enviados])].filter((ref) => backup.arquivos[ref]?.startsWith("data:") && ref.startsWith(`${PREFIXO}${uid}/`) && !ref.includes(".."));
  if (refs.length === 0) return [];
  const existentes = await listarArquivos(uid);
  return refs.filter((ref) => !existentes.has(ref));
}

async function restaurarArquivos(backup: Backup, aviso: (mensagem: string) => void) {
  const refs = await arquivosFaltando(backup);
  const originais = new Map(backup.enviados.map((linha) => [texto(linha["arquivo"]), texto(linha["sha256"])]));
  const falhas: string[] = [];
  let enviados = 0;
  for (const [indice, ref] of refs.entries()) {
    aviso(`Enviando fotos e comprovantes ${indice + 1} de ${refs.length}…`);
    const blob = await (await fetch(backup.arquivos[ref]!)).blob();
    // A sent PDF can never be replaced later, so only the exact original may go up.
    if (originais.has(ref) && await hashArquivo(blob) !== originais.get(ref)) { falhas.push("Um PDF enviado do backup não confere com o original e não foi restaurado."); continue; }
    const enviar = async () => {
      return (await supabase.storage.from("arquivos").upload(ref.slice(PREFIXO.length), blob, { contentType: blob.type, upsert: false })).error;
    };
    let error = await enviar();
    if (error && !/exists|duplicate/i.test(error.message)) error = await enviar();
    if (!error) enviados++;
    else if (!/exists|duplicate/i.test(error.message)) falhas.push(`Uma foto ou comprovante não foi enviado: ${error.message}. Abra o backup de novo para tentar só o que falta.`);
  }
  return { enviados, falhas };
}

/** Inserts only what is missing in the chosen tables. Existing records are never touched. */
export async function restaurarBackup(backup: Backup, escolhidas: ReadonlySet<Entity>, aviso: (mensagem: string) => void = () => {}, opcoes: { itensAvulsos?: boolean } = {}): Promise<ResultadoRestauracao> {
  const uid = await contaOnline();
  if (await pendingCount() > 0) throw new Error("Há lançamentos esperando sincronização. Sincronize antes de restaurar.");
  const conferencia = await conferirBackup(backup);
  const resultado: ResultadoRestauracao = { restaurados: 0, arquivos: 0, falhas: [] };
  for (const { tabela, ausentes, avulsos } of conferencia) {
    const linhas = [...(escolhidas.has(PAI[tabela]?.tabela ?? tabela) ? ausentes : []), ...(opcoes.itensAvulsos ? avulsos : [])];
    if (linhas.length === 0) continue;
    aviso(`Restaurando ${ROTULO_TABELA[tabela].toLowerCase()}…`);
    let { gravados, falhas } = await inserirAusentes(tabela, linhas);
    if (falhas.length > 0) {
      const segunda = await inserirAusentes(tabela, linhas.filter((linha) => !gravados.has(linha.id)));
      gravados = new Set([...gravados, ...segunda.gravados]);
      falhas = segunda.falhas;
    }
    resultado.restaurados += gravados.size;
    for (const { linha, motivo } of falhas) resultado.falhas.push(`${ROTULO_TABELA[tabela]} — ${nomeRegistro(tabela, linha)}: ${motivo}`);
  }
  const naPasta = backup.enviados.filter((linha) => texto(linha["arquivo"]).startsWith(`${PREFIXO}${uid}/relatorios-enviados/`));
  if (naPasta.length < backup.enviados.length) resultado.falhas.push(`${backup.enviados.length - naPasta.length} PDF(s) enviados apontam para um local não protegido e não foram restaurados.`);
  if (naPasta.length > 0) {
    const { error } = await supabase.from("relatorios_enviados").upsert(naPasta as never, { onConflict: "id", ignoreDuplicates: true });
    if (error) resultado.falhas.push(`Lista de PDFs enviados: ${error.message}`);
  }
  aviso("Conferindo fotos e comprovantes…");
  try {
    const arquivos = await restaurarArquivos(backup, aviso);
    resultado.arquivos = arquivos.enviados;
    resultado.falhas.push(...arquivos.falhas);
  } catch { resultado.falhas.push("Os registros voltaram, mas não foi possível conferir as fotos. Abra o backup de novo para completar."); }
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
