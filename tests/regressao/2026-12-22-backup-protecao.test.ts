import { describe, expect, it } from "vitest";
import { analisarBackup, montarBackup, parseBackup, planejarRestauracaoBackup } from "@/lib/backup";

const usuario = "10000000-0000-0000-0000-000000000001";
const clienteId = "20000000-0000-0000-0000-000000000001";
const apontamentoId = "30000000-0000-0000-0000-000000000001";
const cliente = { id: clienteId, user_id: usuario, nome: "CLIENTE", ativo: true };
const apontamento = { id: apontamentoId, user_id: usuario, cliente_id: clienteId, data: "2026-12-22", total_geral: 123.45 };

describe("backup completo e restauração somente de ausentes", () => {
  it("ciclo exportar, apagar e planejar restauração devolve registros idênticos", () => {
    const backup = montarBackup({ clientes: [cliente], apontamentos: [apontamento] }, "2026-12-22T12:00:00.000Z");
    const validado = parseBackup(backup);
    const plano = planejarRestauracaoBackup(validado, { clientes: [], apontamentos: [] }, usuario);
    expect(plano.map(item => item.dados)).toEqual([cliente, apontamento]);
    expect(validado.tabelas.apontamentos?.[0]?.["total_geral"]).toBe(123.45);
  });

  it("existente diferente nunca é sobrescrito e a análise mostra novos, iguais e diferentes", () => {
    const backup = montarBackup({ clientes: [cliente, { ...cliente, id: apontamentoId, nome: "NOVO" }] });
    const atual = { clientes: [{ ...cliente, nome: "EDITADO DEPOIS" }] };
    const analise = analisarBackup(backup, atual);
    expect(analise.clientes).toEqual({ novos: 1, iguais: 0, diferentes: 1 });
    expect(planejarRestauracaoBackup(backup, atual, usuario).map(item => item.dados)).toEqual([{ ...cliente, id: apontamentoId, nome: "NOVO" }]);
  });

  it("recusa arquivo inválido e aceita o formato antigo com tabelas na raiz", () => {
    expect(() => parseBackup({ formato: "outro", tabelas: {} })).toThrow("Arquivo de backup inválido");
    const antigo = parseBackup({ clientes: [cliente], apontamentos: [apontamento] });
    expect(antigo.tabelas.clientes).toEqual([cliente]);
    expect(antigo.versao).toBe(1);
  });

  it("mantém referências ausentes como nulas sem apagar outros valores", () => {
    const relatorio = { id: apontamentoId, user_id: "antigo", source_orcamento_id: "40000000-0000-0000-0000-000000000001", total_geral: 99.9 };
    const backup = montarBackup({ relatorios_salvos: [relatorio] });
    const plano = planejarRestauracaoBackup(backup, {}, usuario);
    expect(plano[0]?.dados).toEqual({ ...relatorio, user_id: usuario, source_orcamento_id: null });
  });
});
