import { describe, expect, test } from "vitest";
import { apontamentosEmRelatorios, apontamentosSelecionados, periodoDosApontamentos, podeSelecionarApontamento, type RelatorioComApontamentos } from "@/lib/relatorios";
import { calcularValoresPeriodo, type ValorVigencia } from "@/lib/financeiro";
import type { ApontamentoComCliente } from "@/lib/apontamentos";

function apontamento(id: string, cliente_id = "cliente-a", data = "2026-12-10"): ApontamentoComCliente {
  return {
    id, cliente_id, data, clientes: null, maquina_servico: null,
    viagem_ida_saida: null, viagem_ida_chegada: null, trabalho_inicio: "08:00", trabalho_fim: "09:00",
    intervalo_inicio: null, intervalo_fim: null, viagem_volta_saida: null, viagem_volta_chegada: null,
    km_inicial: null, km_final: null, km_total: 10, km_ida: null, km_volta: null,
    observacoes: null, diaria_tipo: "nenhuma", pedagio: 0, outras_despesas: 0,
    outras_despesas_descricao: null, sync_status: "synced", synced_at: null,
    external_row_id: null, created_at: data, updated_at: data, user_id: "user",
  };
}

const tarifa: ValorVigencia = {
  id: "tarifa", vigencia: "2026-01-01", valor_hora_trabalhada: 100,
  valor_hora_viagem: 50, valor_km: 2, valor_diaria_inteira: 120,
  valor_meia_diaria: 60, created_at: "2026-01-01", updated_at: "2026-01-01", user_id: "user",
};

describe("Vínculos de apontamentos com relatórios", () => {
  test("mapeia somente relatórios confirmados e mantém o primeiro vínculo", () => {
    const relatorios: RelatorioComApontamentos[] = [
      { id: "r1", numero_relatorio: "RT-2026-UM", status_relatorio: "pendente", apontamentos_snapshot: [{ id: "a1" }] },
      { id: "r2", numero_relatorio: "RT-2026-DOIS", status_relatorio: "concluido", apontamentos_snapshot: [{ id: "a1" }, { id: "a2" }] },
      { id: "r3", numero_relatorio: "RT-2026-ORCAMENTO", status_relatorio: "orcamento_nao_confirmado", apontamentos_snapshot: [{ id: "a3" }] },
    ];
    const mapa = apontamentosEmRelatorios(relatorios);
    expect(mapa.get("a1")).toEqual({ relatorioId: "r1", numero_relatorio: "RT-2026-UM" });
    expect(mapa.get("a2")?.relatorioId).toBe("r2");
    expect(mapa.has("a3")).toBe(false);
  });
});

describe("Seleção para um relatório novo", () => {
  test("trava a seleção no cliente do primeiro apontamento", () => {
    const selecionados = [apontamento("a1")];
    expect(podeSelecionarApontamento(selecionados, apontamento("a2"))).toBe(true);
    expect(podeSelecionarApontamento(selecionados, apontamento("b1", "cliente-b"))).toBe(false);
    expect(podeSelecionarApontamento([], apontamento("b1", "cliente-b"))).toBe(true);
  });

  test("deriva o período pelas datas mínima e máxima", () => {
    expect(periodoDosApontamentos([
      apontamento("a2", "cliente-a", "2026-12-20"),
      apontamento("a1", "cliente-a", "2026-12-03"),
      apontamento("a3", "cliente-a", "2026-12-12"),
    ])).toEqual({ inicio: "2026-12-03", fim: "2026-12-20" });
    expect(periodoDosApontamentos([])).toBeNull();
  });

  test("calcula somente os apontamentos marcados", () => {
    const todos = [apontamento("a1"), apontamento("a2", "cliente-a", "2026-12-11")];
    const marcados = apontamentosSelecionados(todos, new Set(["a2"]));
    const resultado = calcularValoresPeriodo(marcados, [tarifa]);
    expect(marcados.map((item) => item.id)).toEqual(["a2"]);
    expect(resultado.horasTrabalhadas).toBe(60);
    expect(resultado.km).toBe(10);
    expect(resultado.totalGeral).toBe(120);
  });
});
