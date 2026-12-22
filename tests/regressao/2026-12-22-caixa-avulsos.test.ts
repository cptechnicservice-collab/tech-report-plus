import {expect,test} from 'vitest';
import {caixaDoMes} from '@/lib/caixa-do-mes';
import type {RelatorioResumo} from '@/lib/relatorios';
import type {RecebimentoAvulso} from '@/lib/recebimentos-avulsos';
import type {Cliente} from '@/lib/apontamentos';
test('Caixa recebido no mês inclui relatório 20.780 e avulso 2.275 com cliente',()=>{
 const rel={id:'r',cliente_nome:'A',total_geral:20780,valor_recebido:20780,data_recebimento:'2026-12-01',parcelas:[],status_relatorio:'concluido'} as RelatorioResumo;
 const av={id:'a',cliente_id:'c',valor:2275,data_recebimento:'2026-12-02'} as RecebimentoAvulso;
 const resultado=(caixaDoMes as unknown as (r:RelatorioResumo[],m:string,h:string,a:RecebimentoAvulso[],c:Cliente[])=>ReturnType<typeof caixaDoMes>)([rel],'2026-12','2026-12-22',[av],[{id:'c',nome:'CLIENTE AVULSO'} as Cliente]);
 expect(resultado.recebido.total).toBe(23055);
 expect(resultado.recebido.itens).toHaveLength(2);
 expect(resultado.recebido.itens.find(i=>i.avulso)?.clienteNome).toBe('CLIENTE AVULSO');
 expect(resultado.recebido.itens.find(i=>i.avulso)?.relatorio).toBeNull();
});
