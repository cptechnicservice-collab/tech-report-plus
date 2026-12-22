import { calcularTotais, formatMinutes, type ApontamentoComCliente, type Cliente, type Totais } from "./apontamentos";
import { COR, PAGINA, type Folha } from "./pdf-kit";
import type { OpcoesRelatorio } from "./pdf-opcoes";
import { range } from "./pdf-report.utils";

export function dadosClienteRelatorio(cliente: Cliente): string[][] {
  const endereco = [cliente.logradouro, cliente.numero, cliente.complemento, cliente.bairro,
    [cliente.cidade, cliente.uf].filter(Boolean).join(" / "), cliente.cep ? `CEP: ${cliente.cep}` : null].filter(Boolean).join(", ");
  return [
    ["Cliente", cliente.nome],
    ["Razão social", cliente.razao_social ?? ""],
    ["CNPJ", cliente.cnpj || "Não informado no cadastro"],
    ["Endereço", endereco],
    ["Contato", cliente.contato ?? ""],
    ["Telefone", cliente.telefone ?? ""],
    ["E-mail", cliente.email ?? ""],
    ["Observações do cliente", cliente.observacoes ?? ""],
  ].filter((linha) => Boolean(linha[1]?.trim()));
}

const LINHAS_MAXIMAS = 45;
/** Text printed under the hours of a day, following what the user chose to show. */
export function detalhesDoDia(item: ApontamentoComCliente, opcoes: Pick<OpcoesRelatorio, "maquina" | "serie" | "observacoes">, clienteFinalComum: string | null): string[] {
  const final = item.cliente_final?.trim();
  return [
    final && final !== clienteFinalComum ? `Cliente final: ${final}` : "",
    [opcoes.maquina ? item.maquina_servico?.trim() : "", opcoes.serie && item.numero_serie?.trim() ? `Nº de série ${item.numero_serie.trim()}` : ""].filter(Boolean).join("  |  "),
    opcoes.observacoes ? item.observacoes?.trim() ?? "" : "",
  ].filter(Boolean);
}

export function drawEntriesTable(folha: Folha, apontamentos: ApontamentoComCliente[], totais: Totais, opcoes: OpcoesRelatorio, clienteFinalComum: string | null) {
  const { doc } = folha;
  const passo = 3.5;
  const linhasDoDia = apontamentos.map((item) => {
    const linhas = detalhesDoDia(item, opcoes, clienteFinalComum).flatMap((texto) => folha.quebrar(texto, PAGINA.conteudo - 26, 7.5));
    return linhas.length > LINHAS_MAXIMAS ? [...linhas.slice(0, LINHAS_MAXIMAS - 1), "(texto continua no aplicativo)"] : linhas;
  });
  folha.tabela({
    head: [["Data", "Ida", "Trabalho", "Intervalo", "Volta", "Trabalho", "Viagem", "Km"]],
    body: apontamentos.map((item) => {
      const total = calcularTotais(item);
      const dia = new Date(`${item.data}T12:00:00`);
      const semana = dia.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      return [
        `${item.data.slice(8, 10)}/${item.data.slice(5, 7)}  ${semana}`,
        range(item.viagem_ida_saida, item.viagem_ida_chegada) || "–", range(item.trabalho_inicio, item.trabalho_fim) || "–",
        range(item.intervalo_inicio, item.intervalo_fim) || "–", range(item.viagem_volta_saida, item.viagem_volta_chegada) || "–",
        total.trabalho > 0 ? formatMinutes(total.trabalho) : "–", total.viagem > 0 ? formatMinutes(total.viagem) : "–", total.km > 0 ? total.km.toLocaleString("pt-BR") : "–",
      ];
    }),
    foot: [["Total", "", "", "", "", formatMinutes(totais.trabalho), formatMinutes(totais.viagem), totais.km.toLocaleString("pt-BR")]],
    columnStyles: {
      0: { cellWidth: 24, fontStyle: "bold", textColor: COR.tinta }, 1: { cellWidth: 26 }, 2: { cellWidth: 26 }, 3: { cellWidth: 26 }, 4: { cellWidth: 26 },
      5: { cellWidth: 19, halign: "right" }, 6: { cellWidth: 19, halign: "right" }, 7: { cellWidth: 16, halign: "right" },
    },
    didParseCell: (data) => {
      if (data.section !== "body" && data.column.index >= 5) data.cell.styles.halign = "right";
      const linhas = data.section === "body" ? linhasDoDia[data.row.index] ?? [] : [];
      if (linhas.length) { data.cell.styles.valign = "top"; data.cell.styles.minCellHeight = 7.4 + linhas.length * passo; }
    },
    // The details share the row with the hours, so a page break never separates them.
    didDrawCell: (data) => {
      const linhas = data.section === "body" && data.column.index === 1 ? linhasDoDia[data.row.index] ?? [] : [];
      if (!linhas.length) return;
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...COR.suave);
      linhas.forEach((linha, indice) => doc.text(linha, data.cell.x + 1.8, data.cell.y + 8.4 + indice * passo));
    },
  });
}
