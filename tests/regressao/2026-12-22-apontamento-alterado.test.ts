import {expect,test,vi} from 'vitest';
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
import {apontamentoAlterado} from '@/components/ApontamentoForm';
import type {Apontamento} from '@/lib/apontamentos';
test('formatos equivalentes e campos antigos não causam falso alerta; km legado alterado causa',()=>{
 const a={id:'a',data:'2026-12-01',trabalho_inicio:'08:00',trabalho_fim:'09:00',km_total:100} as Apontamento;
 expect(apontamentoAlterado(a,{...a,trabalho_inicio:'08:00:00',km_total:'100',cliente_final:null,diaria_moeda:'BRL',despesas_moeda:'BRL'} as unknown as Apontamento)).toBe(false);
 expect(apontamentoAlterado({...a,km_ida:10,km_inicial:100,km_final:200},{...a,km_ida:10,km_inicial:100,km_final:250})).toBe(true);
});

test('relatório detecta excluído e alterado com preços congelados e confirmação expira',async()=>{
 const lib=await import('@/lib/relatorios');
 const alerta=(lib as unknown as {alertaApontamentosRelatorio:(r:import('@/lib/relatorios').RelatorioSalvo,a:import('@/lib/apontamentos').ApontamentoComCliente[])=>{diferenca:number;assinatura:string;confirmado:boolean;excluidos:number}|null}).alertaApontamentosRelatorio;
 const dia={id:'a',data:'2026-12-01',cliente_id:'c',trabalho_inicio:'08:00',trabalho_fim:'09:00'} as import('@/lib/apontamentos').ApontamentoComCliente;
 const r={apontamentos_snapshot:[dia],valores_snapshot:[{id:'v',vigencia:'2026-01-01',valor_hora_trabalhada:100,valor_hora_viagem:0,valor_km:0,valor_diaria_inteira:0,valor_meia_diaria:0}],total_servicos:100,status_relatorio:'pendente'} as import('@/lib/relatorios').RelatorioSalvo;
 expect(alerta(r,[dia])).toBe(null);
 const mudou=alerta(r,[{...dia,trabalho_fim:'10:00'}])!;
 expect(mudou.diferenca).toBe(100);
 expect(alerta({...r,alertas_confirmados:[mudou.assinatura]},[{...dia,trabalho_fim:'10:00'}])?.confirmado).toBe(true);
 expect(alerta({...r,alertas_confirmados:[mudou.assinatura]},[{...dia,trabalho_fim:'11:00'}])?.confirmado).toBe(false);
 expect(alerta(r,[])?.excluidos).toBe(1);expect(alerta(r,[])?.diferenca).toBe(-100);
 expect(r.total_servicos).toBe(100);
});

test('revisar seleção salva exclui apontamento desmarcado e aceita remoção de todos sem alterar original',async()=>{
 const {reconstruirRelatorio}=await import('@/lib/relatorios');
 const dia={id:'a',data:'2026-12-01',cliente_id:'c',trabalho_inicio:'08:00',trabalho_fim:'09:00'} as import('@/lib/apontamentos').ApontamentoComCliente;
 const r={id:'r',cliente_id:'c',cliente_snapshot:{id:'c'},inicio:'2026-12-01',fim:'2026-12-01',apontamentos_snapshot:[dia],valores_snapshot:[{id:'v',vigencia:'2026-01-01',valor_hora_trabalhada:100,valor_hora_viagem:0,valor_km:0,valor_diaria_inteira:0,valor_meia_diaria:0}],total_servicos:100,total_geral:100,total_despesas:0,desconto:0,pecas_snapshot:[],status_relatorio:'pendente',valor_recebido:0} as unknown as import('@/lib/relatorios').RelatorioSalvo;
 const copia=structuredClone(r);
 const revisto=reconstruirRelatorio(r,[{...dia,trabalho_fim:'10:00'},{...dia,id:'nao-selecionado'}],[],{somenteSelecionados:true});
 expect(revisto.apontamentos_snapshot.map(a=>a.id)).toEqual(['a']);expect(revisto.total_geral).toBe(200);
 expect(reconstruirRelatorio(r,[],[],{somenteSelecionados:true}).total_geral).toBe(0);expect(r).toEqual(copia);
});
