import { describe, expect, test } from "vitest";
import { formatarIntervalosDatas, resumirDiariasUsd } from "@/lib/diarias-resumo";
import { calcularValoresPeriodo } from "@/lib/financeiro";

describe("Datas compactas", () => {
  test("consecutivas, isoladas e datas repetidas fora de ordem", () => {
    expect(formatarIntervalosDatas(["2026-12-19", "2026-12-15", "2026-12-13", "2026-12-14", "2026-12-16", "2026-12-17", "2026-12-13"]))
      .toBe("13 a 17/12 e 19/12");
    expect(formatarIntervalosDatas(["2026-12-01", "2026-12-03", "2026-12-05"])).toBe("01/12, 03/12 e 05/12");
  });
  test("virada de mês e ano não perde a identificação", () => {
    expect(formatarIntervalosDatas(["2026-11-30", "2026-12-01", "2026-12-02"])).toBe("30/11 a 02/12");
    expect(formatarIntervalosDatas(["2026-12-31", "2027-01-01"])).toBe("31/12/2026 a 01/01/2027");
  });
  test("datas inválidas e lista vazia", () => {
    expect(formatarIntervalosDatas(["2026-02-30", "inválida"])).toBe("");
    expect(formatarIntervalosDatas([])).toBe("");
  });
});

test("agrupa por valor USD, ordena e preserva os totais das linhas originais", () => {
  const linhas = [
    { data: "2026-12-13", tipo: "diaria", valor_usd: 50, cotacao_usd: 5.45, valor_brl: 272.5 },
    { data: "2026-12-14", tipo: "meia", valor_usd: 45, cotacao_usd: 5.45, valor_brl: 245.25 },
    { data: "2026-12-14", tipo: "janta", valor_usd: 45, cotacao_usd: 5.45, valor_brl: 245.25 },
  ];
  const copia = structuredClone(linhas);
  expect(resumirDiariasUsd(linhas)).toEqual({ dias: "13 a 14/12", quantidadeDias: 2,
    grupos: [{ valorUsd: 45, quantidade: 2, subtotalUsd: 90 }, { valorUsd: 50, quantidade: 1, subtotalUsd: 50 }],
    totalUsd: 140, despesasUsd: 0, descricaoDespesas: "", subtotalUsd: 140, totalBrl: 763 });
  expect(linhas).toEqual(copia);
});

test("mistura diária e despesas USD no mesmo subtotal e total em reais", () => {
  const financeiro = calcularValoresPeriodo([{ data: "2026-12-13", diaria_tipo: "diaria", diaria_moeda: "USD",
    diaria_valor_usd: 45, despesas_moeda: "USD", pedagio: 10, outras_despesas: 5, outras_despesas_descricao: "Uber" }], [], { cotacaoUsd: 5.5 });
  const resumo = resumirDiariasUsd(financeiro.diariasUsd ?? [], financeiro.despesasUsd ?? []);
  expect(resumo).toMatchObject({ totalUsd: 45, despesasUsd: 15, subtotalUsd: 60,
    descricaoDespesas: "Pedágio, Uber", totalBrl: 330 });
  expect(resumo.totalBrl).toBe(financeiro.valorDiarias + financeiro.pedagios + financeiro.outrasDespesas);
});

test("total BRL continua exatamente igual ao cálculo anterior, sem arredondar ou reconverter", () => {
  const apontamentos = [13, 14, 15, 16, 17, 19].map((dia) => ({ data: `2026-12-${dia}`, diaria_tipo: "diaria", diaria_moeda: "USD", diaria_valor_usd: 45 }));
  const financeiro = calcularValoresPeriodo(apontamentos, [], { cotacaoUsd: 5.45 });
  expect(resumirDiariasUsd(financeiro.diariasUsd ?? []).totalBrl).toBe(financeiro.valorDiarias);
  expect(resumirDiariasUsd(financeiro.diariasUsd ?? []).totalBrl).toBe(1471.5);
  const congeladas = [{ data: "2026-12-13", tipo: "diaria", valor_usd: 45, cotacao_usd: 5.4321, valor_brl: 244.44 }];
  expect(resumirDiariasUsd(congeladas).totalBrl).toBe(244.44);
});