import { expect, test } from "vitest";
import * as desempenho from "@/lib/desempenho";
import { agruparMaquinas } from "@/lib/maquinas";
import { SEM_REVISAO } from "@/lib/offline.versao";
import type { RelatorioResumo, RelatorioSalvo } from "@/lib/relatorios";
import type { ApontamentoComCliente } from "@/lib/apontamentos";
import type { TotaisFinanceiros } from "@/lib/financeiro";

const periodo = { tipo: "mensal", valor: "2026-12" } as const;
const financeiro = { horasTrabalhadas: 120, horasViagem: 30, valorTrabalho: 160, pedagios: 0, outrasDespesas: 0 } as TotaisFinanceiros;
const resumo = { id: "r-ficticio", cliente_id: "c-ficticio", cliente_nome: "CLIENTE FICTÍCIO", inicio: "2026-12-01", fim: "2026-12-20", total_geral: 200, total_despesas: 0, valor_recebido: 50, data_recebimento: "2026-12-21", parcelas: [], status_relatorio: "aguardando_pagamento", pagamento_status: "pendente", updated_at: "2026-12-27T20:00:00Z" } as RelatorioResumo;
const detalhe = (revisao: string) => ({ ...resumo, total_geral: 100, valor_recebido: 10, fim: "2026-11-20", updated_at: revisao, financeiro_snapshot: financeiro, apontamentos_snapshot: [] }) as unknown as RelatorioSalvo;
const compor = desempenho.comporFonteDesempenho;
for (const revisao of ["2026-12-01T00:00:00Z", SEM_REVISAO]) test(`detalhe ${revisao} não substitui resumo novo nem disponibiliza horas antigas`, () => {
  const fonte = compor({ ...resumo, financeiro_snapshot: financeiro, apontamentos_snapshot: [] } as RelatorioResumo, detalhe(revisao));
  const total = desempenho.resumoDesempenho([fonte], [], [], periodo, "2026-12-27");
  expect([total.faturamento, total.recebido, total.aReceber]).toEqual([200, 50, 150]);
  expect([total.horasTrabalhadas, total.horasViagem, total.receitaHora]).toEqual([null, null, null]);
  expect(desempenho.rankingClientes([fonte], periodo)[0]).toMatchObject({ faturamento: 200, pendencia: 150 });
  expect(desempenho.evolucaoMensal([fonte], [], [], periodo, 6, "2026-12-27").at(-1)).toMatchObject({ faturamento: 200, recebido: 50 });
});
test("detalhe da mesma revisão fornece apenas snapshots, nunca valores do resumo", () => {
  const fonte = compor(resumo, detalhe(resumo.updated_at));
  const total = desempenho.resumoDesempenho([fonte], [], [], periodo, "2026-12-27");
  expect([total.faturamento, total.recebido, total.aReceber, total.horasTrabalhadas, total.horasViagem, total.receitaHora]).toEqual([200, 50, 150, 120, 30, 80]);
});
test("ID divergente, ausência de detalhe e sentinela coincidente não reutilizam snapshots extras", () => {
  const extra = { ...resumo, financeiro_snapshot: financeiro, apontamentos_snapshot: [] } as RelatorioResumo;
  for (const fonte of [compor(extra), compor(extra, { ...detalhe(resumo.updated_at), id: "outro" }), compor({ ...extra, updated_at: SEM_REVISAO }, detalhe(SEM_REVISAO))]) {
    expect(fonte.financeiro_snapshot).toBeUndefined(); expect(fonte.apontamentos_snapshot).toBeUndefined();
  }
});
test("falha sem cache de relatórios ou avulsos não vira recebido zero confirmado", () => {
  const calcular = desempenho.resumoDesempenho;
  const semRelatorios = calcular([], [], [], periodo, "2026-12-27", { relatorios: false, avulsos: true });
  expect([semRelatorios.faturamento, semRelatorios.recebido, semRelatorios.aReceber, semRelatorios.horasTrabalhadas, semRelatorios.despesas]).toEqual([null, null, null, null, null]);
  const semAvulsos = calcular([compor(resumo, detalhe(resumo.updated_at))], [], [], periodo, "2026-12-27", { relatorios: true, avulsos: false });
  expect(semAvulsos.recebido).toBeNull(); expect(semAvulsos.faturamento).toBe(200); expect(semAvulsos.aReceber).toBe(150);
});
const apontamento = (id: string, local: string | null, pagador = "pagador", serie = "001") => ({ id, cliente_id: pagador, cliente_final: local, numero_serie: serie, maquina_servico: "Máquina fictícia", data: "2026-12-27", created_at: "2026-12-27" }) as ApontamentoComCliente;
test("mesma série em locais diferentes ou pagadores diferentes não junta máquinas", () => {
  expect(agruparMaquinas([apontamento("a1", "LOCAL A"), apontamento("a2", "LOCAL B"), apontamento("a3", "LOCAL A", "outro")])).toHaveLength(3);
});
test("mesma série textual e mesmo local normalizado agrupa sem perder zeros", () => {
  const grupos = agruparMaquinas([apontamento("a1", "Local A"), apontamento("a2", " LOCAL A "), apontamento("a3", "LOCAL A", "pagador", "1"), apontamento("a4", null), apontamento("a5", "LOCAL A", "pagador", "abc"), apontamento("a6", "LOCAL A", "pagador", "ABC")]);
  expect(grupos).toHaveLength(5); expect(grupos.find((g) => g.serie === "001" && g.apontamentos.length === 2)?.apontamentos).toHaveLength(2);
});
