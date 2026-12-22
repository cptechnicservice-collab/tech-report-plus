import { expect, test } from "vitest";
import { barraDoDia } from "@/lib/apontamento-resumo";
import { conflitosNaoConfirmados, detectarSobreposicoes } from "@/lib/sobreposicao";

const noite = { id: "a", cliente_id: "c", data: "2026-12-01", trabalho_inicio: "20:00", trabalho_fim: "02:00" };
const manha = { id: "b", cliente_id: "d", data: "2026-12-01", trabalho_inicio: "02:30", trabalho_fim: "04:00" };

test("volta às 02:30 depois do trabalho noturno pertence ao dia seguinte", () => {
  const comVolta = { ...noite, viagem_volta_saida: "02:30", viagem_volta_chegada: "03:30" };
  expect(detectarSobreposicoes([comVolta, manha])).toEqual([]);
  expect(detectarSobreposicoes([comVolta, { ...manha, data: "2026-12-02" }])).toMatchObject([{ minutos: 60, a: { tipo: "Volta" } }]);
});
test("ida que atravessa a noite leva o trabalho para o dia seguinte", () => {
  const viagem = { id: "a", cliente_id: "c", data: "2026-12-13", viagem_ida_saida: "17:00", viagem_ida_chegada: "08:00", trabalho_inicio: "08:00", trabalho_fim: "12:00", intervalo_inicio: "10:00", intervalo_fim: "10:30", viagem_volta_saida: "12:00", viagem_volta_chegada: "13:00" };
  expect(detectarSobreposicoes([viagem, { ...manha, data: "2026-12-13", trabalho_inicio: "08:00", trabalho_fim: "17:00" }])).toEqual([]);
  expect(detectarSobreposicoes([viagem, { ...manha, data: "2026-12-14", trabalho_inicio: "08:00", trabalho_fim: "09:00" }])).toMatchObject([{ minutos: 60 }]);
  expect(barraDoDia(viagem)?.segmentos.map((item) => [item.tipo, item.de, item.ate])).toEqual([["viagem", 1020, 1920], ["trabalho", 1920, 2040], ["trabalho", 2070, 2160], ["viagem", 2160, 2220]]);
});
test("confirmar um conflito não esconde outro igual com um registro diferente", () => {
  const base = { cliente_id: "c", data: "2026-12-01", trabalho_inicio: "08:00", trabalho_fim: "10:00" };
  const novo = { ...base, id: "provisorio" }; const lista = [{ ...base, id: "x" }, { ...base, id: "y" }];
  const conflitos = conflitosNaoConfirmados(detectarSobreposicoes([novo, ...lista]), novo.id);
  expect(new Set(conflitos.map((item) => item.assinatura)).size).toBe(2);
  // The new record receives its final id after the user confirmed the first conflict.
  const salvo = { ...novo, id: "definitivo", alertas_confirmados: [conflitos[0]!.assinatura] };
  const depois = conflitosNaoConfirmados(detectarSobreposicoes([salvo, ...lista]), salvo.id, salvo.alertas_confirmados);
  expect(depois.map((item) => item.assinatura)).toEqual([conflitos[1]!.assinatura]);
  expect(conflitosNaoConfirmados(detectarSobreposicoes([salvo, ...lista]), "x")).toHaveLength(1);
});
