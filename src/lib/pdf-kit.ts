import type jsPDF from "jspdf";
import type { UserOptions } from "jspdf-autotable";
import reportLogoAsset from "@/assets/cp-technic-homag-logo.png.asset.json";
import { obterArquivoDataUrl } from "./arquivos";
import { ensureEmpresa, type DadosEmpresa } from "./empresa";
import { fallbackLogo, imageUrlToDataUrl } from "./pdf-report.utils";

/**
 * One visual identity for every PDF. Contact data comes from "Dados da empresa".
 * The printed address is fixed on purpose: the registered one is the shipping address (owner's decision, 22/12/2026).
 */
export const DOCUMENTO = {
  marca: "CP-Technic Service",
  razaoSocial: "CP TECHNIC SERVICE MANUTENÇÃO DE MÁQUINAS LTDA",
  cnpj: "46.696.388/0001-08",
  endereco: "Rua Agostino Carini, 181, Fátima, Bento Gonçalves-RS, CEP 95702-412",
  tecnico: "Clarel Pavan",
} as const;

export const COR = {
  tinta: [18, 28, 45], texto: [38, 50, 66], suave: [92, 105, 122], azul: [23, 71, 209],
  azulClaro: [234, 240, 254], fundo: [245, 247, 250], linha: [214, 221, 230], branco: [255, 255, 255], alerta: [180, 83, 9],
} satisfies Record<string, [number, number, number]>;
export const PAGINA = { largura: 210, altura: 297, margem: 14, conteudo: 182, topo: 22, base: 278 } as const;

export function telefoneBr(valor?: string | null) {
  const n = (valor ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return /^\d{10,11}$/.test(n) ? `+55 (${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : (valor ?? "").trim();
}

/** The original logo has 668 KB; a print-sized copy keeps each PDF light enough for e-mail. */
async function reduzirLogo(dataUrl: string) {
  try {
    if (typeof document === "undefined" || !dataUrl) return dataUrl;
    const imagem = new Image();
    imagem.src = dataUrl;
    await imagem.decode();
    const escala = Math.min(1, 520 / imagem.naturalWidth);
    const tela = document.createElement("canvas");
    tela.width = Math.round(imagem.naturalWidth * escala);
    tela.height = Math.round(imagem.naturalHeight * escala);
    const contexto = tela.getContext("2d");
    if (!contexto || tela.width === 0) return dataUrl;
    contexto.fillStyle = "#fff";
    contexto.fillRect(0, 0, tela.width, tela.height);
    contexto.drawImage(imagem, 0, 0, tela.width, tela.height);
    return tela.toDataURL("image/jpeg", 0.92);
  } catch { return dataUrl; }
}

async function carregarLogo(empresa: DadosEmpresa) {
  for (const ler of [() => obterArquivoDataUrl(empresa.logo_data_url), () => imageUrlToDataUrl(reportLogoAsset.url), fallbackLogo]) {
    try { const logo = await ler(); if (logo) return await reduzirLogo(logo); } catch { /* Try the next source. */ }
  }
  return "";
}

export type CampoInfo = { rotulo: string; valor: string; detalhes?: (string | null | undefined)[] };

export async function criarFolha(input: { titulo: string; numero?: string | undefined; data: string; aviso?: string; referencia?: string }) {
  const [{ default: JsPDF }, { default: autoTable }, empresa] = await Promise.all([import("jspdf"), import("jspdf-autotable"), ensureEmpresa()]);
  const doc: jsPDF = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const logo = await carregarLogo(empresa);
  const { largura, margem, conteudo, topo, base, altura } = PAGINA;
  const direita = largura - margem;
  const contato = empresa.contato?.trim() || DOCUMENTO.tecnico;
  const cnpj = empresa.cnpj?.trim() || DOCUMENTO.cnpj;
  doc.setProperties({ title: [input.titulo, input.numero].filter(Boolean).join(" "), author: DOCUMENTO.marca, subject: input.referencia ?? input.titulo, creator: DOCUMENTO.marca });
  doc.setLanguage("pt-BR");
  let y = 0;

  const escrever = (texto: string | string[], x: number, linha: number, tamanho: number, cor: [number, number, number] = COR.texto, negrito = false, alinhar: "left" | "right" | "center" = "left") => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(tamanho);
    doc.setTextColor(...cor);
    doc.text(texto, x, linha, { align: alinhar });
  };
  const quebrar = (texto: string, larguraMaxima: number, tamanho: number, negrito = false) => {
    doc.setFont("helvetica", negrito ? "bold" : "normal");
    doc.setFontSize(tamanho);
    return doc.splitTextToSize(texto, larguraMaxima) as string[];
  };
  const imagem = (dataUrl: string, x: number, topoImagem: number, larguraMaxima: number, alturaMaxima: number, centralizar = false) => {
    const { width, height } = doc.getImageProperties(dataUrl);
    const escala = Math.min(larguraMaxima / width, alturaMaxima / height);
    const [w, h] = [width * escala, height * escala];
    doc.addImage(dataUrl, dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG", x + (centralizar ? (larguraMaxima - w) / 2 : 0), topoImagem + (centralizar ? (alturaMaxima - h) / 2 : 0), w, h, undefined, "FAST");
    return w;
  };

  // First page letterhead.
  let empresaX: number = margem;
  if (logo) { try { empresaX = margem + imagem(logo, margem, 11, 36, 21) + 5; } catch { /* An unreadable logo must not block the document. */ } }
  escrever(DOCUMENTO.marca, empresaX, 15, 12, COR.tinta, true);
  escrever([DOCUMENTO.razaoSocial, `CNPJ ${cnpj}`, DOCUMENTO.endereco, [telefoneBr(empresa.telefone), empresa.email].filter(Boolean).join("  |  ")].filter(Boolean), empresaX, 19.6, 6.8, COR.suave);
  doc.setFillColor(...COR.azul);
  doc.rect(margem, 36, conteudo, 0.9, "F");
  escrever(input.titulo, margem, 45.5, 15, COR.tinta, true);
  if (input.numero) escrever(input.numero, direita, 43, 9, COR.azul, true, "right");
  escrever(input.data, direita, input.numero ? 47.5 : 45.5, 7.5, COR.suave, false, "right");
  y = 52;
  if (input.aviso) { escrever(input.aviso, margem, 51, 8.5, COR.alerta, true); y = 56; }

  const cabecalhoContinuacao = () => {
    escrever(DOCUMENTO.marca, margem, 12, 8, COR.tinta, true);
    escrever([input.titulo, input.numero].filter(Boolean).join(" "), direita, 12, 7.5, COR.suave, false, "right");
    doc.setFillColor(...COR.azul);
    doc.rect(margem, 14.5, conteudo, 0.5, "F");
  };
  const novaPagina = () => {
    doc.addPage();
    cabecalhoContinuacao();
    y = topo;
  };
  const garantir = (alturaNecessaria: number) => { if (y + alturaNecessaria > base) novaPagina(); };

  const secao = (titulo: string, espacoMinimo = 24) => {
    y += 5;
    garantir(espacoMinimo);
    escrever(titulo, margem, y + 3.5, 10, COR.tinta, true);
    y += 6;
  };

  const tabela = (opcoes: UserOptions) => {
    const primeira = doc.getNumberOfPages();
    const cabecalhos = new Set<number>([primeira]);
    autoTable(doc, {
      ...opcoes,
      startY: y,
      margin: { left: margem, right: margem, top: topo, bottom: altura - base },
      theme: "plain",
      rowPageBreak: opcoes.rowPageBreak ?? "avoid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: { top: 1.7, bottom: 1.7, left: 1.8, right: 1.8 }, valign: "middle", overflow: "linebreak", textColor: COR.texto, lineColor: COR.linha, lineWidth: { bottom: 0.15 }, ...opcoes.styles },
      headStyles: { fillColor: COR.fundo, textColor: COR.suave, fontStyle: "bold", fontSize: 7, lineColor: COR.linha, lineWidth: { bottom: 0.3 }, ...opcoes.headStyles },
      footStyles: { textColor: COR.tinta, fontStyle: "bold", lineColor: COR.tinta, lineWidth: { top: 0.35 }, ...opcoes.footStyles },
      showFoot: "lastPage",
      didDrawPage: () => {
        const pagina = doc.getNumberOfPages();
        if (cabecalhos.has(pagina)) return;
        cabecalhos.add(pagina);
        cabecalhoContinuacao();
      },
    });
    y = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  };

  /** Label/value columns with equal height; long names wrap instead of being cut. */
  const informacoes = (campos: CampoInfo[], larguras: number[]) => {
    const espaco = 5;
    const blocos = campos.map((campo, indice) => {
      const util = (larguras[indice] ?? 40) - espaco;
      return { campo, valor: quebrar(campo.valor || "—", util, 9.5, true), detalhes: (campo.detalhes ?? []).filter((d): d is string => Boolean(d?.trim())).flatMap((d) => quebrar(d, util, 7.5)) };
    });
    const alturaBloco = Math.max(...blocos.map((b) => 5 + b.valor.length * 4.1 + b.detalhes.length * 3.4));
    let x: number = margem;
    blocos.forEach((bloco, indice) => {
      escrever(bloco.campo.rotulo, x, y + 2.5, 7, COR.suave);
      escrever(bloco.valor, x, y + 7, 9.5, COR.tinta, true);
      if (bloco.detalhes.length) escrever(bloco.detalhes, x, y + 7 + bloco.valor.length * 4.1, 7.5, COR.suave);
      x += larguras[indice] ?? 40;
    });
    y += alturaBloco + 3;
  };

  /** Executive figures; the last one is the total and gets the brand color. */
  const indicadores = (itens: { rotulo: string; valor: string }[]) => {
    const vao = 2.5;
    const destaque = 52;
    const w = itens.length > 1 ? (conteudo - destaque - vao * (itens.length - 1)) / (itens.length - 1) : conteudo;
    let x: number = margem;
    itens.forEach((item, indice) => {
      const ultimo = indice === itens.length - 1;
      const larguraItem = ultimo && itens.length > 1 ? destaque : w;
      doc.setFillColor(...(ultimo ? COR.azul : COR.fundo));
      doc.roundedRect(x, y, larguraItem, 14.5, 1.6, 1.6, "F");
      escrever(item.rotulo, x + 3.5, y + 5, 7, ultimo ? [214, 225, 255] : COR.suave);
      escrever(item.valor, x + 3.5, y + 11.2, 12, ultimo ? COR.branco : COR.tinta, true);
      x += larguraItem + vao;
    });
    y += 14.5;
  };

  const paragrafos = (texto: string, tamanho = 8.5) => {
    const passo = tamanho * 0.42;
    for (const linha of texto.split("\n").flatMap((item) => item.trim() ? quebrar(item, conteudo, tamanho) : [""])) {
      garantir(passo);
      escrever(linha, margem, y + passo * 0.75, tamanho);
      y += passo;
    }
  };

  const totais = (linhas: [string, string][], rotulo: string, valor: string, lateral?: { rotulo: string; texto: string }, reserva = 0) => {
    const w = 84;
    const x = direita - w;
    const alturaCaixa = linhas.length * 5.4 + 15;
    y += 5;
    garantir(alturaCaixa + reserva);
    if (lateral) {
      escrever(lateral.rotulo, margem, y + 4, 7, COR.suave);
      escrever(quebrar(lateral.texto, conteudo - w - 10, 8.5), margem, y + 8.5, 8.5, COR.texto);
    }
    linhas.forEach(([nome, quantia], indice) => {
      const linha = y + 4 + indice * 5.4;
      escrever(nome, x + 4, linha, 8.5, COR.suave);
      escrever(quantia, direita - 4, linha, 8.5, COR.texto, true, "right");
    });
    const faixa = y + linhas.length * 5.4 + 1.5;
    doc.setFillColor(...COR.azul);
    doc.roundedRect(x, faixa, w, 12, 1.6, 1.6, "F");
    escrever(rotulo, x + 4, faixa + 7.4, 8.5, [214, 225, 255], true);
    escrever(valor, direita - 4, faixa + 7.8, 14, COR.branco, true, "right");
    y = faixa + 12;
  };

  const assinaturas = (campos: { titulo: string; nome?: string }[]) => {
    garantir(30);
    const linha = Math.max(y + 20, base - 12);
    const vao = 16;
    const w = campos.length > 1 ? (conteudo - vao) / 2 : 84;
    campos.forEach((campo, indice) => {
      const x = margem + indice * (w + vao);
      doc.setDrawColor(...COR.suave);
      doc.setLineWidth(0.25);
      doc.line(x, linha, x + w, linha);
      escrever(campo.titulo, x, linha + 4, 7.5, COR.suave);
      if (campo.nome) escrever(campo.nome, x, linha + 8, 8, COR.tinta, true);
    });
    y = linha + 9;
  };

  const rodape = (paginasExtras = 0) => {
    const total = doc.getNumberOfPages();
    for (let pagina = 1; pagina <= total; pagina += 1) {
      doc.setPage(pagina);
      doc.setDrawColor(...COR.linha);
      doc.setLineWidth(0.2);
      doc.line(margem, altura - 13, direita, altura - 13);
      escrever(`${DOCUMENTO.marca}  |  CNPJ ${cnpj}`, margem, altura - 8.5, 7, COR.suave);
      escrever(`Página ${pagina} de ${total + paginasExtras}`, direita, altura - 8.5, 7, COR.suave, false, "right");
    }
  };

  return {
    doc, empresa, contato, escrever, quebrar, imagem, novaPagina, garantir, secao, tabela, informacoes, indicadores, paragrafos, totais, assinaturas, rodape,
    get y() { return y; }, set y(valor: number) { y = valor; },
  };
}
export type Folha = Awaited<ReturnType<typeof criarFolha>>;
