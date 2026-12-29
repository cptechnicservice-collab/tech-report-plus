import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Download, FileCheck, Paperclip, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatDateBR } from "@/lib/apontamentos";
import { hashArquivo, obterArquivoDataUrl } from "@/lib/arquivos";
import { formatCurrency } from "@/lib/financeiro";
import { lerPdfsPendentes } from "@/lib/offline.pdfs";
import { subscribeOfflineStatus } from "@/lib/offline.queue";
import { guardarPdfEnviado, listarPdfsEnviados, type PdfEnviado } from "@/lib/pdf-enviados";
import { generateClientReport } from "@/lib/pdf-report";
import { shareOrDownloadBlob } from "@/lib/pdf-report.utils";
import type { RelatorioResumo } from "@/lib/relatorios";
import { listarVersoesRelatorio, obterVersaoRelatorio, restaurarVersaoRelatorio, type VersaoRelatorio } from "@/lib/versoes";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const mensagem = (error: unknown) => (error instanceof Error ? error.message : "Tente novamente com internet.");

export function VersoesRelatorioSheet({ relatorio, onClose }: { relatorio: RelatorioResumo; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [confirmar, setConfirmar] = useState<VersaoRelatorio | null>(null);
  const versoes = useQuery({ queryKey: ["relatorio-versoes", relatorio.id], queryFn: () => listarVersoesRelatorio(relatorio.id), networkMode: "always", retry: false, staleTime: 0, gcTime: 0 });
  const pdf = useMutation({
    networkMode: "always",
    mutationFn: async (versao: VersaoRelatorio) => {
      const item = await obterVersaoRelatorio(versao.id);
      const nota = `VERSÃO ANTERIOR: conteúdo válido até ${quando(versao.guardadaEm)}, depois substituído. Não é o documento atual.`;
      await generateClientReport(item.cliente_snapshot, item.apontamentos_snapshot, item.valores_snapshot, item.pecas_snapshot, item.inicio, item.fim, item.financeiro_snapshot,
        [nota, item.observacao_relatorio].filter(Boolean).join("\n"), item.despesas_snapshot, `${item.numero_relatorio} (VERSÃO ANTERIOR)`, item.desconto,
        { cotacaoUsd: item.cotacao_usd ?? null, cotacaoData: item.cotacao_data ?? null }, "", undefined, item.total_despesas);
    },
    onError: (error) => toast.error(`Não foi possível gerar o PDF: ${mensagem(error)}`),
  });
  const enviados = useQuery({ queryKey: ["relatorio-enviados", relatorio.id], queryFn: () => listarPdfsEnviados(relatorio.id), networkMode: "always", retry: false, staleTime: 0, gcTime: 0 });
  const pendentes = useQuery({ queryKey: ["relatorio-enviados-pendentes", relatorio.id], queryFn: async () => (await lerPdfsPendentes()).filter((item) => item.relatorioId === relatorio.id), networkMode: "always", staleTime: 0, gcTime: 0 });
  useEffect(() => subscribeOfflineStatus(() => { for (const key of ["relatorio-enviados", "relatorio-enviados-pendentes"]) void queryClient.invalidateQueries({ queryKey: [key, relatorio.id] }); }), [queryClient, relatorio.id]);
  const anexar = useMutation({
    networkMode: "always",
    mutationFn: (arquivo: File) => guardarPdfEnviado(arquivo, relatorio, "anexado"),
    onSuccess: () => toast.success("PDF anexado ao relatório"),
    onError: (error) => toast.error(mensagem(error)),
  });
  const original = useMutation({
    networkMode: "always",
    mutationFn: async (item: PdfEnviado) => {
      const conteudo = await obterArquivoDataUrl(item.arquivo);
      if (!conteudo) throw new Error("O arquivo não está disponível agora. Tente com internet.");
      const blob = await (await fetch(conteudo)).blob();
      if (await hashArquivo(blob) !== item.sha256) throw new Error("O arquivo guardado não confere com o original enviado.");
      await shareOrDownloadBlob(new Blob([blob], { type: "application/pdf" }), `${item.numero_relatorio ?? "relatorio"}_enviado_${item.enviado_em.slice(0, 10)}.pdf`, `Enviado em ${quando(item.enviado_em)}`);
    },
    onError: (error) => toast.error(mensagem(error)),
  });
  const restaurar = useMutation({
    networkMode: "always",
    mutationFn: (versao: VersaoRelatorio) => restaurarVersaoRelatorio(versao.id),
    onSuccess: async (result) => {
      for (const key of ["relatorios-salvos", "relatorios-apontamentos", "relatorio-completo", "relatorio-versoes"]) void queryClient.invalidateQueries({ queryKey: [key] });
      toast.success(result.queued ? "Versão salva no aparelho; será sincronizada" : "Versão restaurada");
      onClose();
    },
    onError: (error) => toast.error(mensagem(error)),
  });
  return <>
    <Drawer open onOpenChange={(open) => { if (!open) onClose(); }} shouldScaleBackground={false}>
      <DrawerContent className="mx-auto max-w-lg bg-card">
        <DrawerHeader className="text-left">
          <DrawerTitle>Histórico do relatório</DrawerTitle>
          <DrawerDescription>{relatorio.cliente_nome} · Atual: {formatCurrency(relatorio.total_geral)}</DrawerDescription>
        </DrawerHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-2 pt-3">
          <h3 className="text-sm font-semibold">PDFs enviados ao cliente</h3>
          {enviados.data?.length ? enviados.data.map((item) => <button key={item.id} type="button" disabled={original.isPending} onClick={() => original.mutate(item)} className="press flex min-h-14 w-full items-center gap-3 rounded-2xl border border-border px-4 py-3 text-left">
            <FileCheck className="h-5 w-5 shrink-0 text-success" />
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.origem === "anexado" ? "Anexado" : "Enviado"} em {quando(item.enviado_em)}</span><span className="block text-xs text-muted-foreground">{item.origem === "anexado" ? "PDF anexado por você. Valor do relatório naquele dia" : "Original guardado, sem alterações"}</span></span>
            <span className="shrink-0 text-sm font-bold tabular-nums">{formatCurrency(item.total_geral)}</span>
          </button>) : <p className="text-sm text-muted-foreground">{enviados.isLoading ? "Carregando…" : enviados.isError ? mensagem(enviados.error) : pendentes.data?.length ? "Nenhum no servidor ainda." : "Nenhum ainda. O app guarda o PDF quando você o envia pelo app e confirma o envio."}</p>}
          {pendentes.data?.map((item) => <div key={item.id} className="flex min-h-14 items-center gap-3 rounded-2xl border border-border px-4 py-3">
            <Clock className="h-5 w-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{quando(item.enviadoEm)}</span><span className="block text-xs text-muted-foreground">Só neste aparelho; sobe com internet</span></span>
            <span className="shrink-0 text-sm font-bold tabular-nums">{formatCurrency(item.total)}</span>
          </div>)}
          <Button asChild variant="outline" className="h-11 w-full rounded-xl"><label className={anexar.isPending ? "pointer-events-none opacity-50" : ""}><Paperclip className="mr-2 h-4 w-4" />{anexar.isPending ? "Guardando…" : "Anexar PDF enviado"}<input type="file" accept="application/pdf" className="sr-only" disabled={anexar.isPending} onChange={(event) => { const arquivo = event.target.files?.[0]; event.target.value = ""; if (arquivo) anexar.mutate(arquivo); }} /></label></Button>
          <h3 className="pt-2 text-sm font-semibold">Versões anteriores</h3>
          {versoes.isLoading ? <p className="py-6 text-center text-sm text-muted-foreground">Carregando…</p> : null}
          {versoes.isError ? <p className="py-6 text-center text-sm text-muted-foreground">{mensagem(versoes.error)}</p> : null}
          {versoes.data?.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nenhuma versão anterior. O app guarda uma cópia a cada alteração feita a partir de 22/12/2026.</p> : null}
          {versoes.data?.map((versao) => <div key={versao.id} className="rounded-2xl border border-border p-4">
            <div className="flex items-baseline justify-between gap-3"><p className="text-sm font-semibold">Até {quando(versao.guardadaEm)}</p><p className="font-bold tabular-nums text-primary">{formatCurrency(versao.totalGeral)}</p></div>
            <p className="mt-1 text-xs text-muted-foreground">{formatDateBR(versao.inicio)} a {formatDateBR(versao.fim)} · Recebido {formatCurrency(versao.valorRecebido)}</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="secondary" className="h-11 rounded-xl" disabled={pdf.isPending} onClick={() => pdf.mutate(versao)}><Download className="mr-2 h-4 w-4" />PDF</Button>
              <Button variant="outline" className="h-11 rounded-xl" disabled={restaurar.isPending} onClick={() => setConfirmar(versao)}><RotateCcw className="mr-2 h-4 w-4" />Restaurar</Button>
            </div>
          </div>)}
        </div>
        <DrawerFooter><DrawerClose asChild><Button variant="ghost" className="h-11 rounded-xl">Fechar</Button></DrawerClose></DrawerFooter>
      </DrawerContent>
    </Drawer>
    <AlertDialog open={Boolean(confirmar)} onOpenChange={(open) => { if (!open) setConfirmar(null); }}>
      <AlertDialogContent className="max-w-[calc(100%-2rem)] rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle>Voltar para esta versão?</AlertDialogTitle>
          <AlertDialogDescription>
            {confirmar ? `Total: de ${formatCurrency(relatorio.total_geral)} para ${formatCurrency(confirmar.totalGeral)}. Recebido: de ${formatCurrency(relatorio.valor_recebido)} para ${formatCurrency(confirmar.valorRecebido)}. ` : ""}
            Tudo volta como estava, inclusive situação, parcelas e pagamento. A versão atual fica guardada aqui e você pode voltar a ela.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => { if (confirmar) restaurar.mutate(confirmar); }}>Restaurar</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
