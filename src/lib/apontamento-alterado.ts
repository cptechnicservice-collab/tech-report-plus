import type { Apontamento } from './apontamentos';
const horarios = ['viagem_ida_saida','viagem_ida_chegada','trabalho_inicio','trabalho_fim','intervalo_inicio','intervalo_fim','viagem_volta_saida','viagem_volta_chegada'] as const;
const numeros = ['km_inicial','km_final','km_total','km_ida','km_volta','pedagio','outras_despesas','diaria_valor_usd'] as const;
const textos = ['cliente_id','cliente_final','maquina_servico','numero_serie','observacoes','outras_despesas_descricao'] as const;
/** Only fields affecting report content/amounts; synchronization and confirmations are excluded. */
export function normalizarApontamento(a: Partial<Apontamento>) {
  return {
    data: a.data ?? '',
    usar_valores_cliente: a.usar_valores_cliente ?? false,
    diaria_tipo: a.diaria_tipo ?? 'nenhuma',
    diaria_moeda: a.diaria_moeda ?? 'BRL',
    despesas_moeda: a.despesas_moeda ?? 'BRL',
    ...Object.fromEntries(horarios.map(c => [c, a[c]?.slice(0,5) || null])),
    ...Object.fromEntries(numeros.map(c => [c, a[c] == null || String(a[c]) === '' ? null : Number(a[c])])),
    ...Object.fromEntries(textos.map(c => [c, a[c]?.trim() || null])),
  };
}
export function apontamentoAlterado(snapshot: Partial<Apontamento>, atual: Partial<Apontamento>): boolean {
  return JSON.stringify(normalizarApontamento(snapshot)) !== JSON.stringify(normalizarApontamento(atual));
}
