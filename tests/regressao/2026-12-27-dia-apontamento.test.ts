import { expect, test } from "vitest";
import { outroDoDia } from "@/lib/apontamento-resumo";

const lista = [
  { id: "a", data: "2026-12-22" },
  { id: "b", data: "2026-12-21" },
  { id: "c", data: "2026-12-19" },
  { id: "d", data: "2026-12-19" },
];

test("tocar em outro dia abre o apontamento daquele dia, não o que estava aberto", () => {
  expect(outroDoDia(lista, "2026-12-21", "a")?.id).toBe("b");
});
test("dia vazio não devolve apontamento e o próprio dia não reabre o mesmo", () => {
  expect(outroDoDia(lista, "2026-12-23", "a")).toBeUndefined();
  expect(outroDoDia(lista, "2026-12-22", "a")).toBeUndefined();
});
test("dois apontamentos no mesmo dia se alternam", () => {
  expect(outroDoDia(lista, "2026-12-19", "a")?.id).toBe("c");
  expect(outroDoDia(lista, "2026-12-19", "c")?.id).toBe("d");
  expect(outroDoDia(lista, "2026-12-19", "d")?.id).toBe("c");
});
