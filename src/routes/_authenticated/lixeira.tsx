import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/financeiro";
import { ROTULO_TABELA, TABELAS } from "@/lib/registros";
import { listarLixeira, restaurarDaLixeira } from "@/lib/versoes";

export const Route = createFileRoute("/_authenticated/lixeira")({
  head: () => ({ meta: [
    { title: "Lixeira — CP TECHNIC Horas" },
    { name: "description", content: "Veja e restaure registros excluídos." },
  ] }),
  component: Lixeira,
});

function Lixeira() {
  const queryClient = useQueryClient();
  const lista = useQuery({ queryKey: ["lixeira"], queryFn: listarLixeira, networkMode: "always", retry: false, staleTime: 0, gcTime: 0 });
  const restaurar = useMutation({
    networkMode: "always",
    mutationFn: restaurarDaLixeira,
    onSuccess: () => { toast.success("Registro restaurado"); void queryClient.invalidateQueries(); },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível restaurar"),
  });
  const itens = lista.data ?? [];
  return <PageShell title="Lixeira" subtitle="Registros excluídos a partir de 22/12/2026" backTo="/mais">
    {lista.isLoading ? <p className="py-10 text-center text-sm text-muted-foreground">Carregando…</p> : null}
    {lista.isError ? <div className="ios-group px-5 py-8 text-center"><p className="text-sm text-muted-foreground">{lista.error instanceof Error ? lista.error.message : "Não foi possível abrir a lixeira."}</p><Button variant="outline" className="mt-4 h-11 rounded-xl" onClick={() => void lista.refetch()}>Tentar de novo</Button></div> : null}
    {lista.isSuccess && itens.length === 0 ? <div className="ios-group px-5 py-10 text-center"><Trash2 className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 font-semibold">Lixeira vazia</p><p className="mt-1 text-sm text-muted-foreground">O que você excluir aparece aqui e pode ser restaurado.</p></div> : null}
    {TABELAS.filter((tabela) => itens.some((item) => item.tabela === tabela)).map((tabela) => <Section key={tabela} title={ROTULO_TABELA[tabela]}>
      <ul className="-my-4 divide-y divide-border">
        {itens.filter((item) => item.tabela === tabela).map((item) => <li key={item.versaoId} className="flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-semibold">{item.nome}</p>
            {item.incompleto ? <p className="mt-0.5 text-xs font-semibold text-attention">Voltou, mas faltam itens. Restaure de novo.</p> : null}
            <p className="mt-0.5 text-xs text-muted-foreground">{item.valor === null ? "" : `${formatCurrency(item.valor)} · `}Excluído em {new Date(item.excluidoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>
          </div>
          <Button variant="outline" className="h-11 shrink-0 rounded-xl px-3" disabled={restaurar.isPending} aria-label={`Restaurar ${item.nome}`} onClick={() => restaurar.mutate(item.versaoId)}><RotateCcw className="mr-1.5 h-4 w-4" />Restaurar</Button>
        </li>)}
      </ul>
    </Section>)}
  </PageShell>;
}
