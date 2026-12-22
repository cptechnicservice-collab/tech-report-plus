import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, Copy, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { enviarPdfsPendentes } from "@/lib/pdf-enviados";
import { compartilharArquivo, registrarPrevia, type PedidoPrevia } from "@/lib/pdf-previa";

/** Draws the real file, so the preview is exactly what the customer receives. */
async function desenharPaginas(arquivo: File, destino: HTMLElement, cancelado: () => boolean) {
  // Browser only: keeps the PDF engine out of the server bundle.
  if (import.meta.env.SSR) return;
  // Loading the worker module on the page avoids a separate worker file, which the offline cache would miss.
  const [pdfjs] = await Promise.all([import("pdfjs-dist/build/pdf.min.mjs"), import("pdfjs-dist/build/pdf.worker.min.mjs")]);
  const tarefa = pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false });
  const pdf = await tarefa.promise;
  try {
    const telas: HTMLCanvasElement[] = [];
    for (let numero = 1; numero <= pdf.numPages; numero += 1) {
      if (cancelado()) return;
      const pagina = await pdf.getPage(numero);
      const base = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({ scale: 1240 / base.width });
      const tela = document.createElement("canvas");
      tela.width = viewport.width;
      tela.height = viewport.height;
      tela.className = "block w-full rounded-md bg-white shadow-md";
      tela.setAttribute("role", "img");
      tela.setAttribute("aria-label", `Página ${numero} de ${pdf.numPages}`);
      const contexto = tela.getContext("2d");
      if (!contexto) throw new Error("Prévia indisponível");
      await pagina.render({ canvasContext: contexto, viewport }).promise;
      telas.push(tela);
    }
    if (!cancelado()) destino.replaceChildren(...telas);
  } finally { void tarefa.destroy(); }
}

export function PreviaPdf() {
  const [pedido, setPedido] = useState<PedidoPrevia | null>(null);
  const [situacao, setSituacao] = useState<"carregando" | "pronta" | "falhou">("carregando");
  const [refazendo, setRefazendo] = useState(false);
  const [ampliada, setAmpliada] = useState(false);
  const paginas = useRef<HTMLDivElement | null>(null);
  const versao = useRef(0);

  useEffect(() => registrarPrevia((novo) => { setAmpliada(false); setPedido(novo); }), []);
  useEffect(() => {
    // Originals kept while offline go up as soon as there is internet.
    const enviar = () => void enviarPdfsPendentes();
    enviar();
    window.addEventListener("online", enviar);
    return () => window.removeEventListener("online", enviar);
  }, []);

  const arquivo = pedido?.arquivo;
  const montarPaginas = useCallback((elemento: HTMLDivElement | null) => {
    paginas.current = elemento;
    if (!elemento || !arquivo) return;
    const atual = ++versao.current;
    setSituacao("carregando");
    desenharPaginas(arquivo, elemento, () => versao.current !== atual)
      .then(() => { if (versao.current === atual) setSituacao("pronta"); })
      .catch(() => { if (versao.current === atual) { elemento.replaceChildren(); setSituacao("falhou"); } });
  }, [arquivo]);

  const fechar = () => { versao.current += 1; setPedido(null); };
  const alternar = async (id: string) => {
    if (!pedido?.refazer || !pedido.opcoes) return;
    const opcoes = pedido.opcoes.map((opcao) => opcao.id === id ? { ...opcao, ligada: !opcao.ligada } : opcao);
    setRefazendo(true);
    try {
      const novo = await pedido.refazer(Object.fromEntries(opcoes.map((opcao) => [opcao.id, opcao.ligada])));
      setPedido((atual) => atual === pedido ? { ...pedido, opcoes, arquivo: novo } : atual);
    } catch { toast.error("Não foi possível atualizar o PDF."); } finally { setRefazendo(false); }
  };
  const enviar = async (comMensagem: boolean) => {
    if (!pedido) return;
    const resultado = await compartilharArquivo(pedido.arquivo, pedido.titulo, comMensagem ? pedido.mensagem : undefined);
    if (resultado === "cancelado") return;
    if (resultado === "baixado") toast.success("PDF salvo nos downloads");
    fechar();
    pedido.aoEnviar?.(pedido.arquivo);
  };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(pedido?.mensagem ?? ""); toast.success("Mensagem copiada"); } catch { toast.error("Não foi possível copiar a mensagem."); }
  };

  return (
    <Dialog.Root open={Boolean(pedido)} onOpenChange={(aberto) => { if (!aberto) fechar(); }}>
      <Dialog.Portal>
        <Dialog.Content aria-describedby={undefined} className="app-page fixed inset-0 z-[70] mx-auto flex max-w-3xl flex-col bg-background outline-none">
          <div className="app-header flex items-center gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-lg font-bold leading-tight">Conferir PDF</Dialog.Title>
              <p className="truncate text-sm text-header-muted">{pedido?.titulo}</p>
            </div>
            <Dialog.Close className="app-header-volta press" aria-label="Fechar"><X className="h-5 w-5" /></Dialog.Close>
          </div>
          {pedido?.opcoes?.length ? <div className="scrollbar-none flex shrink-0 gap-2 overflow-x-auto border-b border-border bg-card px-4 py-2.5" role="group" aria-label="O que aparece no PDF">
            {pedido.opcoes.map((opcao) => <button key={opcao.id} type="button" aria-pressed={opcao.ligada} disabled={refazendo} onClick={() => void alternar(opcao.id)} className={`press flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold disabled:opacity-60 ${opcao.ligada ? "border-primary bg-tint text-primary" : "border-border text-muted-foreground"}`}>
              {opcao.ligada ? <Check className="h-4 w-4" /> : null}{opcao.rotulo}
            </button>)}
          </div> : null}
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-muted p-3" aria-busy={situacao === "carregando" || refazendo}>
            {situacao === "carregando" ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Preparando a prévia…</p> : null}
            {situacao === "falhou" ? <p role="status" className="py-10 text-center text-sm text-muted-foreground">Não foi possível mostrar a prévia neste aparelho. O PDF está pronto e pode ser enviado.</p> : null}
            <button type="button" aria-label={ampliada ? "Reduzir páginas" : "Ampliar páginas"} onClick={() => setAmpliada((valor) => !valor)} className={`block transition-opacity ${ampliada ? "w-[210%]" : "w-full"} ${refazendo ? "opacity-40" : ""}`}>
              <div ref={montarPaginas} className="space-y-3" />
            </button>
          </div>
          <div className="shrink-0 space-y-2 border-t border-border bg-card px-4 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-3">
            <Button className="h-14 w-full rounded-2xl text-base font-semibold" disabled={refazendo} onClick={() => void enviar(Boolean(pedido?.mensagem))}><Send className="mr-2 h-5 w-5" />{pedido?.mensagem ? "Enviar com mensagem" : "Enviar PDF"}</Button>
            {pedido?.mensagem ? <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-11 rounded-xl" disabled={refazendo} onClick={() => void enviar(false)}>Só o PDF</Button>
              <Button variant="outline" className="h-11 rounded-xl" onClick={() => void copiar()}><Copy className="mr-1.5 h-4 w-4" />Copiar mensagem</Button>
            </div> : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
