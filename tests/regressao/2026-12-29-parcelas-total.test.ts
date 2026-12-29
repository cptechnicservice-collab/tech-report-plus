import { expect, test } from "vitest";
import { parcelasDoEstado, regenerar, type ParcelamentoState } from "@/components/ParcelamentoEditor";
import { ajustarParcelasNaoPagas, conferirParcelas, somaParcelas, type Parcela } from "@/lib/parcelas";

const estado: ParcelamentoState = {
  parcelar: true,
  quantidade: 2,
  primeiro: "2026-01-31",
  dataPrevista: "",
  parcelas: [
    { id: "parcela-paga", numero: 1, total: 2, valor: "50,00", vencimento: "2026-01-31", pago_em: "2026-02-01", forma_pagamento: "pix" },
    { id: "parcela-aberta", numero: 2, total: 2, valor: "50,00", vencimento: "2026-02-28", pago_em: null, forma_pagamento: null },
  ],
};

test("recalcular o total preserva a parcela paga e ajusta somente a parcela aberta", () => {
  const resultado = regenerar(estado, 150);
  expect(resultado.parcelas[0]).toMatchObject({ valor: "50,00", vencimento: "2026-01-31", pago_em: "2026-02-01" });
  expect(resultado.parcelas[1]?.valor).toBe("100,00");
  expect(somaParcelas(parcelasDoEstado(resultado))).toBe(150);
});


const parcelasNumericas: Parcela[] = [
  { id: "p1", numero: 1, total: 3, valor: 50, vencimento: "2026-01-31", pago_em: "2026-02-01", forma_pagamento: "pix" },
  { id: "p2", numero: 2, total: 3, valor: 50, vencimento: "2026-02-28", pago_em: null, forma_pagamento: null },
  { id: "p3", numero: 3, total: 3, valor: 50, vencimento: "2026-03-31", pago_em: null, forma_pagamento: null },
];

test("a conferência usa centavos e distribui a diferença somente entre parcelas não pagas", () => {
  const original = structuredClone(parcelasNumericas);
  const ajustadas = ajustarParcelasNaoPagas(parcelasNumericas, 160.10);
  expect(ajustadas[0]).toMatchObject({ valor: 50, vencimento: "2026-01-31", pago_em: "2026-02-01" });
  expect(ajustadas[1]?.valor).toBe(55.05);
  expect(ajustadas[2]?.valor).toBe(55.05);
  expect(conferirParcelas(160.10, ajustadas)).toMatchObject({ soma: 160.10, diferenca: 0, fecha: true });
  expect(parcelasNumericas).toEqual(original);
});

test("não cria valores negativos quando as parcelas pagas já superam o novo total", () => {
  const ajustadas = ajustarParcelasNaoPagas(parcelasNumericas, 40);
  expect(ajustadas).toEqual(parcelasNumericas);
  expect(conferirParcelas(40, ajustadas).fecha).toBe(false);
});
