import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronRight, FileText, HandCoins, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Pendencia } from "@/lib/pendencias";

const VISUAL: Record<Pendencia["tipo"], { Icone: LucideIcon; classe: string }> = {
  atrasado: { Icone: AlertTriangle, classe: "bg-destructive/15 text-destructive" },
  hoje: { Icone: HandCoins, classe: "bg-attention-bg text-attention" },
  sem_relatorio: { Icone: FileText, classe: "bg-attention-bg text-attention" },
  sem_data: { Icone: CalendarDays, classe: "bg-attention-bg text-attention" },
  a_vencer: { Icone: HandCoins, classe: "bg-icon-bg text-primary" },
};
const VISIVEIS = 4;

export function PrecisaDeVoce({ itens }: { itens: Pendencia[] }) {
  const [todos, setTodos] = useState(false);
  const classe = "press flex min-h-16 items-center gap-3 px-4 py-3";
  return (
    <section aria-label="Precisa de você" className="space-y-2.5">
      <h2 className="px-1 text-sm font-semibold">Precisa de você</h2>
      {itens.length === 0 ? <p className="ios-group flex items-center gap-3 p-4 text-sm text-muted-foreground"><CheckCircle2 className="h-5 w-5 shrink-0 text-success" />Tudo em dia.</p> : <ul className="ios-group divide-y divide-border">
        {itens.slice(0, todos ? undefined : VISIVEIS).map((item) => {
          const { Icone, classe: cor } = VISUAL[item.tipo];
          const conteudo = <>
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[12px] ${cor}`}><Icone className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="line-clamp-2 text-[0.95rem] font-semibold leading-snug">{item.titulo}</span><span className="mt-0.5 block truncate text-sm text-muted-foreground">{item.detalhe}</span></span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </>;
          return <li key={item.id}>{item.relatorioId ? <Link to="/relatorios-salvos" search={{ abrir: item.relatorioId }} className={classe}>{conteudo}</Link> : <Link to="/historico" search={{ sem: true }} className={classe}>{conteudo}</Link>}</li>;
        })}
      </ul>}
      {itens.length > VISIVEIS ? <Button type="button" variant="ghost" className="w-full text-primary" onClick={() => setTodos((valor) => !valor)}>{todos ? "Mostrar menos" : `Mostrar mais ${itens.length - VISIVEIS}`}</Button> : null}
    </section>
  );
}
