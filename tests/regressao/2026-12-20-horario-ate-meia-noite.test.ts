import { expect, it } from "vitest";
import { calcularTotais, diffMinutes, toMinutes } from "@/lib/apontamentos";

it("horário até 00:00 conta como meia-noite e soma a virada do dia", () => {
  expect(toMinutes("00:00")).toBe(0);
  expect(diffMinutes("22:00", "00:00")).toBe(120);
  expect(calcularTotais({ trabalho_inicio: "22:00", trabalho_fim: "00:00" }).trabalho).toBe(120);
});
