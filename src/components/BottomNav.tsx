import { useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Clock, Ellipsis, FileText, House, Plus, Repeat2 } from "lucide-react";
import { MoreSheet } from "@/components/MoreSheet";
import { Button } from "@/components/ui/button";
import { PagamentosBanner } from "@/components/PagamentosAlertas";
import { urgentes } from "@/lib/parcelas";
import { fetchApontamentos } from "@/lib/apontamentos";
import { relatoriosConfirmados, fetchRelatoriosSalvos } from "@/lib/relatorios";

const items = [
  { to: "/painel", label: "Início", icon: House },
  { to: "/historico", label: "Histórico", icon: Clock },
  { to: "/relatorios-salvos", label: "Relatórios", icon: FileText },
] as const;
const CLASSE_ABA = "flex h-auto min-h-[3.25rem] w-full flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 text-xs font-medium text-muted-foreground";

export function BottomNav() {
  const [moreOpen, setMoreOpen] = useState(false);
  const caminho = useRouterState({ select: (state) => state.location.pathname });
  const comNovo = caminho === "/painel" || caminho === "/historico";
  // The entry form has its own fixed action; the header arrow leads back.
  const noFormulario = caminho === "/novo" || caminho.startsWith("/apontamento/");
  const { data: relatorios = [] } = useQuery({ queryKey: ["relatorios-salvos"], queryFn: fetchRelatoriosSalvos, select: relatoriosConfirmados });
  const { data: ultimoId } = useQuery({ queryKey: ["apontamentos"], queryFn: fetchApontamentos, enabled: comNovo, select: (lista) => lista.reduce<(typeof lista)[number] | undefined>((a, b) => (!a || b.data > a.data ? b : a), undefined)?.id });
  const urgentesCount = urgentes(relatorios).length;

  return (
    <>
      {noFormulario ? null : <nav aria-label="Navegação principal" data-com-novo={comNovo} className="bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-lg px-4 py-1.5">
          {comNovo ? <div className="mb-1 mt-1 flex gap-2"><Button asChild className="h-13 min-w-0 flex-1 text-base"><Link to="/novo" search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined }}><Plus className="size-5!" />Novo apontamento</Link></Button>
            {ultimoId ? <Button asChild variant="outline" className="h-13 px-4 text-base"><Link to="/novo" aria-label="Repetir o último apontamento" search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined, parecido: ultimoId }}><Repeat2 className="size-5!" />Repetir</Link></Button> : null}</div> : null}
          <ul className="grid grid-cols-4 gap-1">
            {items.map(({ to, label, icon: Icon }) => <li key={to}>
              <Link to={to} activeOptions={{ exact: to === "/painel" }} className={`${CLASSE_ABA} data-[status=active]:font-semibold data-[status=active]:text-primary`}>
                <span className="relative grid h-6 w-6 place-items-center">
                  {to === "/relatorios-salvos" && urgentesCount > 0 ? <span aria-label={`${urgentesCount} pagamento(s) urgente(s)`} className="absolute -right-2.5 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.6rem] font-bold leading-none text-destructive-foreground">{urgentesCount}</span> : null}
                  <Icon className="h-6 w-6" strokeWidth={1.8} />
                </span>{label}
              </Link>
            </li>)}
            <li><button type="button" aria-label="Mais opções" aria-expanded={moreOpen} onClick={() => setMoreOpen(true)} className={`${CLASSE_ABA} ${moreOpen ? "font-semibold text-primary" : ""}`}><Ellipsis className="h-6 w-6" strokeWidth={1.8} />Mais</button></li>
          </ul>
        </div>
      </nav>}
      <PagamentosBanner relatorios={relatorios} />
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} />
    </>
  );
}
