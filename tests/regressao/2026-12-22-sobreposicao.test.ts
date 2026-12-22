import {expect,test} from 'vitest';
import { detectarSobreposicoes, conflitosNaoConfirmados } from '@/lib/sobreposicao';
const a={id:'a',cliente_id:'c',data:'2026-12-01',trabalho_inicio:'08:00',trabalho_fim:'18:30'};
test('detecta trabalho e volta sobrepostos no mesmo apontamento sem bloquear',()=>{
 const conflitos=detectarSobreposicoes([{...a,viagem_volta_saida:'08:00',viagem_volta_chegada:'11:00'}]);
 expect(conflitos).toHaveLength(1);expect(conflitos[0]?.minutos).toBe(180);
 expect(conflitosNaoConfirmados(conflitos,'a',[conflitos[0]!.assinatura])).toHaveLength(0);
 const mudou=detectarSobreposicoes([{...a,viagem_volta_saida:'08:00',viagem_volta_chegada:'11:05'}]);
 expect(conflitosNaoConfirmados(mudou,'a',[conflitos[0]!.assinatura])).toHaveLength(1);
});
test('virada de meia-noite cruza clientes; encostar e intervalo não conflitam',()=>{
 expect(detectarSobreposicoes([{...a,trabalho_inicio:'23:00',trabalho_fim:'01:00'},{id:'b',cliente_id:'d',data:'2026-12-02',trabalho_inicio:'00:30',trabalho_fim:'02:00'}])[0]?.minutos).toBe(30);
 expect(detectarSobreposicoes([a,{id:'b',data:a.data,trabalho_inicio:'18:30',trabalho_fim:'19:00'}])).toHaveLength(0);
 expect(detectarSobreposicoes([{...a,trabalho_fim:'12:00',intervalo_inicio:'09:00',intervalo_fim:'10:00'},{id:'b',data:a.data,trabalho_inicio:'09:00',trabalho_fim:'10:00'}])).toHaveLength(0);
});

test('confirmar apontamento novo não volta a avisar apenas porque ganhou id ao salvar',()=>{
 const novo={...a,id:'novo',viagem_volta_saida:'08:00',viagem_volta_chegada:'11:00'};
 const assinatura=detectarSobreposicoes([novo])[0]!.assinatura;
 const salvo={...novo,id:'id-salvo',alertas_confirmados:[assinatura]};
 expect(conflitosNaoConfirmados(detectarSobreposicoes([salvo]),salvo.id,salvo.alertas_confirmados)).toHaveLength(0);
});
