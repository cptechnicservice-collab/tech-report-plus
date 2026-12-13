import { supabase } from '@/integrations/supabase/client';
import { activeAppUserId } from './auth-session';
import { hashArquivo, referenciaArquivoLegado, salvarArquivoLegado } from './arquivos';
import { getQueueItems } from './offline.queue';
import { readCached, writeCached, offlineCacheKeys } from './offline.cache';
import type { QueueItem } from './offline.types';

export type TabelaArquivo = 'pecas' | 'apontamento_pecas' | 'orcamento_itens' | 'dados_empresa' | 'relatorios_salvos';
type Registro = Record<string, unknown> & { id: string };
export type ArquivoLegado = { tabela: TabelaArquivo; id: string; campo: string; path: string[]; caminho: string; original: string; parentId?: string };
export type ProgressoMigracao = { total: number; processados: number; migrados: number; ignorados: number; falhas: number; interrompido: boolean; avisosCache: number; areas: string[] };
const tabelas: TabelaArquivo[] = ['pecas', 'apontamento_pecas', 'orcamento_itens', 'dados_empresa', 'relatorios_salvos'];
const selecao = { pecas: 'id,foto_data_url', apontamento_pecas: 'id,apontamento_id,foto_data_url', orcamento_itens: 'id,orcamento_id,foto_data_url', dados_empresa: 'id,logo_data_url', relatorios_salvos: 'id,pecas_snapshot,despesas_snapshot' };
const areas = { pecas: ['pecas', 'peca-completa'], apontamento_pecas: ['apontamento-pecas', 'apontamentos', 'apontamento', 'historico'], orcamento_itens: ['orcamentos', 'orcamento-completo'], dados_empresa: ['dados-empresa'], relatorios_salvos: ['relatorios-salvos', 'relatorio-completo', 'relatorios-totais', 'resumos', 'painel'] };
const objeto = (value: unknown): Record<string, unknown> | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export function extrairArquivosLegados(tabela: TabelaArquivo, registro: Registro): ArquivoLegado[] {
  const items: ArquivoLegado[] = [];
  function add(campo: string, path: string[], value: unknown) {
    if (typeof value !== 'string' || !value.startsWith('data:')) return;
    const caminho = path.length ? `${campo}[${path[0]}]${path[1] === 'foto_data_url' ? '.foto_data_url' : `.anexos[${path[2]}]${path[3] ? '.conteudo' : ''}`}` : campo;
    const parent = tabela === 'apontamento_pecas' ? registro['apontamento_id'] : registro['orcamento_id'];
    items.push({ tabela, id: registro.id, campo, path, caminho, original: value, ...(typeof parent === 'string' ? { parentId: parent } : {}) });
  }
  if (tabela !== 'relatorios_salvos') {
    const campo = tabela === 'dados_empresa' ? 'logo_data_url' : 'foto_data_url';
    add(campo, [], registro[campo]);
  } else {
    if (Array.isArray(registro['pecas_snapshot'])) registro['pecas_snapshot'].forEach((peca, index) => add('pecas_snapshot', [String(index), 'foto_data_url'], objeto(peca)?.['foto_data_url']));
    if (Array.isArray(registro['despesas_snapshot'])) registro['despesas_snapshot'].forEach((despesa, index) => {
      const anexos = objeto(despesa)?.['anexos'];
      if (Array.isArray(anexos)) anexos.forEach((anexo, i) => add('despesas_snapshot', [String(index), 'anexos', String(i), ...(typeof anexo === 'string' ? [] : ['conteudo'])], typeof anexo === 'string' ? anexo : objeto(anexo)?.['conteudo']));
    });
  }
  return items;
}

export function arquivoPendente(item: ArquivoLegado, fila: QueueItem[]) {
  return fila.some((op) => op.entity === item.tabela && op.recordId === item.id
    || item.parentId && op.recordId === item.parentId && op.entity === (item.tabela === 'orcamento_itens' ? 'orcamentos' : 'apontamentos'));
}

async function* listar(uid: string, signal?: AbortSignal) {
  for (const tabela of tabelas) {
    for (let offset = 0; ; offset += 20) {
      if (signal?.aborted) return;
      if (!navigator.onLine || await activeAppUserId() !== uid) throw new Error('Mantenha a conta e a internet conectadas.');
      const { data, error } = await supabase.from(tabela).select(selecao[tabela]).eq('user_id', uid).order('id').range(offset, offset + 19);
      if (error) throw error;
      const rows = (data ?? []) as unknown as Registro[];
      for (const row of rows) for (const item of extrairArquivosLegados(tabela, row)) yield item;
      if (rows.length < 20) break;
    }
  }
}

export async function contarArquivosLegados() {
  if (!navigator.onLine) throw new Error('Conecte-se à internet para conferir os arquivos.');
  const uid = await activeAppUserId();
  if (!uid) throw new Error('Entre na sua conta.');
  let total = 0, bytes = 0;
  for await (const item of listar(uid)) {
    total++;
    bytes += (await (await fetch(item.original)).blob()).size;
  }
  return { total, bytes };
}

function trocarValor(value: unknown, path: string[], original: string, ref: string): unknown {
  if (!path.length) return value === original ? ref : value;
  const [first, ...rest] = path;
  if (first === undefined) return value;
  if (Array.isArray(value)) return value.map((entry, index) => String(index) === first ? trocarValor(entry, rest, original, ref) : entry);
  const obj = objeto(value);
  return obj ? { ...obj, [first]: trocarValor(obj[first], rest, original, ref) } : value;
}

async function atualizarCache(item: ArquivoLegado, ref: string) {
  const key = item.tabela === 'pecas' ? offlineCacheKeys.pecas : item.tabela === 'apontamento_pecas' ? offlineCacheKeys.apontamentoPecas : item.tabela === 'orcamento_itens' ? offlineCacheKeys.orcamentos : item.tabela === 'dados_empresa' ? offlineCacheKeys.empresa : offlineCacheKeys.relatorios;
  const cache = await readCached<unknown>(key);
  if (!cache) return;
  function patch(row: Registro) {
    if (item.tabela === 'orcamento_itens') {
      if (row.id !== item.parentId || !Array.isArray(row['itens'])) return row;
      return { ...row, itens: row['itens'].map((entry: Registro) => entry.id === item.id ? { ...entry, [item.campo]: trocarValor(entry[item.campo], item.path, item.original, ref) } : entry) };
    }
    return row.id === item.id ? { ...row, [item.campo]: trocarValor(row[item.campo], item.path, item.original, ref) } : row;
  }
  await writeCached(key, Array.isArray(cache) ? cache.map(patch) : patch(cache as Registro));
}

let executando = false;
export async function migrarArquivosLegados(onProgress: (progress: ProgressoMigracao) => void, options: { signal?: AbortSignal } = {}) {
  if (executando) throw new Error('A otimização já está em andamento.');
  if (!navigator.onLine) throw new Error('Conecte-se à internet.');
  const uid = await activeAppUserId();
  if (!uid) throw new Error('Entre na sua conta.');
  executando = true;
  const result: ProgressoMigracao = { total: 0, processados: 0, migrados: 0, ignorados: 0, falhas: 0, interrompido: false, avisosCache: 0, areas: [] };
  const refs = new Map<string, string>();
  const notify = () => onProgress({ ...result, areas: [...result.areas] });
  let inventarioPronto = false;
  try {
    result.total = (await contarArquivosLegados()).total;
    inventarioPronto = true;
    notify();
    for await (const item of listar(uid, options.signal)) {
      if (options.signal?.aborted || !navigator.onLine) { result.interrompido = true; break; }
      try {
        if (arquivoPendente(item, await getQueueItems())) { result.ignorados++; continue; }
        const blob = await (await fetch(item.original)).blob();
        const hash = await hashArquivo(blob);
        const planned = refs.get(hash) ?? referenciaArquivoLegado(uid, hash, blob.type);
        const { error: backupError } = await supabase.from('arquivos_backup_legado').upsert({ user_id: uid, tabela: item.tabela, registro_id: item.id, caminho: item.caminho, data_url: item.original, storage_ref: planned }, { onConflict: 'user_id,tabela,registro_id,caminho,storage_ref', ignoreDuplicates: true });
        if (backupError) throw backupError;
        let ref = refs.get(hash);
        if (!ref) { ref = await salvarArquivoLegado(blob, hash); refs.set(hash, ref); }
        if (options.signal?.aborted || !navigator.onLine || await activeAppUserId() !== uid) { result.interrompido = true; break; }
        if (arquivoPendente(item, await getQueueItems())) { result.ignorados++; continue; }
        const { data, error } = await supabase.rpc('substituir_arquivo_legado', { p_tabela: item.tabela, p_id: item.id, p_campo: item.campo, p_path: item.path, p_original: item.original, p_ref: ref, p_caminho: item.caminho });
        if (error) throw error;
        if (!data) { result.ignorados++; continue; }
        result.migrados++;
        result.areas = [...new Set([...result.areas, ...areas[item.tabela]])];
        try { if (await activeAppUserId() === uid) await atualizarCache(item, ref); } catch { result.avisosCache++; }
      } catch { result.falhas++; }
      finally { result.processados++; notify(); }
    }
    result.interrompido ||= Boolean(options.signal?.aborted);
    notify();
    return result;
  } catch (error) {
    if (!inventarioPronto) throw error;
    result.interrompido = true;
    notify();
    return result;
  } finally { executando = false; }
}
