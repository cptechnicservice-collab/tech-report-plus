/** Bridge between the PDF modules and the preview screen, which is mounted once for the signed-in area. */
export type OpcaoPdf = { id: string; rotulo: string; ligada: boolean };
export type ExtrasPrevia = {
  /** Ready-to-send text for e-mail or WhatsApp. */
  mensagem?: string;
  opcoes?: OpcaoPdf[];
  refazer?: (ligadas: Record<string, boolean>) => Promise<File>;
  /** Runs after the file was shared; receives the exact file. */
  aoEnviar?: (arquivo: File) => void;
};
export type PedidoPrevia = ExtrasPrevia & { arquivo: File; titulo: string };

let ouvinte: ((pedido: PedidoPrevia) => void) | null = null;

export function registrarPrevia(abrir: (pedido: PedidoPrevia) => void) {
  ouvinte = abrir;
  return () => { if (ouvinte === abrir) ouvinte = null; };
}

/** False when no preview screen is mounted; the caller then shares the file directly. */
export function abrirPrevia(pedido: PedidoPrevia): boolean {
  if (!ouvinte || pedido.arquivo.type !== "application/pdf") return false;
  ouvinte(pedido);
  return true;
}

/** "cancelado" keeps the preview open; "baixado" is the fallback for browsers without file sharing. */
export async function compartilharArquivo(arquivo: File, titulo: string, texto?: string): Promise<"enviado" | "cancelado" | "baixado"> {
  const dados = { files: [arquivo], title: titulo, ...(texto ? { text: texto } : {}) };
  if (navigator.share && navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share(dados); return "enviado"; } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelado";
    }
  }
  const url = URL.createObjectURL(arquivo);
  const link = document.createElement("a");
  link.href = url;
  link.download = arquivo.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return "baixado";
}
