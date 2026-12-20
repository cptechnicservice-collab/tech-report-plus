import { expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { escolhaValoresCliente } from "@/components/ApontamentoForm";

it("rascunho antigo não troca os valores especiais salvos pela tabela padrão", () => {
  expect(escolhaValoresCliente(false, true, true)).toBe(false);
  expect(escolhaValoresCliente(true, false, false)).toBe(true);
});
