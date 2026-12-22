import { expect,test } from 'vitest';
import { calcularValoresPeriodo,linhasRefeicoes } from '@/lib/financeiro';
test('almoço e janta USD não misturam almoço BRL 60 com janta 185,25',()=>{
 const f=calcularValoresPeriodo([{data:'2026-12-01',diaria_tipo:'inteira',diaria_moeda:'USD',diaria_valor_usd:45}],[],{cotacaoUsd:5.45});
 expect(linhasRefeicoes(f,{valor_diaria_inteira:120,valor_meia_diaria:60})).toEqual([{descricao:'Almoço + Janta (US$)',quantidade:1,unitario:245.25,total:245.25}]);
});
test('linhas mistas somam diárias e snapshots antigos continuam iguais',()=>{
 const f=calcularValoresPeriodo([{data:'2026-12-01',diaria_tipo:'meia'},{data:'2026-12-01',diaria_tipo:'janta',diaria_moeda:'USD',diaria_valor_usd:20}], [{id:'v',vigencia:'2026-01-01',valor_hora_trabalhada:0,valor_hora_viagem:0,valor_km:0,valor_diaria_inteira:120,valor_meia_diaria:60,created_at:'',updated_at:'',user_id:null}],{cotacaoUsd:5.45});
 expect(linhasRefeicoes(f).reduce((s,l)=>s+l.total,0)).toBe(f.valorDiarias);
 const antigo={diariasInteiras:1,meiasDiarias:0,valorDiariasInteiras:120,valorMeiasDiarias:0};
 expect(linhasRefeicoes(antigo,{valor_diaria_inteira:120,valor_meia_diaria:60}).map(l=>l.total)).toEqual([60,60]);
});

test('snapshot USD antigo não perde frações congeladas ao montar linhas',()=>{
 const antigo={diariasInteiras:1,meiasDiarias:0,valorDiariasInteiras:244.4445,valorMeiasDiarias:0,diariasUsd:[{data:'2026-12-01',tipo:'inteira',valor_usd:45,cotacao_usd:5.4321,valor_brl:244.4445}]};
 expect(linhasRefeicoes(antigo).reduce((v,l)=>v+l.total,0)).toBe(244.4445);
 expect(antigo.valorDiariasInteiras).toBe(244.4445);
});
