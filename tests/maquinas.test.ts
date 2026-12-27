import { describe, expect, test } from "vitest";
import type { ApontamentoComCliente } from "@/lib/apontamentos";
import type { ApontamentoPeca } from "@/lib/apontamento-pecas";
import { agruparMaquinas, filtrarMaquinas, identidadeMaquina, locaisDaMaquina, pecasDaMaquina } from "@/lib/maquinas";

const apontamento = (overrides: Partial<ApontamentoComCliente>): ApontamentoComCliente => ({
  id: "a1", data: "2026-12-20", cliente_id: "pagador", cliente_final: null, numero_serie: null,
  maquina_servico: "Prensa fictícia", created_at: "2026-12-20T10:00:00Z", updated_at: "2026-12-20T10:00:00Z",
  clientes: { id: "pagador", nome: "PAGADOR FICTÍCIO" } as ApontamentoComCliente["clientes"],
  ...overrides,
} as ApontamentoComCliente);

describe("Histórico técnico por máquina com registros fictícios", () => {
  test("preserva zeros iniciais e não transforma série em número", () => {
    const grupos = agruparMaquinas([
      apontamento({ id: "a1", numero_serie: "001" }),
      apontamento({ id: "a2", numero_serie: "001", data: "2026-12-21" }),
      apontamento({ id: "a3", numero_serie: "1" }),
    ]);
    expect(grupos).toHaveLength(2);
    expect(grupos.find((grupo) => grupo.serie === "001")?.apontamentos).toHaveLength(2);
    expect(identidadeMaquina(apontamento({ numero_serie: "001" })).serie).toBe("001");
  });

  test("registros sem série ficam separados mesmo com a mesma identificação", () => {
    const grupos = agruparMaquinas([apontamento({ id: "a1" }), apontamento({ id: "a2" })]);
    expect(grupos).toHaveLength(2);
    expect(grupos.every((grupo) => grupo.chave.startsWith("sem-serie:"))).toBe(true);
  });

  test("mesmo pagador com clientes finais diferentes é pesquisável sem confundir local e pagador", () => {
    const grupos = agruparMaquinas([
      apontamento({ id: "a1", numero_serie: "A-01", cliente_final: "OBRA A" }),
      apontamento({ id: "a2", numero_serie: "B-01", cliente_final: "OBRA B" }),
    ]);
    expect(filtrarMaquinas(grupos, "obra a")).toHaveLength(1);
    expect(filtrarMaquinas(grupos, "pagador fictício")).toHaveLength(2);
    expect(filtrarMaquinas(grupos, "001")).toHaveLength(0);
  });

  test("locais e peças são derivados somente dos apontamentos do grupo", () => {
    const grupo = agruparMaquinas([apontamento({ id: "a1", numero_serie: "X", cliente_final: "LOCAL 1" }), apontamento({ id: "a2", numero_serie: "X", cliente_final: "LOCAL 2" })])[0]!;
    const pecas: ApontamentoPeca[] = [
      { id: "p1", apontamento_id: "a1", descricao: "Peça fictícia" } as ApontamentoPeca,
      { id: "p2", apontamento_id: "outro", descricao: "Não entra" } as ApontamentoPeca,
    ];
    expect(locaisDaMaquina(grupo).sort()).toEqual(["LOCAL 1", "LOCAL 2"]);
    expect(pecasDaMaquina(grupo, pecas).map((peca) => peca.id)).toEqual(["p1"]);
  });
});
