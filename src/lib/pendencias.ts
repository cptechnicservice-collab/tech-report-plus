import { formatDateBR, type ApontamentoComCliente } from "@/lib/apontamentos";
import { caixaDoMes } from "@/lib/caixa-do-mes";
import { formatCurrency } from "@/lib/financeiro";
import { todosRecebimentos } from "@/lib/parcelas";
import { etapaRelatorio, type RelatorioResumo } from "@/lib/relatorios";

export type Pendencia = {
  id: string;
  tipo: "atrasado" | "hoje" | "sem_relatorio" | "sem_data" | "a_vencer";
  titulo: string;
  detalhe: string;
  /** null opens the entries without a report. */
  relatorioId: string | null;
};

const GENERICA = /^(ind[uú]stria|industrial|ind\.?|com[eé]rcio|com\.?|ltda\.?|s\/?a\.?|eireli|me|epp|cia\.?|e|de|do|da|&|-)$/i;
const ABERTURA = /^(ind[uú]stria|ind\.?|com[eé]rcio|com\.?|e|de|do|da|&|-|mov\.?|m[oó]veis)$/i;
/** "HOMAG INDUSTRIA E COMERCIO…" → "HOMAG"; "IND DE MOV CANCAO LTDA" → "CANCAO". */
export function nomeCurto(nome: string) {
  let palavras = nome.trim().split(/\s+/);
  if (/^ind([uú]stria)?\.?$/i.test(palavras[0] ?? "")) {
    const inicio = palavras.findIndex((palavra) => !ABERTURA.test(palavra));
    if (inicio > 0 && !GENERICA.test(palavras[inicio]!)) palavras = palavras.slice(inicio);
  }
  const corte = palavras.findIndex((palavra, indice) => indice > 0 && GENERICA.test(palavra));
  return (corte > 0 ? palavras.slice(0, corte) : palavras).join(" ");
}

const ORDEM: Pendencia["tipo"][] = ["atrasado", "hoje", "sem_relatorio", "sem_data", "a_vencer"];

/** What needs the technician now: late and near payments, entries to report and reports without a date. */
export function listarPendencias({ apontamentos, emRelatorio, relatorios, hoje }: {
  apontamentos: Array<Pick<ApontamentoComCliente, "id" | "clientes">>;
  /** undefined while the links are loading: never report false pending entries. */
  emRelatorio: { has: (id: string) => boolean } | undefined;
  relatorios: RelatorioResumo[];
  hoje: string;
}): Pendencia[] {
  const lista: Pendencia[] = [];
  for (const item of todosRecebimentos(relatorios, hoje)) {
    const { tipo, dias } = item.info;
    if (tipo === "pago" || (tipo !== "atrasado" && dias > 7)) continue;
    const nome = nomeCurto(item.relatorio.cliente_nome);
    const detalhe = `${item.label} · ${formatCurrency(item.valor)}`;
    lista.push({
      id: `${item.relatorio.id}-${item.parcela?.id ?? "unico"}`, relatorioId: item.relatorio.id, detalhe,
      ...(tipo === "atrasado" ? { tipo, titulo: `${nome} atrasado há ${dias} ${dias === 1 ? "dia" : "dias"}` }
        : tipo === "hoje" ? { tipo, titulo: `${nome} vence hoje` }
          : { tipo: "a_vencer" as const, titulo: `${nome} vence dia ${formatDateBR(item.vencimento).slice(0, 5)}` }),
    });
  }
  const semRelatorio = emRelatorio ? apontamentos.filter((item) => !emRelatorio.has(item.id)) : [];
  if (semRelatorio.length > 0) {
    const porCliente = new Map<string, number>();
    for (const item of semRelatorio) {
      const nome = nomeCurto(item.clientes?.nome ?? "Sem cliente");
      porCliente.set(nome, (porCliente.get(nome) ?? 0) + 1);
    }
    lista.push({
      id: "sem-relatorio", tipo: "sem_relatorio", relatorioId: null,
      titulo: semRelatorio.length === 1 ? "1 apontamento sem relatório" : `${semRelatorio.length} apontamentos sem relatório`,
      detalhe: [...porCliente].sort((a, b) => b[1] - a[1]).map(([nome, total]) => `${nome} ${total}`).join(" · "),
    });
  }
  for (const { relatorio, valor } of caixaDoMes(relatorios, hoje.slice(0, 7), hoje).semData.itens) {
    if (!relatorio) continue;
    lista.push({
      id: `${relatorio.id}-sem-data`, tipo: "sem_data", relatorioId: relatorio.id, titulo: `${nomeCurto(relatorio.cliente_nome)} sem data de pagamento`,
      detalhe: `${formatCurrency(valor)}${etapaRelatorio(relatorio, hoje).etapa === "enviar" ? " · relatório a enviar" : ""}`,
    });
  }
  return lista.sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo));
}
