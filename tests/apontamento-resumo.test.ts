import { expect, test } from "vitest";
import { barraDoDia, semanaDe, usdDoApontamento } from "@/lib/apontamento-resumo";
import { caixaDoMes } from "@/lib/caixa-do-mes";
import type { RelatorioResumo } from "@/lib/relatorios";

test("desenha ida, trabalho com pausa e volta", () => {
  const barra = barraDoDia({ viagem_ida_saida: "07:00", viagem_ida_chegada: "07:30", trabalho_inicio: "07:30:00", trabalho_fim: "17:30", intervalo_inicio: "13:00", intervalo_fim: "14:00", viagem_volta_saida: "17:30", viagem_volta_chegada: "18:00" });
  expect(barra?.segmentos.map((item) => [item.tipo, item.de, item.ate])).toEqual([["viagem", 420, 450], ["trabalho", 450, 780], ["trabalho", 840, 1050], ["viagem", 1050, 1080]]);
  expect(barra).toMatchObject({ inicio: 420, fim: 1140, marcas: ["7h", "10h", "13h", "16h", "19h"] });
});
test("trabalho e volta depois da meia-noite ficam em sequência", () => {
  const barra = barraDoDia({ trabalho_inicio: "20:00", trabalho_fim: "02:00", intervalo_inicio: "00:00", intervalo_fim: "00:30", viagem_volta_saida: "02:00", viagem_volta_chegada: "03:00" });
  expect(barra?.segmentos.map((item) => [item.de, item.ate])).toEqual([[1200, 1440], [1470, 1560], [1560, 1620]]);
});
test("sem horários ou com horário incompleto não desenha", () => {
  expect(barraDoDia({})).toBeNull();
  expect(barraDoDia({ trabalho_inicio: "08:00", trabalho_fim: null })).toBeNull();
});
test("soma só a parte em dólar", () => {
  expect(usdDoApontamento({ diaria_tipo: "diaria", diaria_moeda: "USD", diaria_valor_usd: 45, despesas_moeda: "USD", outras_despesas: 8.3, pedagio: null })).toBe(53.3);
  expect(usdDoApontamento({ diaria_tipo: "nenhuma", diaria_moeda: "USD", diaria_valor_usd: 45, despesas_moeda: "BRL", outras_despesas: 8.3 })).toBe(0);
});
test("semana começa na segunda e atravessa o ano", () => {
  expect(semanaDe("2026-12-20")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
  expect(semanaDe("2027-01-01")[0]).toBe("2026-12-28");
  expect(semanaDe("")).toEqual([]);
});
test("atrasado conta no próprio mês e no atual, nunca em mês futuro", () => {
  const atrasado = { id: "r", cliente_nome: "X", total_geral: 80, valor_recebido: 0, parcelas: [], data_pagamento_prevista: "2026-11-30", status_relatorio: "aguardando_pagamento" } as unknown as RelatorioResumo;
  const previsto = (mes: string) => caixaDoMes([atrasado], mes, "2026-12-22").previsto.total;
  expect([previsto("2026-11"), previsto("2026-12"), previsto("2027-02")]).toEqual([80, 80, 0]);
});
