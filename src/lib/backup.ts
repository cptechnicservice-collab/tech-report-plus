import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { obterArquivoDataUrl } from "@/lib/arquivos";
import { requireUserId } from "@/lib/offline.queue";

export const BACKUP_TABLES = [
  "clientes",
  "valores_vigencia",
  "pecas",
  "apontamentos",
  "apontamento_pecas",
  "orcamentos",
  "orcamento_itens",
  "relatorios_salvos",
  "recebimentos_avulsos",
  "agendamentos",
  "lembretes",
  "dados_empresa",
] as const;

export type BackupTable = typeof BACKUP_TABLES[number];
export type BackupRecord = { id: string; user_id?: string | null; [key: string]: unknown };
export type BackupTables = Partial<Record<BackupTable, BackupRecord[]>>;
export type BackupData = {
  formato: "cp-technic-backup";
  versao: 1;
  gerado_em: string;
  tabelas: BackupTables;
  arquivos: Record<string, string>;
};
export type AnaliseBackup = Record<BackupTable, { novos: number; iguais: number; diferentes: number }>;

const registroSchema = z.object({ id: z.string().uuid(), user_id: z.string().nullable().optional() }).passthrough();
const tabelasSchema = z.object(Object.fromEntries(BACKUP_TABLES.map(tabela => [tabela, z.array(registroSchema).optional()])));

export function montarBackup(tabelas: BackupTables, geradoEm = new Date().toISOString()): BackupData {
  return { formato: "cp-technic-backup", versao: 1, gerado_em: geradoEm, tabelas, arquivos: {} };
}

export function parseBackup(input: unknown): BackupData {
  try {
    if (!input || typeof input !== "object") throw new Error("formato");
    const bruto = input as Record<string, unknown>;
    const novo = bruto["formato"] !== undefined;
    if (novo && (bruto["formato"] !== "cp-technic-backup" || bruto["versao"] !== 1 || !bruto["tabelas"] || typeof bruto["tabelas"] !== "object")) throw new Error("formato");
    const tabelas = tabelasSchema.parse(novo ? bruto["tabelas"] : bruto) as BackupTables;
    const arquivos = z.record(z.string()).parse(novo ? bruto["arquivos"] ?? {} : {});
    return {
      formato: "cp-technic-backup",
      versao: 1,
      gerado_em: typeof bruto["gerado_em"] === "string" ? bruto["gerado_em"] : "",
      tabelas,
      arquivos,
    };
  } catch {
    throw new Error("Arquivo de backup inválido. Escolha um arquivo exportado pelo CP TECHNIC.");
  }
}

function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (valor && typeof valor === "object") {
    return `{${Object.entries(valor).sort(([a], [b]) => a.localeCompare(b)).map(([chave, item]) => `${JSON.stringify(chave)}:${canonico(item)}`).join(",")}}`;
  }
  return JSON.stringify(valor) ?? "null";
}

export function analisarBackup(backup: BackupData, atuais: BackupTables): AnaliseBackup {
  return Object.fromEntries(BACKUP_TABLES.map(tabela => {
    const existentes = new Map((atuais[tabela] ?? []).map(item => [item.id, canonico(item)]));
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
  const idsExistentes = Object.fromEntries(BACKUP_TABLES.map(tabela => [tabela, new Set((atuais[tabela] ?? []).map(item => item.id))])) as Record<BackupTable, Set<string>>;
  const idsDisponiveis = Object.fromEntries(BACKUP_TABLES.map(tabela => [tabela, new Set([
    ...idsExistentes[tabela],
    ...(backup.tabelas[tabela] ?? []).map(item => item.id),
  ])])) as Record<BackupTable, Set<string>>;
  const plano: Array<{ tabela: BackupTable; dados: BackupRecord }> = [];
  for (const tabela of BACKUP_TABLES) {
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

function exigirInternet() {
  if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Conecte-se à internet para exportar ou restaurar o backup.");
}

export async function buscarTabelasBackup(): Promise<BackupTables> {
  exigirInternet();
  const entradas = await Promise.all(BACKUP_TABLES.map(async tabela => {
    const rows = await fetchAllPages(() => supabase.from(tabela).select("*").order("id", { ascending: true }));
    return [tabela, rows as BackupRecord[]] as const;
  }));
  return Object.fromEntries(entradas);
}

function referencias(valor: unknown, encontradas = new Set<string>()): Set<string> {
  if (typeof valor === "string" && valor.startsWith("storage:")) encontradas.add(valor);
  else if (Array.isArray(valor)) for (const item of valor) referencias(item, encontradas);
  else if (valor && typeof valor === "object") for (const item of Object.values(valor)) referencias(item, encontradas);
  return encontradas;
}

export async function exportarBackup(incluirArquivos: boolean): Promise<{ backup: BackupData; falhasArquivos: number }> {
  const tabelas = await buscarTabelasBackup();
  const backup = montarBackup(tabelas);
  let falhasArquivos = 0;
  if (incluirArquivos) {
    const refs = referencias(tabelas);
    for (const ref of refs) {
      try {
        const dataUrl = await obterArquivoDataUrl(ref);
        if (dataUrl) backup.arquivos[ref] = dataUrl;
        else falhasArquivos += 1;
      } catch { falhasArquivos += 1; }
    }
  }
  return { backup, falhasArquivos };
}

export async function restaurarBackup(backup: BackupData): Promise<number> {
  exigirInternet();
  const usuarioId = await requireUserId();
  const atuais = await buscarTabelasBackup();
  const plano = planejarRestauracaoBackup(backup, atuais, usuarioId);
  for (const item of plano) {
    // INSERT, nunca upsert: um registro que apareceu entretanto não pode ser sobrescrito.
    const { error } = await supabase.from(item.tabela).insert(item.dados as never);
    if (error) throw error;
  }
  return plano.length;
}
