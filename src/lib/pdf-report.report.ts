import { toast } from "sonner";
import { obterArquivoDataUrl } from "./arquivos";
import { formatDateBR, formatMinutes, somarTotais, type ApontamentoComCliente, type Cliente } from "@/lib/apontamentos";
import { arredondarCentavos, calcularTotalGeral, calcularValoresPeriodo, formatCotacaoUsd, formatCurrency, formatUsd, linhasRefeicoes, valorVigente, type TotaisFinanceiros, type ValorVigencia } from "@/lib/financeiro";
import { resumirDiariasUsd } from "@/lib/diarias-resumo";
import type { DespesaRelatorio, RelatorioSalvo } from "@/lib/relatorios";
import { COR, criarFolha, PAGINA } from "./pdf-kit";
import { lerOpcoes, normalizarOpcoes, opcoesDisponiveis, salvarOpcoes, type OpcoesRelatorio } from "./pdf-opcoes";
import type { ReportPartItem } from "./pdf-report.types";
import { detalhesDoDia, drawEntriesTable } from "./pdf-report.tables";
import { dataUrlBytes, fileDate, filePart, shareOrDownloadBlob, shareOrDownloadPdf, valorPorExtenso } from "./pdf-report.utils";

const TIPO_DESPESA: Record<NonNullable<DespesaRelatorio["tipo"]>, string> = {
  pedagio: "Pedágio", hotel: "Hotel", alimentacao: "Alimentação", combustivel: "Combustível", estacionamento: "Estacionamento", bagagem: "Excesso de bagagem", diversos: "Outros",
};
const nomeDespesa = ({ tipo, descricao }: Pick<DespesaRelatorio, "tipo" | "descricao">) => {
  const rotulo = tipo ? TIPO_DESPESA[tipo] : "";
  return !rotulo || descricao.toLowerCase().startsWith(rotulo.toLowerCase()) ? descricao : `${rotulo}: ${descricao}`;
};
const valorSemSimbolo = (valor: number) => formatCurrency(valor).replace(/R\$\s?/, "");
const numero = (valor: number) => valor.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const direita = { halign: "right" as const };

type DadosPdf = {
  cliente: Cliente; apontamentos: ApontamentoComCliente[]; valores: ValorVigencia[]; pecas: ReportPartItem[]; inicio: string; fim: string;
  financeiroSalvo?: TotaisFinanceiros | undefined; observacao: string; despesas: DespesaRelatorio[]; totalDespesasSalvo?: number | undefined; numeroRelatorio?: string | undefined; desconto: number;
  conversaoDolar: { cotacaoUsd: number | null; cotacaoData: string | null }; aviso: string;
};

async function montarRelatorio(dados: DadosPdf, opcoes: OpcoesRelatorio) {
  const { cliente, valores, inicio, fim, conversaoDolar } = dados;
  const apontamentos = [...dados.apontamentos].sort((a, b) => a.data.localeCompare(b.data));
  const pecas = await Promise.all(dados.pecas.map(async (peca) => ({ ...peca, foto_data_url: opcoes.fotos ? await obterArquivoDataUrl(peca.foto_data_url) : null })));
  const carregarAnexo = async (ref: string) => { try { return await obterArquivoDataUrl(ref) ?? ""; } catch { return ""; } };
  const despesas = await Promise.all(dados.despesas.map(async (despesa) => ({ ...despesa, anexos: opcoes.comprovantes ? await Promise.all((despesa.anexos ?? []).map(async (anexo) => typeof anexo === "string" ? await carregarAnexo(anexo) : { ...anexo, conteudo: await carregarAnexo(anexo.conteudo) })) : [] })));

  // Saved values are printed as stored; nothing here recalculates an old report.
  const totals = somarTotais(apontamentos);
  const financeiro = dados.financeiroSalvo ?? calcularValoresPeriodo(apontamentos, valores, conversaoDolar);
  const arredondar = financeiro.valoresEmCentavos ? arredondarCentavos : (v: number) => v;
  const totalPecas = arredondar(pecas.reduce((total, peca) => total + peca.preco * peca.quantidade, 0));
  const totalDespesas = arredondar(dados.totalDespesasSalvo ?? despesas.reduce((total, despesa) => total + despesa.valor, 0));
  const { descontoAplicado: desconto, total: totalGeral } = calcularTotalGeral({
    servicos: financeiro.totalGeral, pecas: totalPecas, despesas: totalDespesas, desconto: dados.desconto, valoresEmCentavos: financeiro.valoresEmCentavos === true,
  });

  const soPecas = apontamentos.length === 0 && pecas.length > 0 && financeiro.totalGeral === 0;
  const clienteFinal = apontamentos[0]?.cliente_final?.trim() || null;
  const clienteFinalComum = clienteFinal && apontamentos.every((item) => item.cliente_final?.trim() === clienteFinal) ? clienteFinal : null;
  const folha = await criarFolha({
    titulo: soPecas ? "Relatório de peças" : "Relatório de atendimento", numero: dados.numeroRelatorio, data: `Emitido em ${new Date().toLocaleDateString("pt-BR")}`,
    aviso: dados.aviso, referencia: `${cliente.nome}, ${formatDateBR(inicio)} a ${formatDateBR(fim)}`,
  });
  const { doc } = folha;

  const dias = new Set(apontamentos.map((item) => item.data)).size;
  folha.informacoes([
    { rotulo: "Cliente", valor: cliente.razao_social?.trim() || cliente.nome, detalhes: [cliente.cnpj ? `CNPJ: ${cliente.cnpj}` : null, clienteFinalComum ? `Cliente final: ${clienteFinalComum}` : null] },
    { rotulo: "Cidade", valor: [cliente.cidade, cliente.uf].filter(Boolean).join(" / ") || "Não informada" },
    { rotulo: "Período", valor: inicio === fim ? formatDateBR(inicio) : `${formatDateBR(inicio)} a ${formatDateBR(fim)}`, detalhes: [`Técnico: ${folha.contato}`] },
  ], [88, 42, 52]);
  // The same machine on every day is printed once instead of on every row.
  const maquinas = new Set(apontamentos.map((item) => detalhesDoDia({ ...item, cliente_final: null, observacoes: null }, opcoes, null).join("")));
  const maquinaUnica = apontamentos.length > 1 && maquinas.size === 1 ? [...maquinas][0] ?? "" : "";
  if (maquinaUnica) folha.informacoes([{ rotulo: "Máquina e serviço", valor: maquinaUnica }], [PAGINA.conteudo]);
  if (apontamentos.length > 0) folha.indicadores([
    { rotulo: dias === 1 ? "Dia atendido" : "Dias atendidos", valor: String(dias) },
    { rotulo: "Trabalho", valor: formatMinutes(financeiro.horasTrabalhadas) },
    { rotulo: "Viagem", valor: formatMinutes(financeiro.horasViagem) },
    { rotulo: "Km", valor: numero(financeiro.km) },
    { rotulo: "Valor total", valor: formatCurrency(totalGeral) },
  ]);

  if (apontamentos.length > 0) {
    folha.secao("Registro diário");
    drawEntriesTable(folha, apontamentos, totals, maquinaUnica ? { ...opcoes, maquina: false, serie: false } : opcoes, clienteFinalComum);
  }

  const unitario = (total: number, quantidade: number, sufixo = "") => quantidade > 0 ? `${valorSemSimbolo(total / quantidade)}${sufixo}` : "–";
  // Cent rounding can split equal dollar allowances in two groups; print them as one line with the dollar price.
  const refeicoes = new Map<string, string[]>();
  const somas = new Map<string, { quantidade: number; total: number }>();
  for (const linha of linhasRefeicoes(financeiro, valorVigente(inicio, valores))) {
    const emDolar = linha.descricao.endsWith("(US$)");
    const precos = new Set((financeiro.diariasUsd ?? []).map((item) => item.valor_usd));
    const chave = emDolar && precos.size === 1 ? linha.descricao : `${linha.descricao}:${linha.unitario}`;
    const soma = somas.get(chave) ?? { quantidade: 0, total: 0 };
    soma.quantidade += linha.quantidade;
    soma.total = arredondar(soma.total + linha.total);
    somas.set(chave, soma);
    refeicoes.set(chave, [linha.descricao, String(soma.quantidade), emDolar && precos.size === 1 ? formatUsd([...precos][0] ?? 0) : valorSemSimbolo(linha.unitario), valorSemSimbolo(soma.total)]);
  }
  const linhasServicos: string[][] = [
    ...(financeiro.valorTrabalho > 0 || financeiro.horasTrabalhadas > 0 ? [["Horas trabalhadas", formatMinutes(financeiro.horasTrabalhadas), unitario(financeiro.valorTrabalho, financeiro.horasTrabalhadas / 60, " /h"), valorSemSimbolo(financeiro.valorTrabalho)]] : []),
    ...(financeiro.valorViagem > 0 || financeiro.horasViagem > 0 ? [["Horas de viagem", formatMinutes(financeiro.horasViagem), unitario(financeiro.valorViagem, financeiro.horasViagem / 60, " /h"), valorSemSimbolo(financeiro.valorViagem)]] : []),
    ...(financeiro.valorKm > 0 || financeiro.km > 0 ? [["Deslocamento", `${numero(financeiro.km)} km`, unitario(financeiro.valorKm, financeiro.km, " /km"), valorSemSimbolo(financeiro.valorKm)]] : []),
    ...refeicoes.values(),
    ...(financeiro.pedagios > 0 ? [["Pedágios", "–", "–", valorSemSimbolo(financeiro.pedagios)]] : []),
    ...(financeiro.outrasDespesas > 0 ? [["Outras despesas", "–", "–", valorSemSimbolo(financeiro.outrasDespesas)]] : []),
  ];
  const alinharNumeros = (primeira: number) => (data: { section: string; column: { index: number }; cell: { styles: { halign: string } } }) => { if (data.section !== "body" && data.column.index >= primeira) data.cell.styles.halign = "right"; };
  const colunasValores = { 0: { cellWidth: 82 }, 1: { cellWidth: 30, ...direita }, 2: { cellWidth: 36, ...direita }, 3: { cellWidth: 34, ...direita } };
  if (linhasServicos.length > 0) {
    folha.secao("Serviços e despesas de viagem", 34);
    folha.tabela({
      head: [["Descrição", "Quantidade", "Valor unitário (R$)", "Total (R$)"]], body: linhasServicos,
      foot: [["Total dos serviços", "", "", valorSemSimbolo(financeiro.totalGeral)]], columnStyles: colunasValores, didParseCell: alinharNumeros(1),
    });
  }

  const calculadoUsd = calcularValoresPeriodo(apontamentos, valores, conversaoDolar);
  const diariasUsd = financeiro.diariasUsd?.length ? financeiro.diariasUsd : calculadoUsd.diariasUsd ?? [];
  const despesasUsd = financeiro.despesasUsd?.length ? financeiro.despesasUsd : calculadoUsd.despesasUsd ?? [];
  if (diariasUsd.length > 0 || despesasUsd.length > 0) {
    const cotacao = conversaoDolar.cotacaoUsd ?? diariasUsd[0]?.cotacao_usd ?? despesasUsd[0]?.cotacao_usd ?? 0;
    const resumo = resumirDiariasUsd(diariasUsd, despesasUsd);
    folha.secao("Conversão de dólar para real", 40);
    folha.tabela({
      pageBreak: "avoid",
      head: [[despesasUsd.length > 0 ? "VALORES EM DÓLAR" : "DIÁRIAS EM DÓLAR", ""]],
      body: [
        ...(diariasUsd.length > 0 ? [[`Dias: ${resumo.dias} (${resumo.quantidadeDias} ${resumo.quantidadeDias === 1 ? "dia" : "dias"})`, ""]] : []),
        ...resumo.grupos.map((grupo) => [`${grupo.quantidade} × ${formatUsd(grupo.valorUsd)}`, formatUsd(grupo.subtotalUsd)]),
        ...(despesasUsd.length > 0 ? [[`Despesas (${resumo.descricaoDespesas || "pedágio e outras"})`, formatUsd(resumo.despesasUsd)], ["Subtotal", formatUsd(resumo.subtotalUsd)]] : []),
        [`Cotação de ${conversaoDolar.cotacaoData ? formatDateBR(conversaoDolar.cotacaoData) : "data não informada"}`, `R$ ${formatCotacaoUsd(cotacao)}`],
      ],
      foot: [["Total em reais, já incluído nos serviços", formatCurrency(resumo.totalBrl)]],
      columnStyles: { 0: { cellWidth: 128 }, 1: { cellWidth: 54, ...direita } }, didParseCell: alinharNumeros(1),
    });
  }

  if (pecas.length > 0) {
    const temFoto = pecas.some((peca) => peca.foto_data_url);
    const foto = temFoto ? 1 : 0;
    folha.secao("Peças");
    folha.tabela({
      head: [[...(temFoto ? [""] : []), "Descrição", "Quantidade", "Valor unitário (R$)", "Total (R$)"]],
      body: pecas.map((peca) => [...(temFoto ? [""] : []), `${peca.descricao}${peca.codigo ? `\nCódigo ${peca.codigo}` : ""}`, `${numero(peca.quantidade)} ${peca.unidade}`, valorSemSimbolo(peca.preco), valorSemSimbolo(peca.preco * peca.quantidade)]),
      foot: [[...(temFoto ? [""] : []), "Total das peças", "", "", valorSemSimbolo(totalPecas)]],
      columnStyles: temFoto
        ? { 0: { cellWidth: 17 }, 1: { cellWidth: 65 }, 2: { cellWidth: 30, ...direita }, 3: { cellWidth: 36, ...direita }, 4: { cellWidth: 34, ...direita } }
        : colunasValores,
      didParseCell: (data) => {
        alinharNumeros(1 + foto)(data);
        if (data.section === "body" && pecas[data.row.index]?.foto_data_url) data.cell.styles.minCellHeight = 15.5;
      },
      didDrawCell: (data) => {
        const dataUrl = temFoto && data.section === "body" && data.column.index === 0 ? pecas[data.row.index]?.foto_data_url : null;
        if (!dataUrl) return;
        try { folha.imagem(dataUrl, data.cell.x + 1, data.cell.y + 1, 13.5, 13.5, true); } catch { /* A damaged photo must not block the document. */ }
      },
    });
  }

  if (despesas.length > 0) {
    folha.secao("Despesas adicionais");
    folha.tabela({
      head: [["Descrição", "Data", "Valor (R$)"]],
      body: despesas.map((despesa) => [nomeDespesa(despesa), despesa.data ? formatDateBR(despesa.data) : "–", valorSemSimbolo(despesa.valor)]),
      foot: [["Total das despesas", "", valorSemSimbolo(totalDespesas)]],
      columnStyles: { 0: { cellWidth: 118 }, 1: { cellWidth: 30, ...direita }, 2: { cellWidth: 34, ...direita } }, didParseCell: alinharNumeros(1),
    });
  }

  if (dados.observacao.trim()) {
    folha.secao("Observações", 14);
    folha.paragrafos(dados.observacao.trim());
  }

  // Totals and signatures stay on the same page.
  folha.totais([
    ...(!soPecas ? [["Serviços", valorSemSimbolo(financeiro.totalGeral)] as [string, string]] : []),
    ...(totalPecas > 0 ? [["Peças", valorSemSimbolo(totalPecas)] as [string, string]] : []),
    ...(totalDespesas > 0 ? [["Despesas", valorSemSimbolo(totalDespesas)] as [string, string]] : []),
    ...(desconto > 0 ? [["Desconto", `- ${valorSemSimbolo(desconto)}`] as [string, string]] : []),
  ], desconto > 0 ? "VALOR FINAL" : "TOTAL GERAL", formatCurrency(totalGeral), opcoes.extenso && totalGeral > 0 ? { rotulo: "Valor por extenso", texto: valorPorExtenso(totalGeral).replace(/^./, (letra) => letra.toUpperCase()) } : undefined, 32);
  folha.assinaturas([{ titulo: "Assinatura do técnico", nome: folha.contato }, { titulo: "Responsável do cliente", nome: "Nome e data:" }]);

  const ausentes: string[] = [];
  const anexos = despesas.flatMap((despesa) => (despesa.anexos ?? []).map((anexo, indice) => ({ despesa, anexo, indice })));
  const imagens = anexos.filter(({ anexo }) => typeof anexo === "string" || anexo.tipo === "imagem");
  const documentos = anexos.filter(({ anexo }) => typeof anexo !== "string" && anexo.tipo === "pdf");
  imagens.forEach(({ despesa, anexo, indice }, posicao) => {
    if (posicao % 4 === 0) { folha.novaPagina(); folha.escrever("Comprovantes", PAGINA.margem, folha.y + 3.5, 10, COR.tinta, true); }
    const [largura, altura] = [88, 114];
    const x = PAGINA.margem + (posicao % 2) * (largura + 6);
    const y = folha.y + 8 + Math.floor((posicao % 4) / 2) * (altura + 6);
    doc.setDrawColor(...COR.linha); doc.setLineWidth(0.2); doc.roundedRect(x, y, largura, altura, 1.6, 1.6, "S");
    try { folha.imagem(typeof anexo === "string" ? anexo : anexo.conteudo, x + 3, y + 3, largura - 6, altura - 19, true); } catch {
      const nome = typeof anexo === "string" ? `${despesa.descricao}, anexo ${indice + 1}` : anexo.nome;
      ausentes.push(nome);
      folha.escrever(folha.quebrar(`Comprovante não incluído: ${nome}`, largura - 12, 8), x + 6, y + 45, 8, COR.alerta);
    }
    folha.escrever(folha.quebrar(nomeDespesa(despesa), largura - 6, 8, true).slice(0, 2), x + 3, y + altura - 11.5, 8, COR.tinta, true);
    folha.escrever(`${formatDateBR(despesa.data ?? fim)}  |  ${formatCurrency(despesa.valor)}`, x + 3, y + altura - 3.5, 7.5, COR.suave);
  });
  const { PDFDocument } = documentos.length > 0 ? await import("pdf-lib") : { PDFDocument: null };
  const carregados: import("pdf-lib").PDFDocument[] = [];
  for (const { anexo, despesa, indice } of documentos) {
    if (typeof anexo === "string" || !PDFDocument) continue;
    try {
      if (!anexo.conteudo) throw new Error("Comprovante indisponível");
      carregados.push(await PDFDocument.load(dataUrlBytes(anexo.conteudo)));
    } catch {
      const nome = anexo.nome || `${despesa.descricao}, anexo ${indice + 1}`;
      ausentes.push(nome);
      folha.novaPagina();
      folha.escrever(folha.quebrar(`Comprovante não incluído: ${nome}`, PAGINA.conteudo, 10), PAGINA.margem, 32, 10, COR.alerta);
    }
  }
  if (ausentes.length > 0) toast.warning(`${ausentes.length} comprovante(s) não puderam ser incluídos`);
  folha.rodape(carregados.reduce((total, pdf) => total + pdf.getPageCount(), 0));

  let blob: Blob | null = null;
  if (PDFDocument) {
    const unido = await PDFDocument.load(doc.output("arraybuffer"));
    for (const origem of carregados) (await unido.copyPages(origem, origem.getPageIndices())).forEach((pagina) => unido.addPage(pagina));
    blob = new Blob([await unido.save() as BlobPart], { type: "application/pdf" });
  }
  const mensagem = [
    "Olá,", "",
    `Segue o ${soPecas ? "relatório de peças" : "relatório de atendimento"}${dados.numeroRelatorio ? ` ${dados.numeroRelatorio}` : ""}, ${inicio === fim ? `de ${formatDateBR(inicio)}` : `do período de ${formatDateBR(inicio)} a ${formatDateBR(fim)}`}${clienteFinalComum ? `, cliente final ${clienteFinalComum}` : ""}.`,
    `Valor total: ${formatCurrency(totalGeral).replace(/\u00a0/g, " ")}.`, "", "Atenciosamente,", folha.contato, "CP-Technic Service",
  ].join("\n");
  return { doc, blob, mensagem };
}

const nomeArquivo = ({ cliente, inicio, fim }: Pick<DadosPdf, "cliente" | "inicio" | "fim">) => `CPTECHNIC_${filePart(cliente.nome)}_${fileDate(inicio)}_a_${fileDate(fim)}.pdf`;

/** Same document, without opening the preview: used to keep the original when a report is marked as sent. */
export async function relatorioParaArquivo(item: RelatorioSalvo): Promise<File> {
  const dados: DadosPdf = {
    cliente: item.cliente_snapshot, apontamentos: item.apontamentos_snapshot, valores: item.valores_snapshot, pecas: item.pecas_snapshot, inicio: item.inicio, fim: item.fim,
    financeiroSalvo: item.financeiro_snapshot, observacao: item.observacao_relatorio, despesas: item.despesas_snapshot, totalDespesasSalvo: item.total_despesas, numeroRelatorio: item.numero_relatorio, desconto: item.desconto,
    conversaoDolar: { cotacaoUsd: item.cotacao_usd ?? null, cotacaoData: item.cotacao_data ?? null }, aviso: "",
  };
  const { doc, blob } = await montarRelatorio(dados, lerOpcoes(item.cliente_snapshot.id));
  return new File([blob ?? doc.output("blob")], nomeArquivo(dados), { type: "application/pdf" });
}

export async function generateClientReport(
  cliente: Cliente, apontamentos: ApontamentoComCliente[], valores: ValorVigencia[], pecas: ReportPartItem[], inicio: string, fim: string,
  financeiroSalvo?: TotaisFinanceiros, observacaoRelatorio = "", despesasRelatorio: DespesaRelatorio[] = [], numeroRelatorio?: string, desconto = 0,
  conversaoDolar: DadosPdf["conversaoDolar"] = { cotacaoUsd: null, cotacaoData: null }, avisoCabecalho = "", aoEnviar?: (arquivo: File) => void, totalDespesasSalvo?: number,
) {
  const dados: DadosPdf = { cliente, apontamentos, valores, pecas, inicio, fim, financeiroSalvo, observacao: observacaoRelatorio, despesas: despesasRelatorio, totalDespesasSalvo, numeroRelatorio, desconto, conversaoDolar, aviso: avisoCabecalho };
  const opcoes = lerOpcoes(cliente.id);
  const nome = nomeArquivo(dados);
  const titulo = `Relatório CP TECHNIC, ${cliente.nome}`;
  const pronto = await montarRelatorio(dados, opcoes);
  const extras = {
    mensagem: pronto.mensagem,
    opcoes: opcoesDisponiveis(opcoes, apontamentos, pecas.some((peca) => peca.foto_data_url), despesasRelatorio.some((despesa) => despesa.anexos?.length)),
    refazer: async (ligadas: Record<string, boolean>) => {
      const novas = normalizarOpcoes({ ...opcoes, ...ligadas });
      const { doc, blob } = await montarRelatorio(dados, novas);
      salvarOpcoes(cliente.id, novas);
      return new File([blob ?? doc.output("blob")], nome, { type: "application/pdf" });
    },
    ...(aoEnviar ? { aoEnviar } : {}),
  };
  if (pronto.blob) await shareOrDownloadBlob(pronto.blob, nome, titulo, extras);
  else await shareOrDownloadPdf(pronto.doc, nome, titulo, extras);
}
