import { expect, test, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import * as financeiro from '@/lib/financeiro';
import { statusPagamento, saldoRelatorio } from '@/lib/relatorios';
import { relatorioComParcelas } from '@/lib/parcelas';
import { resumirDiariasUsd } from '@/lib/diarias-resumo';
import type { RelatorioSalvo } from '@/lib/relatorios';
const tarifa = { id:'v', vigencia:'2026-01-01', valor_hora_trabalhada:170, valor_hora_viagem:170, valor_km:1.005, valor_diaria_inteira:120, valor_meia_diaria:60, created_at:'', updated_at:'', user_id:null };
test('pagar o valor impresso de qualquer duração de cinco minutos não fica parcial', () => {
  for(let min=5;min<=720;min+=5){
    const f=financeiro.calcularValoresPeriodo([{data:'2026-12-01', trabalho_inicio:'00:00', trabalho_fim:`${String(Math.floor(min/60)).padStart(2,'0')}:${String(min%60).padStart(2,'0')}`}],[tarifa]);
    const impresso=Number(f.totalGeral.toFixed(2));
    expect(f.valorTrabalho).toBe(impresso);
    expect(statusPagamento(f.totalGeral,impresso)).toBe('pago');
    expect(saldoRelatorio({total_geral:f.totalGeral,valor_recebido:impresso})).toBe(0);
  }
});
test('conversão mista e categorias fecham em centavos para todas as cotações de 5 a 6', () => {
 for(let n=50000;n<=60000;n++){
  const cotacao=n/10000;
  const f=financeiro.calcularValoresPeriodo([{data:'2026-12-01',diaria_tipo:'inteira',diaria_moeda:'USD',diaria_valor_usd:45,despesas_moeda:'USD',outras_despesas:8.3}],[],{cotacaoUsd:cotacao});
  const resumo=resumirDiariasUsd(f.diariasUsd??[],f.despesasUsd??[]);
  const esperado=Math.floor((533*n+500)/1000)/100;
  expect(resumo.totalBrl).toBe(esperado);
  expect(f.totalGeral).toBe(esperado);
  expect(statusPagamento(f.totalGeral,esperado)).toBe('pago');
  expect(Math.round((f.valorTrabalho+f.valorViagem+f.valorKm+f.valorDiarias+f.pedagios+f.outrasDespesas)*100)).toBe(Math.round(f.totalGeral*100));
 }
});
test('arredondamento binário e categoria do período não arredondam cada dia',()=>{
 expect((financeiro as unknown as {arredondarCentavos:(v:number)=>number}).arredondarCentavos(1.005)).toBe(1.01);
 const dias=Array.from({length:3},()=>({data:'2026-12-01', trabalho_inicio:'08:00',trabalho_fim:'08:20'}));
 expect(financeiro.calcularValoresPeriodo(dias,[tarifa]).valorTrabalho).toBe(170);
});
test('uma de três parcelas pagas continua parcial e pagar valor impresso fecha legado',()=>{
 const base={total_geral:56.666666666,forma_pagamento:null} as RelatorioSalvo;
 const parcela={id:'p',numero:1,total:3,valor:18.89,vencimento:'2026-12-01',pago_em:'2026-12-01',forma_pagamento:null};
 expect(relatorioComParcelas(base,[parcela]).pagamento_status).toBe('parcial');
 expect(relatorioComParcelas(base,[{...parcela,valor:56.67}]).pagamento_status).toBe('pago');
 expect(base.total_geral).toBe(56.666666666);
});

test('linhas USD têm centavos inteiros e fechamento permanece no alvo com vários dias e tarifas BRL',()=>{
 for(let n=50000;n<=60000;n+=17){
  const f=financeiro.calcularValoresPeriodo([{data:'2026-12-01',diaria_tipo:'meia'},{data:'2026-12-02',diaria_tipo:'inteira',diaria_moeda:'USD',diaria_valor_usd:45,despesas_moeda:'USD',pedagio:3,outras_despesas:5.3},{data:'2026-12-03',diaria_tipo:'janta',diaria_moeda:'USD',diaria_valor_usd:20}], [tarifa],{cotacaoUsd:n/10000});
  const linhas=[...(f.diariasUsd??[]),...(f.despesasUsd??[])];
  const esperado=Math.floor((733*n+500)/1000)/100;
  expect(resumirDiariasUsd(f.diariasUsd??[],f.despesasUsd??[]).totalBrl).toBe(esperado);
  expect(f.totalGeral).toBe(financeiro.arredondarCentavos(esperado+60));
  for(const l of linhas) expect(Math.abs(l.valor_brl*100-Math.round(l.valor_brl*100))).toBeLessThan(1e-7);
 }
});
