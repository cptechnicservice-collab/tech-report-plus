import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { formatDateBR } from "@/lib/apontamentos";
import type { CaixaItem } from "@/lib/caixa-do-mes";
import { formatCurrency } from "@/lib/financeiro";
import { nomeCurto } from "@/lib/pendencias";

const COR: Record<CaixaItem["status"], string> = {
  Recebido: "text-success", Atrasado: "text-destructive", Previsto: "text-muted-foreground", "Sem data": "text-attention",
};

export function LinhaCaixa({ item }: { item: CaixaItem }) {
  return (
    <li>
      <Link to={item.avulso ? "/recebimentos-avulsos" : "/relatorios-salvos"} search={item.relatorio ? { abrir: item.relatorio.id } : {}} className="press flex min-h-14 items-center gap-2 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.95rem] font-semibold">{nomeCurto(item.clienteNome ?? item.relatorio?.cliente_nome ?? "Cliente")}</span>
          <span className="mt-0.5 block text-sm text-muted-foreground">{item.data ? formatDateBR(item.data).slice(0, 5) : "Sem data"} · {item.descricao}</span>
        </span>
        <span className="shrink-0 text-right"><span className="block text-sm font-bold tabular-nums">{formatCurrency(item.valor)}</span><span className={`block text-xs font-semibold ${COR[item.status]}`}>{item.status}</span></span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}
