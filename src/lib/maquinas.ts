import { normalizeSearchText, type ApontamentoComCliente } from "@/lib/apontamentos";
import type { ApontamentoPeca } from "@/lib/apontamento-pecas";

export type MaquinaGrupo = {
  chave: string;
  identificacao: string;
  serie: string | null;
  apontamentos: ApontamentoComCliente[];
};

export function identidadeMaquina(apontamento: Pick<ApontamentoComCliente, "id" | "maquina_servico" | "numero_serie" | "cliente_id" | "cliente_final">) {
  const serie = apontamento.numero_serie?.trim() ? apontamento.numero_serie : null;
  return {
    serie,
    identificacao: apontamento.maquina_servico?.trim() || "Máquina / serviço não informado",
    // A série continua texto: zeros à esquerda não são removidos nem convertidos.
    // Sem série, cada apontamento fica separado para não unir máquinas diferentes.
    chave: serie ? `serie:${JSON.stringify([serie, apontamento.cliente_id, normalizeSearchText(apontamento.cliente_final ?? "")])}` : `sem-serie:${apontamento.id}`,
  };
}

export function agruparMaquinas(apontamentos: ApontamentoComCliente[]): MaquinaGrupo[] {
  const grupos = new Map<string, MaquinaGrupo>();
  for (const apontamento of apontamentos) {
    const identidade = identidadeMaquina(apontamento);
    const atual = grupos.get(identidade.chave) ?? { ...identidade, apontamentos: [] };
    atual.apontamentos.push(apontamento);
    grupos.set(identidade.chave, atual);
  }
  return [...grupos.values()].map((grupo) => ({
    ...grupo,
    apontamentos: [...grupo.apontamentos].sort((a, b) => b.data.localeCompare(a.data) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)),
  })).sort((a, b) => (b.apontamentos[0]?.data ?? "").localeCompare(a.apontamentos[0]?.data ?? "") || a.identificacao.localeCompare(b.identificacao));
}

export function filtrarMaquinas(grupos: MaquinaGrupo[], busca: string, clienteId = ""): MaquinaGrupo[] {
  const termo = normalizeSearchText(busca);
  return grupos.filter((grupo) => {
    if (clienteId && !grupo.apontamentos.some((item) => item.cliente_id === clienteId)) return false;
    if (!termo) return true;
    return grupo.apontamentos.some((item) => normalizeSearchText([
      item.clientes?.nome ?? "",
      item.cliente_final ?? "",
      item.maquina_servico ?? "",
      item.numero_serie ?? "",
    ].join(" ")).includes(termo));
  });
}

export function pecasDaMaquina(grupo: MaquinaGrupo, pecas: ApontamentoPeca[]): ApontamentoPeca[] {
  const ids = new Set(grupo.apontamentos.map((item) => item.id));
  return pecas.filter((peca) => ids.has(peca.apontamento_id));
}

export function locaisDaMaquina(grupo: MaquinaGrupo): string[] {
  return [...new Set(grupo.apontamentos.map((item) => item.cliente_final?.trim()).filter((local): local is string => Boolean(local)))];
}
