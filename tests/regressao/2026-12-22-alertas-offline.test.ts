import { beforeEach,expect,test,vi } from 'vitest';
const m=vi.hoisted(()=>({read:vi.fn(),write:vi.fn(),queue:vi.fn(),from:vi.fn(),pending:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:m.from}}));
vi.mock('@/lib/offline.cache',()=>({readCached:m.read,writeCached:m.write,offlineCacheKeys:{relatorios:'relatorios-salvos'}}));
vi.mock('@/lib/offline.queue',()=>({enqueue:m.queue,requireUserId:async()=> 'test-user',getQueueItems:m.pending,isRecordPending:async()=>false}));
vi.mock('@/lib/offline.utils',()=>({isOffline:()=>true,isNetworkError:()=>false,timeoutSignal:()=>AbortSignal.timeout(1000)}));
import {saveApontamentoOffline,saveRelatorioOffline} from '@/lib/offline.records';
import {fetchRelatoriosComApontamentos} from '@/lib/relatorios';
import type {ApontamentoComCliente} from '@/lib/apontamentos';
import type {RelatorioSalvo} from '@/lib/relatorios';
beforeEach(()=>{vi.clearAllMocks();m.read.mockResolvedValue([]);m.pending.mockResolvedValue([]);});
test('confirmação do horário entra na fila e no cache do apontamento',async()=>{
 const a={id:'a',cliente_id:'c',data:'2026-12-22',trabalho_inicio:'08:00',trabalho_fim:'09:00',alertas_confirmados:['hor:teste']} as ApontamentoComCliente;
 const result=await saveApontamentoOffline(a);
 expect(result.queued).toBe(true);expect(result.record.alertas_confirmados).toEqual(['hor:teste']);
 expect(m.queue.mock.calls[0]?.[0].payload.alertas_confirmados).toEqual(['hor:teste']);
 expect(m.write.mock.calls[0]?.[1][0].alertas_confirmados).toEqual(['hor:teste']);
 expect(m.from).not.toHaveBeenCalled();
});
test('Manter relatório congela todos os valores e snapshots, inclusive frações legadas',async()=>{
 const r={id:'r',total_servicos:100.005,total_pecas:0,total_despesas:0,total_geral:100.005,financeiro_snapshot:{totalGeral:100.005},apontamentos_snapshot:[{id:'a'}],valores_snapshot:[],pecas_snapshot:[],cliente_snapshot:{id:'c'},alertas_confirmados:['rel:teste']} as unknown as RelatorioSalvo;
 const original=structuredClone(r);
 const result=await saveRelatorioOffline(r);
 expect(result.record.total_geral).toBe(100.005);expect(result.record.financeiro_snapshot).toEqual(original.financeiro_snapshot);
 expect(m.queue.mock.calls[0]?.[0].payload.alertas_confirmados).toEqual(['rel:teste']);
 expect(m.queue.mock.calls[0]?.[0].payload.total_geral).toBe(100.005);
 expect(m.write.mock.calls[0]?.[1][0].alertas_confirmados).toEqual(['rel:teste']);expect(r).toEqual(original);
});
test('consulta de vínculos não perde confirmação pendente nem restaura relatório excluído offline',async()=>{
 const local={id:'r',numero_relatorio:'RT',status_relatorio:'pendente',apontamentos_snapshot:[{id:'a'}],alertas_confirmados:['rel:teste']};
 m.read.mockResolvedValue([local]);m.pending.mockResolvedValue([{entity:'relatorios_salvos',recordId:'r',action:'upsert'},{entity:'relatorios_salvos',recordId:'deleted',action:'delete'}]);
 const range=vi.fn().mockResolvedValueOnce({data:[{...local,alertas_confirmados:[]},{id:'deleted'}],error:null}).mockResolvedValue({data:[],error:null});
 m.from.mockReturnValue({select:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),range});
 expect(await fetchRelatoriosComApontamentos()).toEqual([local]);
});
