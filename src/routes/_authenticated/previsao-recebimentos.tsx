import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LinhaCaixa } from "@/components/LinhaCaixa";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { fetchClientes, todayISO } from "@/lib/apontamentos";
import { caixaDoMes, type CaixaItem } from "@/lib/caixa-do-mes";
import { formatCurrency } from "@/lib/financeiro";
import { recebimentosAvulsosQuery } from "@/lib/recebimentos-avulsos";
import { fetchRelatoriosSalvos, relatoriosConfirmados } from "@/lib/relatorios";

export const Route = createFileRoute("/_authenticated/previsao-recebimentos")({
  head: () => ({ meta: [
    { title: "Controle financeiro — CP TECHNIC Horas" },
    { name: "description", content: "Valores recebidos e previstos em cada mês." },
  ] }),
  component: PrevisaoRecebimentos,
});

function somarMeses(mes: string, diferenca: number) {
  const [ano = 2000, numero = 1] = mes.split("-").map(Number);
  const data = new Date(ano, numero - 1 + diferenca, 1);
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
}

function Lista({ titulo, total, itens, vazio }: { titulo: string; total: number; itens: CaixaItem[]; vazio: string }) {
  return <section className="space-y-2.5">
    <h2 className="flex items-baseline justify-between gap-2 px-1 text-sm font-semibold"><span>{titulo}</span><span className="tabular-nums">{formatCurrency(total)}</span></h2>
    {itens.length === 0 ? <p className="ios-group p-4 text-sm text-muted-foreground">{vazio}</p> : <ul className="ios-group divide-y divide-border px-4">{itens.map((item) => <LinhaCaixa key={`${item.avulso?.id ?? item.relatorio?.id}-${item.parcela?.id ?? item.descricao}`} item={item} />)}</ul>}
  </section>;
}

function PrevisaoRecebimentos() {
  const hoje = todayISO();
  const [mes, setMes] = useState(() => hoje.slice(0, 7));
  const { data: relatorios = [] } = useQuery({ queryKey: ["relatorios-salvos"], queryFn: fetchRelatoriosSalvos, select: relatoriosConfirmados });
  const { data: avulsos = [] } = useQuery(recebimentosAvulsosQuery());
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const caixa = useMemo(() => caixaDoMes(relatorios, mes, hoje, avulsos, clientes), [relatorios, mes, hoje, avulsos, clientes]);
  const barras = useMemo(() => Array.from({ length: 7 }, (_, i) => {
    const chave = somarMeses(mes, i - 3);
    const valores = caixaDoMes(relatorios, chave, hoje, avulsos, clientes);
    return { chave, recebido: valores.recebido.total, previsto: valores.previsto.total };
  }), [relatorios, mes, hoje, avulsos, clientes]);
  const maximo = Math.max(1, ...barras.map((item) => item.recebido + item.previsto));
  const rotulo = new Date(`${mes}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  return (
    <PageShell
      title="Financeiro"
      subtitle={rotulo.charAt(0).toUpperCase() + rotulo.slice(1)}
      backTo="/resumos"
      action={<>
        <Button size="icon" aria-label="Mês anterior" onClick={() => setMes(somarMeses(mes, -1))}><ChevronLeft /></Button>
        <Button size="icon" aria-label="Próximo mês" onClick={() => setMes(somarMeses(mes, 1))}><ChevronRight /></Button>
      </>}
      headerExtra={<div className="mt-4 grid grid-cols-2 gap-3">
        {[["Recebido", caixa.recebido.total], ["Falta receber", caixa.previsto.total]].map(([nome, valor]) => <div key={nome} className="min-w-0"><p className="text-sm text-header-muted">{nome}</p><p className="font-display whitespace-nowrap text-xl font-bold tabular-nums">{formatCurrency(Number(valor))}</p></div>)}
      </div>}
    >
      <section className="ios-group px-3 py-3" aria-label="Recebido e previsto por mês">
        <ul>{barras.map(({ chave, recebido, previsto }) => <li key={chave}>
          <button type="button" aria-current={chave === mes} onClick={() => setMes(chave)} className={`press grid min-h-11 w-full grid-cols-[2.75rem_minmax(0,1fr)_6.5rem] items-center gap-2 rounded-xl px-2 text-left ${chave === mes ? "bg-muted" : ""}`}>
            <span className={`text-sm ${chave === mes ? "font-bold" : "text-muted-foreground"}`}>{new Date(`${chave}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}</span>
            <span aria-hidden className="flex h-4 gap-0.5">{recebido > 0 ? <span className="rounded-[4px] bg-success" style={{ width: `${(recebido / maximo) * 100}%` }} /> : null}{previsto > 0 ? <span className="rounded-[4px] border border-dashed border-primary bg-tint" style={{ width: `${(previsto / maximo) * 100}%` }} /> : null}</span>
            <span className="font-display text-right text-sm font-bold tabular-nums">{formatCurrency(recebido + previsto)}</span>
          </button>
        </li>)}</ul>
        <p className="mt-2 flex gap-4 px-2 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] bg-success" />Recebido</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px] border border-dashed border-primary bg-tint" />Previsto</span></p>
      </section>
      <Lista titulo="Falta receber no mês" total={caixa.previsto.total} itens={caixa.previsto.itens} vazio="Nada previsto para este mês." />
      <Lista titulo="Já recebido no mês" total={caixa.recebido.total} itens={caixa.recebido.itens} vazio="Nada recebido neste mês." />
      {caixa.semData.itens.length > 0 ? <Lista titulo="Sem data, fora dos meses" total={caixa.semData.total} itens={caixa.semData.itens} vazio="" /> : null}
    </PageShell>
  );
}
