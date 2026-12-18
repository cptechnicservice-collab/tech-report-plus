import { describe, expect, test } from "vitest";
import { completarClienteSnapshot, numeroRelatorio, reconstruirRelatorio, saldoRelatorio, statusPagamento, type RelatorioSalvo } from "@/lib/relatorios";
import { dadosClienteRelatorio } from "@/lib/pdf-report.tables";
import { calcularValoresPeriodo, type ValorVigencia } from "@/lib/financeiro";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";
import type { ApontamentoPeca } from "@/lib/apontamento-pecas";
import { apontamentoAlterado, destinoAposSalvarApontamento } from "@/components/ApontamentoForm";

describe("Situação financeira", () => {
  test.each([[100, 0, "pendente"], [100, -1, "pendente"], [100, 50, "parcial"], [100, 100, "pago"], [100, 120, "pago"]])("total %s, recebido %s => %s", (total, recebido, status) => {
    expect(statusPagamento(Number(total), Number(recebido))).toBe(status);
  });
  test("saldo nunca fica negativo", () => {
    expect(saldoRelatorio({ total_geral: 100, valor_recebido: 25 })).toBe(75);
    expect(saldoRelatorio({ total_geral: 100, valor_recebido: 125 })).toBe(0);
  });
});

describe("Número do relatório", () => {
  test("mantém o formato público e é determinístico para id/data", () => {
    const date = new Date(2026, 0, 1);
    expect(numeroRelatorio("abc12345-6789-4000-8000-123456789012", date)).toBe("RT-2026-ABC123456789");
    expect(numeroRelatorio("abc12345-6789-4000-8000-123456789012", date)).toBe(numeroRelatorio("abc12345-6789-4000-8000-123456789012", date));
    expect(numeroRelatorio("def12345-6789-4000-8000-123456789012", date)).not.toBe(numeroRelatorio("abc12345-6789-4000-8000-123456789012", date));
  });
});

const cliente: Cliente = { id: "cliente", nome: "CLIENTE", cidade: null, cnpj: null, contato: null,
  telefone: null, ativo: true, observacoes: null, created_at: "2026-01-01", updated_at: "2026-01-01", user_id: "user" };
const tarifa: ValorVigencia = { id: "tarifa", vigencia: "2026-01-01", valor_hora_trabalhada: 100,
  valor_hora_viagem: 50, valor_km: 2, valor_diaria_inteira: 120, valor_meia_diaria: 60,
  created_at: "2026-01-01", updated_at: "2026-01-01", user_id: "user", tabela_usada: "padrao" };

describe("Dados fiscais do cliente no relatório", () => {
  test("completa CNPJ e endereço ausentes no orçamento com o cadastro do mesmo cliente", () => {
    const atual = { ...cliente, cnpj: "12.345.678/0001-90", razao_social: "SIMONETTO LTDA", logradouro: "Rua Um", numero: "92", bairro: "Centro", cidade: "Mondaí", uf: "SC", cep: "89893-000", contato: "Maria", telefone: "49999999999", email: "fiscal@example.com" };
    const result = completarClienteSnapshot(cliente, atual);
    expect(result.cnpj).toBe("12.345.678/0001-90");
    expect(result.logradouro).toBe("Rua Um");
    expect(result.nome).toBe(cliente.nome);
    expect(cliente.cnpj).toBeNull();
    const dados = Object.fromEntries(dadosClienteRelatorio(result));
    expect(dados["CNPJ"]).toBe(atual.cnpj);
    expect(dados["Razão social"]).toBe("SIMONETTO LTDA");
    expect(dados["Endereço"]).toBe("Rua Um, 92, Centro, Mondaí / SC, CEP: 89893-000");
    expect(dados["Contato"]).toBe("Maria");
    expect(dados["Telefone"]).toBe("49999999999");
    expect(dados["E-mail"]).toBe("fiscal@example.com");
  });
  test("preserva dados já salvos e não mistura clientes ou usuários", () => {
    const snapshot = { ...cliente, cnpj: "12.345.678/0001-90" };
    expect(completarClienteSnapshot(snapshot, { ...cliente, cnpj: "98.765.432/0001-10" }).cnpj).toBe(snapshot.cnpj);
    expect(completarClienteSnapshot(cliente, { ...snapshot, id: "outro" })).toEqual(cliente);
    expect(completarClienteSnapshot(cliente, { ...snapshot, user_id: "outro" })).toEqual(cliente);
    expect(completarClienteSnapshot(snapshot)).toEqual(snapshot);
  });
});
function dia(id = "dia-1", data = "2026-12-01"): ApontamentoComCliente {
  return { id, data, cliente_id: cliente.id, clientes: cliente, maquina_servico: null,
    viagem_ida_saida: null, viagem_ida_chegada: null, trabalho_inicio: "08:00", trabalho_fim: "09:00",
    intervalo_inicio: null, intervalo_fim: null, viagem_volta_saida: null, viagem_volta_chegada: null,
    km_inicial: null, km_final: null, km_total: 10, km_ida: null, km_volta: null,
    observacoes: null, diaria_tipo: "nenhuma", pedagio: 0, outras_despesas: 0, outras_despesas_descricao: null,
    sync_status: "synced", synced_at: null, external_row_id: null, created_at: data, updated_at: data, user_id: "user" };
}
function salvo(): RelatorioSalvo {
  const itens = [dia()];
  return { id: "relatorio", numero_relatorio: "RT-2026-PERMANENTE", user_id: "user", cliente_id: cliente.id,
    cliente_nome: cliente.nome, inicio: "2026-12-01", fim: "2026-12-01", total_servicos: 120,
    total_pecas: 0, total_geral: 135, cliente_snapshot: cliente, apontamentos_snapshot: itens,
    valores_snapshot: [tarifa], pecas_snapshot: [], financeiro_snapshot: calcularValoresPeriodo(itens, [tarifa]),
    observacao_relatorio: "Não apagar", despesas_snapshot: [{ id: "despesa", descricao: "Estacionamento", valor: 20 }],
    total_despesas: 20, desconto: 5, status_relatorio: "concluido", pagamento_status: "parcial", valor_recebido: 50,
    data_recebimento: "2026-12-02", forma_pagamento: "pix", source_orcamento_id: "orcamento",
    parcelas: [{ id: "parcela", numero: 1, total: 1, valor: 135, vencimento: "2026-12-10", pago_em: null, forma_pagamento: "pix" }], data_pagamento_prevista: "2026-12-10", created_at: "2026-12-01", updated_at: "2026-12-01" };
}

describe("Edição de apontamento pelo relatório", () => {
  test("retorna para comparação após salvar, sem mudar o destino habitual", () => {
    expect(destinoAposSalvarApontamento("relatorio-1")).toEqual({ to: "/relatorio", search: { relatorio: "relatorio-1", atualizar: 1 } });
    expect(destinoAposSalvarApontamento()).toEqual({ to: "/historico" });
  });
  test("ignora sincronização e horários equivalentes ao identificar alterações", () => {
    expect(apontamentoAlterado(dia(), { ...dia(), updated_at: "nova-data", sync_status: "pending", trabalho_inicio: "08:00:00", clientes: null })).toBe(false);
  });
  test.each([
    { trabalho_fim: "10:00" }, { data: "2026-12-02" }, { km_total: 200 },
    { observacoes: "Problema na máquina" }, { diaria_tipo: "inteira" },
    { usar_valores_cliente: true }, { pedagio: 25 }, { cliente_final: "Cliente no Panamá" },
    { diaria_moeda: "USD", diaria_valor_usd: 45 }, { despesas_moeda: "USD" },
  ])("identifica mudança nos dados editáveis: %j", (mudanca) => {
    expect(apontamentoAlterado(dia(), { ...dia(), ...mudanca })).toBe(true);
  });
  test("prepara comparação com valores congelados, sem peças novas e sem gravar o original", () => {
    const original = salvo();
    const copia = structuredClone(original);
    const depois = reconstruirRelatorio(original, [{ ...dia(), trabalho_fim: "10:00" }], [{ ...tarifa, valor_hora_trabalhada: 900 }], { usarValoresAtuais: false, incluirPecas: false });
    expect(depois.total_geral).toBe(235);
    expect(depois.valores_snapshot).toEqual(original.valores_snapshot);
    expect(depois.pecas_snapshot).toEqual(original.pecas_snapshot);
    expect(original).toEqual(copia);
    expect(apontamentoAlterado(original.apontamentos_snapshot[0]!, depois.apontamentos_snapshot[0]!)).toBe(true);
  });
});

describe("Reconstrução explícita do relatório", () => {
  test("preserva a cotação e detalha a conversão ao atualizar apontamentos", () => {
    const item = { ...dia(), diaria_tipo: "meia", diaria_moeda: "USD" as const, diaria_valor_usd: 45 };
    const original = { ...salvo(), apontamentos_snapshot: [item], cotacao_usd: 5.5, cotacao_data: "2026-12-01" };
    const result = reconstruirRelatorio(original, [{ ...item, trabalho_fim: "10:00" }], [tarifa]);
    expect(result.cotacao_usd).toBe(5.5);
    expect(result.cotacao_data).toBe("2026-12-01");
    expect(result.financeiro_snapshot.diariasUsd).toEqual([{ data: "2026-12-01", tipo: "meia", valor_usd: 45, cotacao_usd: 5.5, valor_brl: 247.5 }]);
    expect(result.financeiro_snapshot.valorTrabalho).toBe(200);
  });
  test("preserva a cotação ao reconstruir relatório com somente despesas USD", () => {
    const item = { ...dia(), despesas_moeda: "USD", pedagio: 10, outras_despesas: 5, outras_despesas_descricao: "Uber" };
    const original = { ...salvo(), apontamentos_snapshot: [item], cotacao_usd: 5.5, cotacao_data: "2026-12-01" };
    const result = reconstruirRelatorio(original, [item], [tarifa]);
    expect(result.cotacao_usd).toBe(5.5);
    expect(result.cotacao_data).toBe("2026-12-01");
    expect(result.financeiro_snapshot.pedagios).toBe(55);
    expect(result.financeiro_snapshot.outrasDespesas).toBe(27.5);
    expect(result.financeiro_snapshot.despesasUsd).toHaveLength(2);
  });
  test("relatório antigo sem os campos novos mantém o mesmo total", () => {
    const original = salvo();
    delete original.cotacao_usd;
    delete original.cotacao_data;
    const result = reconstruirRelatorio(original, [dia()], [tarifa]);
    expect(result.total_geral).toBe(original.total_geral);
    expect(result.total_servicos).toBe(original.total_servicos);
    expect(result.financeiro_snapshot.valorDiarias).toBe(original.financeiro_snapshot.valorDiarias);
  });
  test("preserva identidade, pagamento, observação, despesas, desconto e origem", () => {
    const original = salvo();
    const copia = structuredClone(original);
    const result = reconstruirRelatorio(original, [{ ...dia(), trabalho_fim: "10:00" }], [tarifa]);
    for (const key of ["id", "numero_relatorio", "created_at", "status_relatorio", "valor_recebido", "data_recebimento", "forma_pagamento", "parcelas", "data_pagamento_prevista", "observacao_relatorio", "despesas_snapshot", "total_despesas", "desconto", "source_orcamento_id"] as const) {
      expect(result[key]).toEqual(original[key]);
    }
    expect(result.total_geral).toBe(235);
    expect(result.pagamento_status).toBe("parcial");
    expect(original).toEqual(copia);
  });
  test("inclui dia novo no período ampliado e exclui outro cliente e datas fora dele", () => {
    const result = reconstruirRelatorio(salvo(), [dia(), dia("dia-2", "2026-12-02"), dia("fora", "2026-12-03"), { ...dia("outro"), cliente_id: "outro" }], [tarifa], { fim: "2026-12-02" });
    expect(result.apontamentos_snapshot.map((item) => item.id)).toEqual(["dia-1", "dia-2"]);
    expect(result.financeiro_snapshot.horasTrabalhadas).toBe(120);
    expect(result.financeiro_snapshot.km).toBe(20);
    expect(result.total_geral).toBe(255);
    expect(result.fim).toBe("2026-12-02");
  });
  test("reflete diária adicionada ao apontamento", () => {
    const result = reconstruirRelatorio(salvo(), [{ ...dia(), diaria_tipo: "inteira" }], [tarifa]);
    expect(result.financeiro_snapshot.diariasInteiras).toBe(1);
    expect(result.financeiro_snapshot.valorDiarias).toBe(120);
    expect(result.total_geral).toBe(255);
  });
  test("mantém preços e tabela congelados por padrão", () => {
    const atual = { ...tarifa, valor_hora_trabalhada: 300, cliente_id: cliente.id };
    const result = reconstruirRelatorio(salvo(), [{ ...dia(), usar_valores_cliente: true }], [atual]);
    expect(result.financeiro_snapshot.valorTrabalho).toBe(100);
    expect(result.valores_snapshot).toEqual([tarifa]);
  });
  test("usa preços atuais e tabela escolhida apenas quando solicitado", () => {
    const atual = { ...tarifa, valor_hora_trabalhada: 300, cliente_id: cliente.id };
    const result = reconstruirRelatorio(salvo(), [dia()], [tarifa, atual], { usarValoresAtuais: true, tabela: "cliente" });
    expect(result.financeiro_snapshot.valorTrabalho).toBe(300);
    expect(result.total_geral).toBe(335);
    expect(result.valores_snapshot.every((item) => item.tabela_usada === "cliente")).toBe(true);
  });
  test("mantém peças editadas e inclui peças do período uma única vez por id", () => {
    const peca: ApontamentoPeca = { id: "lancamento", user_id: "user", apontamento_id: "dia-1", peca_id: "catalogo",
      descricao: "Peça", codigo: null, unidade: "un", valor_unitario: 25, quantidade: 2, foto_data_url: null,
      created_at: "2026-12-01", updated_at: "2026-12-01" };
    const original = salvo();
    original.pecas_snapshot = [{ id: "manual", descricao: "Manual", codigo: null, unidade: "un", preco: 10, quantidade: 3, foto_data_url: null }];
    const result = reconstruirRelatorio(original, [dia()], [tarifa], { incluirPecas: true, apontamentoPecas: [peca, peca, { ...peca, id: "fora", apontamento_id: "fora" }] });
    expect(result.total_pecas).toBe(80);
    expect(result.pecas_snapshot).toHaveLength(2);
    const repetido = reconstruirRelatorio(result, [dia()], [tarifa], { incluirPecas: true, apontamentoPecas: [peca] });
    expect(repetido.total_pecas).toBe(80);
    expect(repetido.pecas_snapshot).toEqual(result.pecas_snapshot);
    expect(reconstruirRelatorio(original, [dia()], [tarifa], { apontamentoPecas: [peca] }).total_pecas).toBe(30);
  });
  test("recalcula situação sem reduzir recebimento acima do novo total", () => {
    const original = { ...salvo(), valor_recebido: 200 };
    const result = reconstruirRelatorio(original, [dia()], [tarifa]);
    expect(result.total_geral).toBe(135);
    expect(result.valor_recebido).toBe(200);
    expect(result.pagamento_status).toBe("pago");
  });
});