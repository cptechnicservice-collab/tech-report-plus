import type { ApontamentoComCliente } from './apontamentos';
import type { RelatorioSalvo } from './relatorios';
import { apontamentoAlterado, normalizarApontamento } from './apontamento-alterado';
import { assinaturaAlerta } from './alertas';
import { arredondarCentavos, calcularValoresPeriodo } from './financeiro';
type RelatorioAlerta = Partial<Pick<RelatorioSalvo,'apontamentos_snapshot'|'valores_snapshot'|'cotacao_usd'|'cotacao_data'|'total_servicos'|'alertas_confirmados'>>;
/** Compare only the saved selection, never other appointments in its date range. */
export function alertaApontamentosRelatorio(relatorio: RelatorioAlerta, atuais: ApontamentoComCliente[]) {
  if (!relatorio.apontamentos_snapshot?.length || !relatorio.valores_snapshot) return null;
  const porId = new Map(atuais.map(a => [a.id,a]));
  const alterados = relatorio.apontamentos_snapshot.filter(a => {
    const atual = porId.get(a.id);
    return !atual || apontamentoAlterado(a,atual);
  });
  if (!alterados.length) return null;
  const selecionados = relatorio.apontamentos_snapshot.flatMap(a => { const atual = porId.get(a.id); return atual ? [atual] : []; });
  const assinatura = `rel:${assinaturaAlerta(relatorio.apontamentos_snapshot.map(a => [a.id,porId.has(a.id) ? normalizarApontamento(porId.get(a.id)!) : null]))}`;
  const tabela = relatorio.valores_snapshot.find(v => v.tabela_usada)?.tabela_usada ?? 'auto';
  const novo = calcularValoresPeriodo(selecionados,relatorio.valores_snapshot,{tabela,cotacaoUsd:relatorio.cotacao_usd ?? null,cotacaoData:relatorio.cotacao_data ?? null});
  return { assinatura, confirmado:(relatorio.alertas_confirmados ?? []).includes(assinatura),
    diferenca:arredondarCentavos(novo.totalGeral-(relatorio.total_servicos ?? 0)),
    alterados:alterados.filter(a => porId.has(a.id)).length,excluidos:alterados.filter(a => !porId.has(a.id)).length };
}
