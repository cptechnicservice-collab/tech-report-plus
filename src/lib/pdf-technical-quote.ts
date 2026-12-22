import type { jsPDF } from "jspdf";
import type { Cliente } from "@/lib/apontamentos";
import { formatDateBR, todayISO } from "@/lib/apontamentos";
import { formatCurrency, valorVigente, type ValorVigencia } from "@/lib/financeiro";
import { COR, criarFolha, DOCUMENTO } from "./pdf-kit";
import { shareOrDownloadPdf } from "./pdf-report.utils";

export const technicalQuoteFilename = "Orcamento-CP-Technic-HOMAG.pdf";

export function technicalQuoteRates(valores: ValorVigencia[], date: string) {
  const vigente = valorVigente(date, valores);
  const rate = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;
  return [
    ["Hora trabalhada", "hora", rate(vigente?.valor_hora_trabalhada, 170)],
    ["Hora viajada (deslocamento)", "hora", rate(vigente?.valor_hora_viagem, 120)],
    ["Quilometragem rodada", "km", rate(vigente?.valor_km, 2)],
    ["Almoço (alimentação)", "refeição", 60],
    ["Janta (alimentação)", "refeição", 60],
    ["Hospedagem / hotel (opcional)", "diária", 300],
  ] as const;
}

/** Blank form with the current rates; customer fields are filled in by hand when no customer is given. */
export async function createTechnicalQuotePdf(input: { valores?: ValorVigencia[]; cliente?: Pick<Cliente, "nome" | "cnpj">; date?: string; logo?: string | null } = {}): Promise<jsPDF> {
  const date = input.date ?? todayISO();
  const folha = await criarFolha({ titulo: "Orçamento de serviços técnicos", data: input.cliente ? `Emitido em ${formatDateBR(date)}` : "Data: ____ / ____ / ________" });
  const { doc } = folha;
  const campo = (rotulo: string, valor: string, x: number, fim: number, y: number) => {
    folha.escrever(rotulo, x, y, 7.5, COR.suave);
    const inicio = x + doc.getTextWidth(rotulo) + 2;
    doc.setDrawColor(...COR.linha); doc.setLineWidth(0.25); doc.line(inicio, y + 1, fim, y + 1);
    if (valor) folha.escrever(folha.quebrar(valor, fim - inicio, 9, true)[0] ?? "", inicio, y, 9, COR.tinta, true);
  };
  campo("Cliente", input.cliente?.nome ?? "", 14, 130, 58); campo("CNPJ/CPF", input.cliente?.cnpj ?? "", 136, 196, 58);
  campo("Máquina / modelo", "", 14, 130, 67); campo("Nº de série", "", 136, 196, 67);
  campo("Local", "", 14, 196, 76);
  folha.y = 80;
  folha.secao("Assistência técnica em máquinas HOMAG");
  folha.tabela({
    head: [["Descrição", "Unidade", "Valor unitário"]],
    body: technicalQuoteRates(input.valores ?? [], date).map(([rotulo, unidade, valor]) => [rotulo, unidade, formatCurrency(valor)]),
    columnStyles: { 0: { cellWidth: 102 }, 1: { cellWidth: 36 }, 2: { cellWidth: 44, halign: "right", fontStyle: "bold" } },
    didParseCell: (data) => { if (data.section === "head" && data.column.index === 2) data.cell.styles.halign = "right"; },
  });
  folha.secao("Condições", 40);
  [
    "Forma de pagamento: boleto ou Pix. Condições de pagamento: a combinar.",
    "Hospedagem por conta do cliente. Opcional: a CP-Technic reserva o hotel (R$ 300,00 por diária).",
    "Passagens aéreas, quando necessárias, por conta do cliente.",
    "Horas trabalhadas e viajadas apuradas em relatório de atendimento assinado pelo cliente.",
    "Peças e materiais não inclusos; quando necessários, orçados à parte.",
    "Validade deste orçamento: 30 dias a partir da data de emissão.",
  ].forEach((condicao) => { folha.paragrafos(condicao, 8.5); folha.y += 1.6; });
  folha.assinaturas([{ titulo: DOCUMENTO.marca, nome: folha.contato }, { titulo: "Aceite do cliente", nome: "Nome e data:" }]);
  folha.rodape();
  return doc;
}

export function shareTechnicalQuotePdf(doc: jsPDF) {
  return shareOrDownloadPdf(doc, technicalQuoteFilename, "Orçamento de serviços técnicos", {
    mensagem: "Olá,\n\nSegue o orçamento de serviços técnicos, com os valores de hora, viagem e quilometragem.\n\nAtenciosamente,\nCP-Technic Service",
  });
}
