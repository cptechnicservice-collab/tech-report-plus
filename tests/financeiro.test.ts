import { describe, expect, test } from "vitest";
import { calcularValorApontamento, calcularValoresPeriodo, cotacaoDiariasUsdValida, formatCotacaoUsd, formatUsd, linhasRefeicoes, resumoPeriodoComPecas, rotuloDiariaTipo, textoDiariaComValor, valorDiariaUsdInicial, valorVigente, type ValorVigencia } from "@/lib/financeiro";
import { calcularTotaisOrcamento } from "@/lib/orcamentos";
import { selecionarDiaria, selecionarRefeicao } from "@/lib/refeicoes";

const tarifa = (vigencia: string, hora: number, created_at = "2026-01-01"): ValorVigencia => ({
  id: vigencia, vigencia, valor_hora_trabalhada: hora, valor_hora_viagem: 50,
  valor_km: 2, valor_diaria_inteira: 100, valor_meia_diaria: 50,
  created_at, updated_at: created_at, user_id: null,
});

describe("Composição do total do período em Resumos", () => {
  test("inclui peças no total e mantém serviços e despesas separados", () => {
    expect(resumoPeriodoComPecas(108107.50, 141295)).toEqual({
      servicosDespesas: 108107.50, pecas: 141295, total: 249402.50,
    });
  });
  test("sem peças preserva o total dos demais valores", () => {
    expect(resumoPeriodoComPecas(330, 0)).toEqual({ servicosDespesas: 330, pecas: 0, total: 330 });
  });
});

describe("Texto da diária com valor", () => {
  const valores = [
    { ...tarifa("2026-01-01", 100), valor_diaria_inteira: 330, valor_meia_diaria: 180 },
    { ...tarifa("2026-02-01", 100), cliente_id: "cliente-a", valor_diaria_inteira: 400, valor_meia_diaria: 220 },
  ];
  const dia = { data: "2026-02-10", cliente_id: "cliente-a", diaria_tipo: "diaria" };
  test.each([
    ["diaria", "Diária · R$\u00a0330,00"],
    ["inteira", "Almoço + Janta · R$\u00a0330,00"],
    ["meia", "Almoço · R$\u00a0180,00"],
    ["janta", "Janta · R$\u00a0150,00"],
  ])("mostra a tarifa padrão para %s", (diaria_tipo, texto) => {
    expect(textoDiariaComValor({ ...dia, diaria_tipo }, valores)).toBe(texto);
  });
  test("respeita a escolha do cliente, a data e a tabela do relatório", () => {
    const especial = { ...dia, usar_valores_cliente: true };
    expect(textoDiariaComValor(especial, valores)).toBe("Diária · R$\u00a0400,00");
    expect(textoDiariaComValor({ ...especial, data: "2026-01-10" }, valores)).toBe("Diária · R$\u00a0330,00");
    expect(textoDiariaComValor(especial, valores, { tabela: "padrao" })).toBe("Diária · R$\u00a0330,00");
    expect(textoDiariaComValor(dia, valores, { tabela: "cliente" })).toBe("Diária · R$\u00a0400,00");
  });
  test("USD usa o valor do apontamento sem exigir cotação nem tarifa", () => {
    expect(textoDiariaComValor({ ...dia, diaria_moeda: "USD", diaria_valor_usd: 45 }, []))
      .toBe("Diária · US$\u00a045,00 (convertida no relatório)");
  });
  test("sem valor determinável mantém somente o rótulo", () => {
    expect(textoDiariaComValor(dia, [])).toBe("Diária");
    expect(textoDiariaComValor({ ...dia, data: "2025-12-31" }, valores)).toBe("Diária");
    for (const diaria_valor_usd of [null, 0, NaN]) {
      expect(textoDiariaComValor({ ...dia, diaria_moeda: "USD", diaria_valor_usd }, valores)).toBe("Diária");
    }
    expect(textoDiariaComValor(dia, [{ ...valores[0]!, valor_diaria_inteira: NaN }])).toBe("Diária");
    expect(textoDiariaComValor({ ...dia, diaria_tipo: "nenhuma" }, valores)).toBe("nenhuma");
  });
});

describe("Tarifas e totais financeiros", () => {
  const especiais = [tarifa("2026-01-01", 100), { ...tarifa("2026-02-01", 200), cliente_id: "cliente-a" }, { ...tarifa("2026-01-01", 300), cliente_id: "cliente-b" }];
  const diaEspecial = { id: "dia-especial", cliente_id: "cliente-a", data: "2026-02-10", trabalho_inicio: "08:00", trabalho_fim: "09:00", usar_valores_cliente: true };

  test("padrão ignora todas as linhas de clientes", () => {
    expect(valorVigente("2026-02-10", especiais)?.valor_hora_trabalhada).toBe(100);
    expect(valorVigente("2026-02-10", especiais, null)?.valor_hora_trabalhada).toBe(100);
  });
  test("cliente usa somente sua tabela especial vigente", () => {
    expect(valorVigente("2026-02-10", especiais, "cliente-a")?.valor_hora_trabalhada).toBe(200);
    expect(calcularValoresPeriodo([{ ...diaEspecial, usar_valores_cliente: false }], especiais, { tabela: "cliente" }).valorTrabalho).toBe(200);
  });
  test("cliente sem vigência na data cai no padrão, nunca em outro cliente", () => {
    expect(valorVigente("2026-01-10", especiais, "cliente-a")?.valor_hora_trabalhada).toBe(100);
    expect(valorVigente("2026-02-10", especiais, "sem-tabela")?.valor_hora_trabalhada).toBe(100);
    expect(valorVigente("2025-12-31", especiais, "cliente-a")).toBeNull();
  });
  test("padrao força tarifa padrão mesmo com escolha especial ligada", () => {
    expect(calcularValoresPeriodo([diaEspecial], especiais, { tabela: "padrao" }).valorTrabalho).toBe(100);
    expect(calcularValorApontamento(diaEspecial, especiais, [], { tabela: "padrao" }).totalGeral).toBe(100);
  });
  test("auto e opção omitida respeitam a escolha de cada apontamento", () => {
    const dias = [diaEspecial, { ...diaEspecial, usar_valores_cliente: false }];
    expect(calcularValoresPeriodo(dias, especiais, { tabela: "auto" }).valorTrabalho).toBe(300);
    expect(calcularValoresPeriodo(dias, especiais).valorTrabalho).toBe(300);
    expect(calcularValorApontamento(diaEspecial, especiais, []).totalGeral).toBe(200);
  });
  test("valores especiais de um cliente não afetam outros clientes", () => {
    expect(calcularValoresPeriodo([{ ...diaEspecial, cliente_id: "cliente-b" }], especiais).valorTrabalho).toBe(300);
    expect(calcularValoresPeriodo([{ ...diaEspecial, cliente_id: "cliente-c" }], especiais).valorTrabalho).toBe(100);
    expect(calcularValoresPeriodo([{ ...diaEspecial, cliente_id: "cliente-b", usar_valores_cliente: false }], especiais).valorTrabalho).toBe(100);
  });
  test("tabela especial aplica viagem, km e refeições sem alterar quantidades", () => {
    const valores = [...especiais, { ...tarifa("2026-02-02", 240), cliente_id: "cliente-a", valor_hora_viagem: 80, valor_km: 3, valor_diaria_inteira: 140, valor_meia_diaria: 60 }];
    const apontamento = { ...diaEspecial, viagem_ida_saida: "07:00", viagem_ida_chegada: "08:00", km_ida: 10, diaria_tipo: "inteira" };
    expect(calcularValoresPeriodo([apontamento], valores)).toMatchObject({ horasTrabalhadas: 60, horasViagem: 60, km: 10, valorTrabalho: 240, valorViagem: 80, valorKm: 30, valorDiarias: 140, totalGeral: 490 });
  });
  test("snapshot financeiro e tarifas salvas permanecem independentes das tarifas atuais", () => {
    const snapshotValores = structuredClone(especiais);
    const snapshotFinanceiro = calcularValoresPeriodo([diaEspecial], snapshotValores);
    const alterados = especiais.map((valor) => ({ ...valor, valor_hora_trabalhada: 999 }));
    expect(calcularValoresPeriodo([diaEspecial], alterados).totalGeral).toBe(999);
    expect(calcularValoresPeriodo([diaEspecial], snapshotValores).totalGeral).toBe(200);
    expect(snapshotFinanceiro.totalGeral).toBe(200);
  });
  test("total de cada apontamento inclui somente suas peças e soma igual ao relatório", () => {
    const valores = [tarifa("2026-01-01", 100), tarifa("2026-02-01", 200)];
    const dias = [
      { id: "dia-1", data: "2026-01-31", trabalho_inicio: "23:00", trabalho_fim: "02:00", intervalo_inicio: "00:00", intervalo_fim: "00:30", viagem_ida_saida: "22:00", viagem_ida_chegada: "23:00", km_ida: 10, km_volta: 10, diaria_tipo: "inteira", pedagio: 10, outras_despesas: 5 },
      { id: "dia-2", data: "2026-02-01", viagem_ida_saida: "08:00", viagem_ida_chegada: "10:30", diaria_tipo: "meia" },
    ];
    const pecas = [
      { apontamento_id: "dia-1", quantidade: 2, valor_unitario: 35 },
      { apontamento_id: "dia-2", quantidade: 3, valor_unitario: 10 },
      { apontamento_id: "outro", quantidade: 1, valor_unitario: 999 },
    ];
    const totais = dias.map((dia) => calcularValorApontamento(dia, valores, pecas));
    expect(totais[0]).toMatchObject({ totalGeral: 525, totalPecas: 70, tarifaDisponivel: true });
    expect(totais[1]).toMatchObject({ totalGeral: 205, totalPecas: 30, tarifaDisponivel: true });
    expect(totais.reduce((soma, dia) => soma + dia.totalGeral, 0)).toBe(730);
    expect(calcularValoresPeriodo(dias, valores).totalGeral + 70 + 30).toBe(730);
  });

  test("avisa quando faltam tarifas sem inventar valores de horas ou perder despesas e peças", () => {
    expect(calcularValorApontamento({ id: "dia", data: "2025-12-31", trabalho_inicio: "08:00", trabalho_fim: "10:00", pedagio: 15 }, [tarifa("2026-01-01", 100)], [{ apontamento_id: "dia", quantidade: 2, valor_unitario: 20 }]))
      .toMatchObject({ tarifaDisponivel: false, totalGeral: 55, totalPecas: 40, financeiro: { valorTrabalho: 0 } });
  });

  test("vigência pela data, desempate por criação, sem mudar a lista", () => {
    const valores = [tarifa("2026-02-01", 200), tarifa("2026-01-01", 100), tarifa("2026-02-01", 210, "2026-02-02")];
    expect(valorVigente("2025-12-31", valores)).toBeNull();
    expect(valorVigente("2026-01-31", valores)?.valor_hora_trabalhada).toBe(100);
    expect(valorVigente("2026-02-01", valores)?.valor_hora_trabalhada).toBe(210);
    expect(valores[0]?.valor_hora_trabalhada).toBe(200);
  });
  test("soma trabalho noturno, viagem, km, diárias e despesas", () => {
    const total = calcularValoresPeriodo([
      { data: "2026-01-31", trabalho_inicio: "23:00", trabalho_fim: "02:00", intervalo_inicio: "00:00", intervalo_fim: "00:30", viagem_ida_saida: "22:00", viagem_ida_chegada: "23:00", km_ida: 10, km_volta: 10, diaria_tipo: "inteira", pedagio: 10, outras_despesas: 5 },
      { data: "2026-02-01", trabalho_inicio: "08:00", trabalho_fim: "09:00", diaria_tipo: "meia" },
    ], [tarifa("2026-01-01", 100), tarifa("2026-02-01", 200)]);
    expect(total).toMatchObject({ horasTrabalhadas: 210, horasViagem: 60, km: 20, valorTrabalho: 450, valorViagem: 50, valorKm: 40, diariasInteiras: 1, meiasDiarias: 1, valorDiariasInteiras: 100, valorMeiasDiarias: 50, valorDiarias: 150, pedagios: 10, outrasDespesas: 5, totalGeral: 705 });
  });
  test("lista vazia e ausência de tarifas preservam despesas", () => {
    expect(calcularValoresPeriodo([], []).totalGeral).toBe(0);
    expect(calcularValoresPeriodo([{ data: "2026-01-01", pedagio: 10, outras_despesas: 5 }], []).totalGeral).toBe(15);
  });
  test("despesas antigas não finitas não contaminam os totais", () => {
    const result = calcularValoresPeriodo([
      { pedagio: NaN, outras_despesas: Infinity },
      { pedagio: -Infinity, outras_despesas: NaN },
      { pedagio: 10, outras_despesas: 5 },
    ], []);
    expect(result.pedagios).toBe(10);
    expect(result.outrasDespesas).toBe(5);
    expect(result.totalGeral).toBe(15);
    expect(calcularValoresPeriodo([{ pedagio: -2 }], []).totalGeral).toBe(-2);
  });
});

describe("Diárias em dólar", () => {
  const itens = [
    { data: "2026-02-01", trabalho_inicio: "08:00", trabalho_fim: "09:00", diaria_tipo: "inteira" },
    { data: "2026-02-02", trabalho_inicio: "08:00", trabalho_fim: "09:00", diaria_tipo: "meia", diaria_moeda: "USD" as const, diaria_valor_usd: 45 },
  ];

  test("cálculo misto mantém horas em R$ e converte somente a diária USD", () => {
    const total = calcularValoresPeriodo(itens, [tarifa("2026-01-01", 100)], { cotacaoUsd: 5.4321, cotacaoData: "2026-02-02" });
    expect(total.horasTrabalhadas).toBe(120);
    expect(total.valorTrabalho).toBe(200);
    expect(total.valorDiariasInteiras).toBe(100);
    expect(total.valorMeiasDiarias).toBeCloseTo(244.4445);
    expect(total.totalGeral).toBeCloseTo(544.4445);
    expect(total.diariasUsd).toEqual([{ data: "2026-02-02", tipo: "meia", valor_usd: 45, cotacao_usd: 5.4321, valor_brl: 244.4445 }]);
    expect(formatUsd(45).replace(/\s/g, " ")).toBe("US$ 45,00");
    expect(formatCotacaoUsd(5.4321)).toBe("5,4321");
  });

  test("valor inicial segue cliente, padrão, último valor e 45", () => {
    const valores = [
      { ...tarifa("2026-01-01", 100), valor_diaria_usd: 40 },
      { ...tarifa("2026-01-01", 200), cliente_id: "cliente-a", valor_diaria_usd: 55 },
    ];
    const base = { data: "2026-02-10", valores, clienteId: "cliente-a" };
    expect(valorDiariaUsdInicial({ ...base, usarValoresCliente: true, ultimoValor: 50 })).toBe(55);
    expect(valorDiariaUsdInicial({ ...base, usarValoresCliente: false, ultimoValor: 50 })).toBe(40);
    expect(valorDiariaUsdInicial({ ...base, valores: [{ ...valores[0]!, valor_diaria_usd: 40 }, { ...valores[1]!, valor_diaria_usd: null }], usarValoresCliente: true })).toBe(40);
    expect(valorDiariaUsdInicial({ data: base.data, valores: [], ultimoValor: 50 })).toBe(50);
    expect(valorDiariaUsdInicial({ data: base.data, valores: [], ultimoValor: null })).toBe(45);
  });

  test("ausência de cotação bloqueia o salvamento somente quando há diária USD", () => {
    expect(cotacaoDiariasUsdValida(itens, null, null)).toBe(false);
    expect(cotacaoDiariasUsdValida(itens, 5.4321, "")).toBe(false);
    expect(cotacaoDiariasUsdValida(itens, 0, "2026-02-02")).toBe(false);
    expect(cotacaoDiariasUsdValida(itens, 5.4321, "2026-02-02")).toBe(true);
    expect(cotacaoDiariasUsdValida([itens[0]!], null, null)).toBe(true);
  });
});

describe("Despesas em dólar", () => {
  test("converte pedágio e outras despesas com a cotação e guarda cada detalhe", () => {
    const total = calcularValoresPeriodo([{ data: "2026-02-03", despesas_moeda: "USD", pedagio: 10,
      outras_despesas: 5, outras_despesas_descricao: "Uber" }], [], { cotacaoUsd: 5.5, cotacaoData: "2026-02-03" });
    expect(total).toMatchObject({ pedagios: 55, outrasDespesas: 27.5, totalGeral: 82.5 });
    expect(total.despesasUsd).toEqual([
      { data: "2026-02-03", descricao: "Pedágio", valor_usd: 10, cotacao_usd: 5.5, valor_brl: 55 },
      { data: "2026-02-03", descricao: "Uber", valor_usd: 5, cotacao_usd: 5.5, valor_brl: 27.5 },
    ]);
  });

  test("exige cotação só com despesa USD e preserva o total antigo em reais", () => {
    const despesaUsd = [{ despesas_moeda: "USD", pedagio: 10 }];
    expect(cotacaoDiariasUsdValida(despesaUsd, null, null)).toBe(false);
    expect(cotacaoDiariasUsdValida(despesaUsd, 5.5, "2026-02-03")).toBe(true);
    expect(cotacaoDiariasUsdValida([{ despesas_moeda: "BRL", pedagio: 10 }], null, null)).toBe(true);
    expect(cotacaoDiariasUsdValida([{ despesas_moeda: "USD", pedagio: 0 }], null, null)).toBe(true);
    expect(calcularValoresPeriodo([{ pedagio: 10, outras_despesas: 5 }], []).totalGeral).toBe(15);
  });
});

describe("Descontos do orçamento", () => {
  const itens = [{ tipo: "produto" as const, quantidade: 2, valor_unitario: 100 }, { tipo: "servico" as const, quantidade: 1.5, valor_unitario: 100 }];
  test("separa produtos/serviços e aplica desconto fixo", () => {
    expect(calcularTotaisOrcamento(itens, "valor", 50)).toEqual({ produtos: 200, servicos: 150, subtotal: 350, desconto: 50, total: 300 });
  });
  test("percentual e limites não deixam o total negativo", () => {
    expect(calcularTotaisOrcamento(itens, "percentual", 10).total).toBe(315);
    expect(calcularTotaisOrcamento(itens, "percentual", 150).total).toBe(0);
    expect(calcularTotaisOrcamento(itens, "valor", 999).desconto).toBe(350);
    expect(calcularTotaisOrcamento([], "valor", 10).total).toBe(0);
  });
});

describe("Almoço e janta das diárias", () => {
  test("selecionar almoço e janta independentemente preserva as quatro combinações", () => {
    expect(selecionarRefeicao("nenhuma", "almoco", true)).toBe("meia");
    expect(selecionarRefeicao("nenhuma", "janta", true)).toBe("janta");
    expect(selecionarRefeicao("meia", "janta", true)).toBe("inteira");
    expect(selecionarRefeicao("janta", "almoco", true)).toBe("inteira");
    expect(selecionarRefeicao("inteira", "almoco", false)).toBe("janta");
    expect(selecionarRefeicao("inteira", "janta", false)).toBe("meia");
    expect(selecionarRefeicao("janta", "janta", false)).toBe("nenhuma");
    expect(selecionarRefeicao("meia", "almoco", false)).toBe("nenhuma");
  });

  test("Diária é exclusiva e Almoço ou Janta a desmarcam", () => {
    expect(selecionarDiaria(true)).toBe("diaria");
    expect(selecionarDiaria(false)).toBe("nenhuma");
    expect(selecionarRefeicao("diaria", "almoco", true)).toBe("meia");
    expect(selecionarRefeicao("diaria", "janta", true)).toBe("janta");
  });

  test("Diária usa a tarifa inteira em R$ sem mudar as refeições antigas", () => {
    const valores = [{ ...tarifa("2026-01-01", 100), valor_diaria_inteira: 150, valor_meia_diaria: 60 }];
    const total = calcularValoresPeriodo([{ data: "2026-01-01", diaria_tipo: "diaria" }], valores);
    expect(total).toMatchObject({ diariasInteiras: 0, meiasDiarias: 0, diariasIndependentes: 1, valorDiariasIndependentes: 150, valorDiarias: 150, totalGeral: 150 });
    expect(linhasRefeicoes(total, valores[0])).toEqual([{ descricao: "Diária", quantidade: 1, unitario: 150, total: 150 }]);
    expect(rotuloDiariaTipo("diaria")).toBe("Diária");
    expect(rotuloDiariaTipo("inteira")).toBe("Almoço + Janta");
  });

  test("Diária em US$ usa o valor do apontamento e a cotação do relatório", () => {
    const total = calcularValoresPeriodo([{ data: "2026-01-01", diaria_tipo: "diaria", diaria_moeda: "USD", diaria_valor_usd: 45 }], [tarifa("2026-01-01", 100)], { cotacaoUsd: 5.5, cotacaoData: "2026-01-01" });
    expect(total).toMatchObject({ diariasIndependentes: 1, valorDiariasIndependentes: 247.5, valorDiarias: 247.5, totalGeral: 247.5 });
    expect(total.diariasUsd).toEqual([{ data: "2026-01-01", tipo: "diaria", valor_usd: 45, cotacao_usd: 5.5, valor_brl: 247.5 }]);
  });

  test("janta sozinha usa a tarifa de janta e aparece sem almoço no relatório", () => {
    const valores = [{ ...tarifa("2026-01-01", 100), valor_diaria_inteira: 150, valor_meia_diaria: 60 }];
    const total = calcularValoresPeriodo([{ data: "2026-01-01", diaria_tipo: "janta" }], valores);
    expect(total.totalGeral).toBe(90);
    expect(total).toMatchObject({ diariasInteiras: 0, meiasDiarias: 0, jantasAvulsas: 1, valorJantasAvulsas: 90, valorDiarias: 90 });
    expect(linhasRefeicoes(total, valores[0])).toEqual([{ descricao: "Janta (alimentação)", quantidade: 1, unitario: 90, total: 90 }]);
  });

  test("ambas cobram a soma das refeições e jantas avulsas somam sem duplicação", () => {
    const valores = [{ ...tarifa("2026-01-01", 100), valor_diaria_inteira: 120, valor_meia_diaria: 60 }];
    const ambas = calcularValoresPeriodo([{ data: "2026-01-01", diaria_tipo: "inteira" }], valores);
    expect(ambas.totalGeral).toBe(120);
    const total = calcularValoresPeriodo(["inteira", "meia", "janta"].map((diaria_tipo) => ({ data: "2026-01-01", diaria_tipo })), valores);
    expect(total.totalGeral).toBe(240);
    expect(linhasRefeicoes(total, valores[0]).map((linha) => [linha.quantidade, linha.total])).toEqual([[2, 120], [2, 120]]);
    expect(linhasRefeicoes(JSON.parse(JSON.stringify(total)), valores[0]).reduce((soma, linha) => soma + linha.total, 0)).toBe(240);
  });

  const fin = (inteiras: number, meias: number, valorInteiras: number, valorMeias: number) => ({ diariasInteiras: inteiras, meiasDiarias: meias, valorDiariasInteiras: valorInteiras, valorMeiasDiarias: valorMeias });
  const tarifaRef = { valor_diaria_inteira: 120, valor_meia_diaria: 60 };

  test("inteira cobre almoço e janta; meia cobre só almoço, preservando o total", () => {
    const linhas = linhasRefeicoes(fin(2, 1, 240, 60), tarifaRef);
    expect(linhas).toEqual([
      { descricao: "Almoço (alimentação)", quantidade: 3, unitario: 60, total: 180 },
      { descricao: "Janta (alimentação)", quantidade: 2, unitario: 60, total: 120 },
    ]);
    expect(linhas.reduce((soma, linha) => soma + linha.total, 0)).toBe(300);
  });

  test("sem meias, o almoço vem da vigência e a janta completa a inteira", () => {
    const linhas = linhasRefeicoes(fin(1, 0, 150, 0), tarifaRef);
    expect(linhas.map((linha) => [linha.descricao, linha.unitario, linha.total])).toEqual([
      ["Almoço (alimentação)", 60, 60],
      ["Janta (alimentação)", 90, 90],
    ]);
  });

  test("sem vigência e sem meias, divide a diária em duas refeições iguais", () => {
    expect(linhasRefeicoes(fin(1, 0, 150, 0), null).map((linha) => linha.unitario)).toEqual([75, 75]);
  });

  test("só meias mostra só almoço; dados inconsistentes caem no fallback de diárias", () => {
    expect(linhasRefeicoes(fin(0, 1, 0, 60), tarifaRef)).toEqual([
      { descricao: "Almoço (alimentação)", quantidade: 1, unitario: 60, total: 60 },
    ]);
    expect(linhasRefeicoes(fin(1, 1, 100, 150), tarifaRef)).toEqual([]);
    expect(linhasRefeicoes(fin(0, 0, 0, 0), tarifaRef)).toEqual([]);
  });
});