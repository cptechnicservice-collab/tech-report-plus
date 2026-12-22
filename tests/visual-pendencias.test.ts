import { afterEach, expect, test, vi } from "vitest";
import { ficaEscuro, lerAparencia, SCRIPT_APARENCIA } from "@/lib/aparencia";
import { listarPendencias, nomeCurto } from "@/lib/pendencias";
import type { RelatorioResumo } from "@/lib/relatorios";

afterEach(() => vi.unstubAllGlobals());
const hoje = "2026-12-22";
const relatorio = (id: string, dados: Partial<RelatorioResumo>) => ({
  id, cliente_nome: id, inicio: "2026-12-01", fim: "2026-12-05", total_geral: 100, valor_recebido: 0, parcelas: [], data_pagamento_prevista: null,
  status_relatorio: "aguardando_pagamento", pagamento_status: "pendente", created_at: "2026-12-06T00:00:00Z", ...dados,
}) as RelatorioResumo;
const listar = (relatorios: RelatorioResumo[], emRelatorio: { has: (id: string) => boolean } | undefined = new Set<string>(), apontamentos: Array<{ id: string; clientes: null }> = []) =>
  listarPendencias({ relatorios, emRelatorio, apontamentos, hoje });

test("ordena atrasado, hoje, sem relatório, sem data e a vencer; ignora pago e vencimento distante", () => {
  const lista = listar([
    relatorio("LONGE", { data_pagamento_prevista: "2027-01-06" }), relatorio("LOGO", { data_pagamento_prevista: "2026-12-26" }),
    relatorio("SEMDATA", { status_relatorio: "pendente" }), relatorio("HOJE", { data_pagamento_prevista: hoje }), relatorio("ATRASADO", { data_pagamento_prevista: "2026-12-21" }),
    relatorio("PAGO", { data_pagamento_prevista: "2026-12-20", valor_recebido: 100, pagamento_status: "pago", data_recebimento: "2026-12-20" }),
  ], new Set(["usado"]), [{ id: "usado", clientes: null }, { id: "livre", clientes: null }]);
  expect(lista.map((item) => item.titulo)).toEqual(["ATRASADO atrasado há 1 dia", "HOJE vence hoje", "1 apontamento sem relatório", "SEMDATA sem data de pagamento", "LOGO vence dia 26/12"]);
});
test("não acusa apontamentos sem relatório enquanto os vínculos carregam", () => {
  expect(listarPendencias({ relatorios: [], emRelatorio: undefined, apontamentos: [{ id: "a", clientes: null }], hoje })).toEqual([]);
});
test("encurta a razão social sem perder o nome", () => {
  expect(["HOMAG INDUSTRIA E COMERCIO DE MAQUINAS", "FÓRMICA PANAMÁ", "RIMO S/A INDUSTRIA", "Industrial Sul", "IND DE MOV CANCAO LTDA", "INDÚSTRIA E COMERCIO DE MOVEIS HENN LTDA", "MOVELMAR - INDUSTRIA DE MOVEIS LTDA", "MÓVEIS RUDNICK", "INDUSTRIA LTDA"].map(nomeCurto))
    .toEqual(["HOMAG", "FÓRMICA PANAMÁ", "RIMO", "Industrial Sul", "CANCAO", "HENN", "MOVELMAR", "MÓVEIS RUDNICK", "INDUSTRIA"]);
});
test("aparência automática segue o telefone e resiste a armazenamento bloqueado", () => {
  expect([ficaEscuro("automatico", true), ficaEscuro("automatico", false), ficaEscuro("claro", true), ficaEscuro("escuro", false)]).toEqual([true, false, false, true]);
  vi.stubGlobal("window", { localStorage: { getItem: () => { throw new Error("bloqueado"); } } });
  expect(lerAparencia()).toBe("automatico");
  const toggle = vi.fn();
  new Function("localStorage", "matchMedia", "document", SCRIPT_APARENCIA)({ getItem: () => "escuro" }, () => ({ matches: false }), { documentElement: { classList: { toggle } } });
  expect(toggle).toHaveBeenCalledWith("dark", true);
});
