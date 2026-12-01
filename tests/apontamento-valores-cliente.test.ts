import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { escolhaValoresCliente } from "@/components/ApontamentoForm";

describe("escolha da tabela do apontamento", () => {
  it("liga a tabela especial ao selecionar cliente em novo apontamento", () => {
    expect(escolhaValoresCliente(undefined, true)).toBe(true);
    expect(escolhaValoresCliente(undefined, false)).toBe(false);
  });

  it("respeita quando o usuário desliga mesmo após atualizar a tabela", () => {
    expect(escolhaValoresCliente(undefined, true, false)).toBe(false);
  });

  it("preserva a escolha salva do apontamento existente", () => {
    expect(escolhaValoresCliente(false, true)).toBe(false);
    expect(escolhaValoresCliente(true, false)).toBe(true);
  });

  it("impede que o rascunho sobrescreva a escolha salva no banco", () => {
    expect(escolhaValoresCliente(true, false, false)).toBe(true);
    expect(escolhaValoresCliente(false, true, true)).toBe(false);
  });
});