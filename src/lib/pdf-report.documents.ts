import { obterArquivoDataUrl } from "./arquivos";
import { formatDateBR, type Cliente } from "@/lib/apontamentos";
import { formatCurrency, type ValorVigencia } from "@/lib/financeiro";
import type { Orcamento } from "@/lib/orcamentos";
import { COR, criarFolha, DOCUMENTO } from "./pdf-kit";
import { fileDate, filePart, shareOrDownloadPdf, valorPorExtenso } from "./pdf-report.utils";

const direita = { halign: "right" as const };
const semSimbolo = (valor: number) => formatCurrency(valor).replace(/R\$\s?/, "");
const localidade = (cliente: Pick<Cliente, "cidade" | "uf">) => [cliente.cidade, cliente.uf].filter(Boolean).join(" / ");
const assinaturaMensagem = (contato: string) => ["", "Atenciosamente,", contato, DOCUMENTO.marca];
const textoReais = (valor: number) => formatCurrency(valor).replace(/\u00a0/g, " ");

export async function generatePaymentReceipt(input: {
  cliente: Cliente; inicio: string; fim: string; valorRecebido: number; formaPagamento: string; dataRecebimento: string; parcela?: string;
}) {
  const folha = await criarFolha({ titulo: "Recibo de pagamento", data: `Recebido em ${formatDateBR(input.dataRecebimento)}`, referencia: input.cliente.nome });
  folha.informacoes([
    { rotulo: "Recebemos de", valor: input.cliente.razao_social?.trim() || input.cliente.nome, detalhes: [input.cliente.cnpj ? `CNPJ/CPF: ${input.cliente.cnpj}` : null, localidade(input.cliente)] },
    { rotulo: "Forma de pagamento", valor: input.formaPagamento, detalhes: [input.parcela] },
  ], [112, 70]);
  folha.indicadores([{ rotulo: "Valor recebido", valor: formatCurrency(input.valorRecebido) }]);
  folha.y += 7;
  folha.paragrafos(`Recebemos a importância de ${valorPorExtenso(input.valorRecebido)}, referente ao relatório do período de ${formatDateBR(input.inicio)} a ${formatDateBR(input.fim)}, e damos quitação do valor acima.`, 10);
  folha.y += 26;
  folha.escrever(folha.contato, 14, folha.y + 4, 8.5, COR.tinta, true);
  folha.doc.setDrawColor(...COR.suave); folha.doc.setLineWidth(0.25); folha.doc.line(14, folha.y, 98, folha.y);
  folha.escrever(DOCUMENTO.razaoSocial, 14, folha.y + 8, 7.5, COR.suave);
  folha.rodape();
  await shareOrDownloadPdf(folha.doc, `RECIBO_CPTECHNIC_${filePart(input.cliente.nome)}_${fileDate(input.dataRecebimento)}.pdf`, `Recibo CP TECHNIC, ${input.cliente.nome}`, {
    mensagem: ["Olá,", "", `Segue o recibo de ${textoReais(input.valorRecebido)}, recebido em ${formatDateBR(input.dataRecebimento)}.`, ...assinaturaMensagem(folha.contato)].join("\n"),
  });
}

export async function generateQuotePdf(orcamento: Orcamento) {
  const itens = await Promise.all(orcamento.itens.map(async (item) => ({ ...item, foto_data_url: await obterArquivoDataUrl(item.foto_data_url) })));
  const cliente = orcamento.cliente_snapshot;
  const folha = await criarFolha({ titulo: "Orçamento", numero: `Nº ${orcamento.numero}`, data: `Emitido em ${formatDateBR(orcamento.data)}`, referencia: cliente.nome });
  folha.informacoes([
    { rotulo: "Cliente", valor: cliente.razao_social?.trim() || cliente.nome, detalhes: [cliente.cnpj ? `CNPJ/CPF: ${cliente.cnpj}` : null, localidade(cliente)] },
    { rotulo: "Validade", valor: `${orcamento.validade_dias} dias` },
    { rotulo: "Pagamento", valor: orcamento.formas_pagamento.join(", ") || "A combinar", detalhes: [orcamento.condicoes_pagamento] },
  ], [92, 32, 58]);
  const temFoto = itens.some((item) => item.foto_data_url);
  const f = temFoto ? 1 : 0;
  folha.secao("Itens");
  folha.tabela({
    head: [[...(temFoto ? [""] : []), "Descrição", "Quantidade", "Valor unitário (R$)", "Total (R$)"]],
    body: itens.map((item) => [...(temFoto ? [""] : []), `${item.nome}${item.codigo ? `\nCódigo ${item.codigo}` : ""}`, `${item.quantidade.toLocaleString("pt-BR")} ${item.unidade}`, semSimbolo(item.valor_unitario), semSimbolo(item.quantidade * item.valor_unitario)]),
    columnStyles: temFoto
      ? { 0: { cellWidth: 17 }, 1: { cellWidth: 65 }, 2: { cellWidth: 30, ...direita }, 3: { cellWidth: 36, ...direita }, 4: { cellWidth: 34, ...direita } }
      : { 0: { cellWidth: 82 }, 1: { cellWidth: 30, ...direita }, 2: { cellWidth: 36, ...direita }, 3: { cellWidth: 34, ...direita } },
    didParseCell: (data) => {
      if (data.section === "head" && data.column.index >= 1 + f) data.cell.styles.halign = "right";
      if (data.section === "body" && itens[data.row.index]?.foto_data_url) data.cell.styles.minCellHeight = 15.5;
    },
    didDrawCell: (data) => {
      const foto = temFoto && data.section === "body" && data.column.index === 0 ? itens[data.row.index]?.foto_data_url : null;
      if (foto) try { folha.imagem(foto, data.cell.x + 1, data.cell.y + 1, 13.5, 13.5, true); } catch { /* A damaged photo must not block the document. */ }
    },
  });
  if (orcamento.observacoes?.trim()) { folha.secao("Observações", 14); folha.paragrafos(orcamento.observacoes.trim()); }
  const desconto = orcamento.subtotal - orcamento.total;
  folha.totais([
    ...(orcamento.total_produtos > 0 ? [["Produtos", semSimbolo(orcamento.total_produtos)] as [string, string]] : []),
    ...(orcamento.total_servicos > 0 ? [["Serviços", semSimbolo(orcamento.total_servicos)] as [string, string]] : []),
    ...(desconto > 0.004 ? [["Desconto", `- ${semSimbolo(desconto)}`] as [string, string]] : []),
  ], "TOTAL", formatCurrency(orcamento.total), undefined, 32);
  folha.assinaturas([{ titulo: DOCUMENTO.marca, nome: folha.contato }, { titulo: "Aceite do cliente", nome: "Nome e data:" }]);
  folha.rodape();
  await shareOrDownloadPdf(folha.doc, `ORCAMENTO_${orcamento.numero}_${filePart(cliente.nome)}.pdf`, `Orçamento ${orcamento.numero}, ${cliente.nome}`, {
    mensagem: ["Olá,", "", `Segue o orçamento ${orcamento.numero}, no valor de ${textoReais(orcamento.total)}, válido por ${orcamento.validade_dias} dias.`, ...assinaturaMensagem(folha.contato)].join("\n"),
  });
}

export async function generateHourQuotePdf(input: {
  cliente: Cliente; data: string; numero: string; maquinaLocal: string; validadeDias: number; valor: ValorVigencia; observacoes: string; formasPagamento: string; condicoesPagamento: string;
}) {
  const { cliente, valor } = input;
  const folha = await criarFolha({ titulo: "Orçamento de serviços técnicos", numero: input.numero ? `Nº ${input.numero}` : undefined, data: `Emitido em ${formatDateBR(input.data)}`, referencia: cliente.nome });
  folha.informacoes([
    { rotulo: "Cliente", valor: cliente.razao_social?.trim() || cliente.nome, detalhes: [cliente.cnpj ? `CNPJ/CPF: ${cliente.cnpj}` : null, localidade(cliente)] },
    { rotulo: "Máquina / local", valor: input.maquinaLocal || "–" },
    { rotulo: "Validade", valor: `${input.validadeDias} dias` },
  ], [88, 62, 32]);
  folha.secao("Assistência técnica em máquinas HOMAG");
  folha.tabela({
    head: [["Descrição", "Unidade", "Valor unitário (R$)"]],
    body: [
      ["Hora trabalhada", "hora", semSimbolo(valor.valor_hora_trabalhada)],
      ["Hora viajada (deslocamento)", "hora", semSimbolo(valor.valor_hora_viagem)],
      ["Quilometragem rodada", "km", semSimbolo(valor.valor_km)],
      ["Almoço (alimentação)", "refeição", semSimbolo(valor.valor_meia_diaria)],
      ["Janta (alimentação)", "refeição", semSimbolo(valor.valor_diaria_inteira - valor.valor_meia_diaria)],
    ],
    columnStyles: { 0: { cellWidth: 102 }, 1: { cellWidth: 36 }, 2: { cellWidth: 44, ...direita, fontStyle: "bold" } },
    didParseCell: (data) => { if (data.section === "head" && data.column.index === 2) data.cell.styles.halign = "right"; },
  });
  folha.secao("Condições", 40);
  const condicoes = [
    `Forma de pagamento: ${input.formasPagamento || "a combinar"}.`,
    `Condições de pagamento: ${input.condicoesPagamento || "a combinar"}.`,
    "Hospedagem (hotel) por conta do cliente.",
    "Passagens aéreas, quando necessárias, por conta do cliente.",
    "Horas trabalhadas e viajadas apuradas em relatório de atendimento assinado pelo cliente.",
    "Peças e materiais não inclusos; quando necessários, orçados à parte.",
    ...input.observacoes.split("\n").map((item) => item.trim()).filter(Boolean),
  ];
  condicoes.forEach((condicao) => { folha.paragrafos(condicao, 8.5); folha.y += 1.6; });
  folha.assinaturas([{ titulo: DOCUMENTO.marca, nome: folha.contato }, { titulo: "Aceite do cliente", nome: "Nome e data:" }]);
  folha.rodape();
  await shareOrDownloadPdf(folha.doc, `ORCAMENTO_HORAS_${input.numero}_${filePart(cliente.nome)}.pdf`, `Orçamento de horas ${input.numero}, ${cliente.nome}`, {
    mensagem: ["Olá,", "", `Segue o orçamento de serviços técnicos${input.numero ? ` ${input.numero}` : ""}, válido por ${input.validadeDias} dias.`, ...assinaturaMensagem(folha.contato)].join("\n"),
  });
}
