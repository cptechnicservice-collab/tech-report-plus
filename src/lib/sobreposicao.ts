import { toMinutes, type ApontamentoComCliente } from './apontamentos';
import { assinaturaAlerta } from './alertas';
type Entrada = Partial<ApontamentoComCliente> & { id: string; data: string };
export type SegmentoHorario = { apontamentoId: string; cliente: string; data: string; tipo: 'Ida' | 'Trabalho' | 'Volta'; inicio: number; fim: number; horario: string; assinatura: string; confirmados: string[] };
export type ConflitoHorario = { a: SegmentoHorario; b: SegmentoHorario; minutos: number; assinatura: string; confirmado: boolean };
function segmentos(a: Entrada): SegmentoHorario[] {
  const base = Date.parse(`${a.data}T00:00:00Z`) / 60000;
  if (!Number.isFinite(base)) return [];
  const pares = [['Ida',a.viagem_ida_saida,a.viagem_ida_chegada],['Trabalho',a.trabalho_inicio,a.trabalho_fim],['Volta',a.viagem_volta_saida,a.viagem_volta_chegada]] as const;
  const trabalhoInicio = toMinutes(a.trabalho_inicio);
  const trabalhoFim = toMinutes(a.trabalho_fim);
  return pares.flatMap(([tipo, inicio, fim]) => {
    const i = toMinutes(inicio), f = toMinutes(fim);
    if (i === null || f === null || i === f) return [];
    const diaVolta = tipo === 'Volta' && trabalhoInicio !== null && trabalhoFim !== null && trabalhoFim < trabalhoInicio && i <= trabalhoFim ? 1440 : 0;
    const start = base + i + diaVolta;
    const end = base + f + diaVolta + (f < i ? 1440 : 0);
    let trechos = [[start,end]];
    if (tipo === 'Trabalho') {
      const ii = toMinutes(a.intervalo_inicio), ff = toMinutes(a.intervalo_fim);
      if (ii !== null && ff !== null && ii !== ff) {
        const offset = f < i && ii < i ? 1440 : 0;
        const pausaInicio = base + ii + offset;
        const pausaFim = base + ff + offset + (ff < ii ? 1440 : 0);
        trechos = [[start,Math.min(end,pausaInicio)],[Math.max(start,pausaFim),end]];
      }
    }
    const assinatura = assinaturaAlerta([a.data,tipo,inicio?.slice(0,5),fim?.slice(0,5),tipo === 'Trabalho' ? [a.intervalo_inicio?.slice(0,5),a.intervalo_fim?.slice(0,5)] : null]);
    return trechos.filter(([s,e]) => s !== undefined && e !== undefined && e > s).map(([s,e]) => ({ apontamentoId:a.id,cliente:a.clientes?.nome ?? a.cliente_id ?? 'Cliente',data:a.data,tipo,inicio:s!,fim:e!,horario:`${inicio?.slice(0,5)}–${fim?.slice(0,5)}`,assinatura,confirmados:a.alertas_confirmados ?? [] }));
  });
}
export function detectarSobreposicoes(apontamentos: Entrada[]): ConflitoHorario[] {
  const lista = apontamentos.flatMap(segmentos).sort((a,b) => a.inicio - b.inicio);
  const conflitos = new Map<string,ConflitoHorario>();
  for (let i=0;i<lista.length;i++) {
    const a=lista[i]!;
    for (let j=i+1;j<lista.length;j++) {
      const b=lista[j]!;
      if (b.inicio >= a.fim) break;
      if (a.apontamentoId === b.apontamentoId && a.tipo === b.tipo) continue;
      const minutos=Math.min(a.fim,b.fim)-Math.max(a.inicio,b.inicio);
      if (minutos<=0) continue;
      const assinatura=`hor:${assinaturaAlerta([a.assinatura,b.assinatura].sort())}`;
      const anterior=conflitos.get(assinatura);
      conflitos.set(assinatura,{a,b,minutos:(anterior?.minutos??0)+minutos,assinatura,confirmado:a.confirmados.includes(assinatura)||b.confirmados.includes(assinatura)});
    }
  }
  return [...conflitos.values()];
}
export function conflitosNaoConfirmados(conflitos: ConflitoHorario[], id: string, confirmados: string[] = []) {
  return conflitos.filter(c => (c.a.apontamentoId===id||c.b.apontamentoId===id)&&!c.confirmado&&!confirmados.includes(c.assinatura));
}
