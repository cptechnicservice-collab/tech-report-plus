import type { ApontamentoComCliente } from "./apontamentos";
import type { OpcaoPdf } from "./pdf-previa";

export type OpcoesRelatorio = { maquina: boolean; serie: boolean; observacoes: boolean; fotos: boolean; comprovantes: boolean; extenso: boolean };
/** Day notes may be private, so they start hidden. */
export const OPCOES_PADRAO: OpcoesRelatorio = { maquina: true, serie: true, observacoes: false, fotos: true, comprovantes: true, extenso: true };
const ROTULOS: Record<keyof OpcoesRelatorio, string> = {
  maquina: "Máquina e serviço", serie: "Número de série", observacoes: "Observações do dia", fotos: "Fotos das peças", comprovantes: "Comprovantes", extenso: "Valor por extenso",
};
const chave = (clienteId: string) => `cp-pdf-opcoes-${clienteId}`;

export function normalizarOpcoes(valor: unknown): OpcoesRelatorio {
  const dados = valor && typeof valor === "object" ? valor as Record<string, unknown> : {};
  const ids = Object.keys(OPCOES_PADRAO) as (keyof OpcoesRelatorio)[];
  return Object.fromEntries(ids.map((id) => [id, typeof dados[id] === "boolean" ? dados[id] : OPCOES_PADRAO[id]])) as OpcoesRelatorio;
}

/** Remembered per customer, on this device only. */
export function lerOpcoes(clienteId: string): OpcoesRelatorio {
  try { return normalizarOpcoes(JSON.parse(window.localStorage.getItem(chave(clienteId)) ?? "null")); } catch { return OPCOES_PADRAO; }
}
export function salvarOpcoes(clienteId: string, opcoes: OpcoesRelatorio) {
  try { window.localStorage.setItem(chave(clienteId), JSON.stringify(opcoes)); } catch { /* The choice still applies to this document. */ }
}

/** Only offers what the report really has. */
export function opcoesDisponiveis(opcoes: OpcoesRelatorio, apontamentos: ApontamentoComCliente[], temFotos: boolean, temComprovantes: boolean): OpcaoPdf[] {
  const tem: Record<keyof OpcoesRelatorio, boolean> = {
    maquina: apontamentos.some((item) => item.maquina_servico?.trim()), serie: apontamentos.some((item) => item.numero_serie?.trim()),
    observacoes: apontamentos.some((item) => item.observacoes?.trim()), fotos: temFotos, comprovantes: temComprovantes, extenso: true,
  };
  return (Object.keys(ROTULOS) as (keyof OpcoesRelatorio)[]).filter((id) => tem[id]).map((id) => ({ id, rotulo: ROTULOS[id], ligada: opcoes[id] }));
}
