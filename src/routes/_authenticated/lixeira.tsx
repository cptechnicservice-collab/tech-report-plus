import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { formatCurrency } from "@/lib/financeiro";
import { listarLixeira, NOMES_TABELAS, nomeDoRegistro, restaurarRegistro, valorDoRegistro, type RegistroVersao } from "@/lib/versoes";

export const Route = createFileRoute("/_authenticated/lixeira")({
  head: () => ({ meta: [
    { title: "Lixeira — CP TECHNIC Horas" },
    { name: "description", content: "Recupere registros excluídos com seus dados originais." },
    { property: "og:title", content: "Lixeira — CP TECHNIC Horas" },
    { property: "og:description", content: "Restauração privada de registros excluídos." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Lixeira,
});

function Lixeira() {
  const queryClient = useQueryClient();
  const [selecionada, setSelecionada] = useState<RegistroVersao | null>(null);
  const versoes = useQuery({ queryKey: ["lixeira"], queryFn: listarLixeira, networkMode: "always", retry: false });
  const restaurar = useMutation({
    mutationFn: restaurarRegistro,
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      setSelecionada(null);
      toast.success("Registro restaurado");
    },
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível restaurar"),
  });
  return <PageShell title="Lixeira" subtitle="Registros excluídos podem ser recuperados" backTo="/mais">
    <Section title="Itens excluídos" hint="Requer internet">
      {versoes.isPending ? <p className="py-4 text-sm text-muted-foreground">Carregando...</p> : versoes.isError ? <div className="py-4"><p className="text-sm text-muted-foreground">{versoes.error instanceof Error ? versoes.error.message : "Não foi possível consultar a lixeira."}</p><Button variant="outline" className="mt-3" onClick={() => void versoes.refetch()}>Tentar novamente</Button></div> : versoes.data.length === 0 ? <div className="py-8 text-center"><Trash2 className="mx-auto h-8 w-8 text-muted-foreground" /><p className="mt-3 text-sm text-muted-foreground">Nenhum registro excluído para restaurar.</p></div> : <ul className="-my-3 divide-y divide-border">
        {versoes.data.map(versao => {
          const valor = valorDoRegistro(versao);
          const dataRegistro = typeof versao.dados["data"] === "string" ? versao.dados["data"] : null;
          return <li key={versao.id} className="py-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
              <div className="min-w-0"><p className="text-xs font-medium text-muted-foreground">{NOMES_TABELAS[versao.tabela]}</p><p className="truncate font-semibold">{nomeDoRegistro(versao)}</p><p className="mt-1 text-xs text-muted-foreground">{dataRegistro ? `Atendimento ${dataRegistro.split("-").reverse().join("/")} · ` : ""}Excluído em {new Date(versao.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>{valor !== null ? <p className="mt-1 text-sm font-semibold tabular-nums text-primary">{formatCurrency(valor)}</p> : null}</div>
              <Button variant="outline" className="shrink-0" onClick={() => setSelecionada(versao)}><RotateCcw className="mr-2 h-4 w-4" />Restaurar</Button>
            </div>
          </li>;
        })}
      </ul>}
    </Section>
    <AlertDialog open={Boolean(selecionada)} onOpenChange={open => { if (!open && !restaurar.isPending) setSelecionada(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Restaurar este registro?</AlertDialogTitle><AlertDialogDescription>{selecionada ? `${NOMES_TABELAS[selecionada.tabela]} “${nomeDoRegistro(selecionada)}” voltará com o mesmo identificador e os dados guardados na exclusão.` : ""}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={restaurar.isPending}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={restaurar.isPending} onClick={event => { event.preventDefault(); if (selecionada) restaurar.mutate(selecionada); }}>{restaurar.isPending ? "Restaurando..." : "Restaurar"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </PageShell>;
}
