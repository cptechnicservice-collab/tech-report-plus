import { beforeEach, expect, test, vi } from 'vitest';
import { migrarArquivosLegados, extrairArquivosLegados, contarArquivosLegados } from '@/lib/migracao-arquivos';
import type { QueueItem } from '@/lib/offline.types';
const m = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), queue: vi.fn(), uid: vi.fn(), salvar: vi.fn(), read: vi.fn(), write: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: m.from, rpc: m.rpc } }));
vi.mock('@/lib/auth-session', () => ({ activeAppUserId: m.uid }));
vi.mock('@/lib/offline.queue', () => ({ getQueueItems: m.queue }));
vi.mock('@/lib/offline.cache', () => ({ readCached: m.read, writeCached: m.write, offlineCacheKeys: { pecas: 'pecas', apontamentoPecas: 'apontamento-pecas', orcamentos: 'orcamentos', empresa: 'empresa', relatorios: 'relatorios' } }));
vi.mock('@/lib/arquivos', () => ({
  hashArquivo: async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join(''),
  referenciaArquivoLegado: (uid: string, hash: string) => `storage:arquivos/${uid}/legado/${hash}.jpg`,
  salvarArquivoLegado: m.salvar,
}));
const original = 'data:image/jpeg;base64,YQ==';
let rows: Record<string, Record<string, unknown>[]>;
let events: string[];
let backupError: boolean;
let backups: Record<string, unknown>[];
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('navigator', { onLine: true });
  rows = { pecas: [{ id: 'p1', foto_data_url: original }], apontamento_pecas: [], orcamento_itens: [], dados_empresa: [], relatorios_salvos: [] };
  events = []; backups = []; backupError = false;
  m.uid.mockResolvedValue('user');
  m.queue.mockResolvedValue([]);
  m.read.mockResolvedValue([{ id: 'p1', foto_data_url: original, descricao: 'Preservada', preco: 99 }]);
  m.write.mockResolvedValue(undefined);
  m.salvar.mockImplementation(async (_blob: Blob, hash: string) => { events.push('conferido'); return `storage:arquivos/user/legado/${hash}.jpg`; });
  m.from.mockImplementation((table: string) => {
    const query = {
      select: () => query, eq: () => query, order: () => query,
      range: async (from: number, to: number) => ({ data: structuredClone((rows[table] ?? []).slice(from, to + 1)), error: null }),
      upsert: async (value: Record<string, unknown>) => { events.push('backup'); backups.push(value); return { error: backupError ? new Error('Backup failed') : null }; },
    };
    return query;
  });
  m.rpc.mockImplementation(async (_name: string, args: Record<string, unknown>) => {
    events.push('substituir');
    const row = rows[String(args['p_tabela'])]?.find(row => row['id'] === args['p_id']);
    if (!row) return { data: false, error: null };
    const campo = String(args['p_campo']);
    const path = args['p_path'] as string[];
    if (!path.length) row[campo] = args['p_ref'];
    else {
      let target = row[campo] as Record<string, unknown>;
      for (const part of path.slice(0, -1)) target = target[part] as Record<string, unknown>;
      target[path[path.length - 1]!] = args['p_ref'];
    }
    return { data: true, error: null };
  });
});

test('backs up original and verifies upload before directed substitution; preserves other cached fields', async () => {
  const result = await migrarArquivosLegados(() => {});
  expect(events).toEqual(['backup', 'conferido', 'substituir']);
  expect(backups[0]?.['data_url']).toBe(original);
  expect(m.rpc.mock.calls[0]?.[1]).toMatchObject({ p_campo: 'foto_data_url', p_path: [], p_original: original });
  expect(result.migrados).toBe(1);
  expect(m.write.mock.calls[0]?.[1]).toEqual([expect.objectContaining({ descricao: 'Preservada', preco: 99, foto_data_url: expect.stringContaining('storage:') })]);
});
test('does not upload or substitute when backup fails', async () => {
  backupError = true;
  expect((await migrarArquivosLegados(() => {})).falhas).toBe(1);
  expect(m.salvar).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
  expect(rows['pecas']?.[0]?.['foto_data_url']).toBe(original);
});
test('does not replace original when download verification fails', async () => {
  m.salvar.mockRejectedValueOnce(new Error('Conferência falhou'));
  expect((await migrarArquivosLegados(() => {})).falhas).toBe(1);
  expect(m.rpc).not.toHaveBeenCalled();
  expect(rows['pecas']?.[0]?.['foto_data_url']).toBe(original);
});
test('deduplicates identical data URLs across records', async () => {
  rows['pecas']!.push({ id: 'p2', foto_data_url: original });
  const result = await migrarArquivosLegados(() => {});
  expect(result.migrados).toBe(2);
  expect(m.salvar).toHaveBeenCalledOnce();
  expect(backups).toHaveLength(2);
  expect(rows['pecas']?.[0]?.['foto_data_url']).toBe(rows['pecas']?.[1]?.['foto_data_url']);
});
test('ignores storage references and is idempotent after completion', async () => {
  await migrarArquivosLegados(() => {});
  m.salvar.mockClear(); m.rpc.mockClear();
  const result = await migrarArquivosLegados(() => {});
  expect(result.total).toBe(0);
  expect(m.salvar).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
});
test('skips queued records before backup', async () => {
  m.queue.mockResolvedValue([{ entity: 'pecas', recordId: 'p1' } as QueueItem]);
  expect((await migrarArquivosLegados(() => {})).ignorados).toBe(1);
  expect(backups).toHaveLength(0);
  expect(m.rpc).not.toHaveBeenCalled();
});
test('skips parts belonging to queued appointments or quotes', async () => {
  rows['pecas'] = [];
  rows['apontamento_pecas'] = [{ id: 'a1', apontamento_id: 'a', foto_data_url: original }];
  rows['orcamento_itens'] = [{ id: 'o1', orcamento_id: 'o', foto_data_url: original }];
  m.queue.mockResolvedValue([{ entity: 'apontamentos', recordId: 'a' }, { entity: 'orcamentos', recordId: 'o' }]);
  expect((await migrarArquivosLegados(() => {})).ignorados).toBe(2);
  expect(m.salvar).not.toHaveBeenCalled();
});
test('migrates string and object attachments and a part photo by exact JSON paths', async () => {
  rows['pecas'] = [];
  rows['relatorios_salvos'] = [{ id: 'r', observacao_relatorio: 'Não mudar', pecas_snapshot: [{ foto_data_url: original }], despesas_snapshot: [{ valor: 20, anexos: [original, { tipo: 'imagem', nome: 'foto', conteudo: original }] }] }];
  const result = await migrarArquivosLegados(() => {});
  expect(result.migrados).toBe(3);
  expect(backups.map(b => b['caminho'])).toEqual(['pecas_snapshot[0].foto_data_url', 'despesas_snapshot[0].anexos[0]', 'despesas_snapshot[0].anexos[1].conteudo']);
  expect(m.rpc.mock.calls.map(call => call[1]['p_path'])).toEqual([['0', 'foto_data_url'], ['0', 'anexos', '0'], ['0', 'anexos', '1', 'conteudo']]);
  expect(rows['relatorios_salvos']?.[0]?.['observacao_relatorio']).toBe('Não mudar');
  expect(m.salvar).toHaveBeenCalledOnce();
});
test('rechecks the queue after upload, before substitution', async () => {
  m.queue.mockResolvedValueOnce([]).mockResolvedValue([{ entity: 'pecas', recordId: 'p1' }]);
  expect((await migrarArquivosLegados(() => {})).ignorados).toBe(1);
  expect(m.rpc).not.toHaveBeenCalled();
});
test('can interrupt without substitution and resume later', async () => {
  const controller = new AbortController();
  m.salvar.mockImplementationOnce(async () => { controller.abort(); return 'storage:arquivos/user/legado/a.jpg'; });
  expect((await migrarArquivosLegados(() => {}, { signal: controller.signal })).interrompido).toBe(true);
  expect(m.rpc).not.toHaveBeenCalled();
  expect((await migrarArquivosLegados(() => {})).migrados).toBe(1);
});
test('only starts online and inventory reports exact decoded bytes', async () => {
  expect(await contarArquivosLegados()).toEqual({ total: 1, bytes: 1 });
  vi.stubGlobal('navigator', { onLine: false });
  await expect(migrarArquivosLegados(() => {})).rejects.toThrow('internet');
});
test('extracts all six legacy locations without treating storage references as originals', () => {
  expect(extrairArquivosLegados('dados_empresa', { id: 'e', logo_data_url: original })[0]?.campo).toBe('logo_data_url');
  expect(extrairArquivosLegados('pecas', { id: 'p', foto_data_url: 'storage:arquivos/user/a.jpg' })).toEqual([]);
});

test('a failed item remains original while the next item migrates', async () => {
  rows['pecas']!.push({ id: 'p2', foto_data_url: 'data:image/jpeg;base64,Yg==' });
  m.salvar.mockRejectedValueOnce(new Error('Conferência falhou'));
  const result = await migrarArquivosLegados(() => {});
  expect(result.falhas).toBe(1);
  expect(result.migrados).toBe(1);
  expect(rows['pecas']?.[0]?.['foto_data_url']).toBe(original);
  expect(rows['pecas']?.[1]?.['foto_data_url']).toContain('storage:');
});
test('a concurrent field change is ignored instead of replacing the whole record', async () => {
  m.rpc.mockResolvedValueOnce({ data: false, error: null });
  const result = await migrarArquivosLegados(() => {});
  expect(result.ignorados).toBe(1);
  expect(result.migrados).toBe(0);
  expect(m.write).not.toHaveBeenCalled();
});
