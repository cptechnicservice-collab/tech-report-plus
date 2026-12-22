import { recebimentosAvulsosQuery } from "@/lib/recebimentos-avulsos";
import { LembretesPainel } from "@/components/LembretesPainel";
import { NovoRecebimentoAvulsoButton } from "@/components/RecebimentosAvulsos";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { formatDuracao } from "@/lib/duracao-format";
import { formatCurrency } from "@/lib/financeiro";

import { PageShell } from "@/components/PageShell";
import { PrecisaDeVoce } from "@/components/PrecisaDeVoce";
import { Button } from "@/components/ui/button";
import {
  type ApontamentoComCliente,
  fetchApontamentos,
  fetchClientes,
  formatDateBR,
  somarTotais,
  todayISO,
} from "@/lib/apontamentos";
import { apontamentosEmRelatorios, fetchRelatoriosComApontamentos, fetchRelatoriosSalvos, relatoriosConfirmados, saldoRelatorio } from "@/lib/relatorios";
import { listarPendencias } from "@/lib/pendencias";
import { chavePeriodoPainel, registrosDoPeriodo, type EscalaPainel } from "@/lib/painel-periodo";
import { caixaDoMes, type CaixaItem } from "@/lib/caixa-do-mes";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title: "Painel e lembretes — CP TECHNIC Horas" },
      {
        name: "description",
        content:
          "Lembretes de notas fiscais e revisões, pagamentos previstos e resumo de horas e quilometragem.",
      },
      { property: "og:title", content: "Painel e lembretes — CP TECHNIC Horas" },
      {
        property: "og:description",
        content: "Lembretes, pagamentos previstos, horas e quilometragem do técnico de campo.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Resumo,
});

/** "43h 30min" fits the card as "43h30". */
const duracaoCurta = (minutos: number) => formatDuracao(minutos).replace(/ (\d+)min$/, "$1");

/** Selo do card de recente: mostra o que o dia realmente teve (trabalho, viagem ou quilômetros). */
function seloRecente(a: ApontamentoComCliente) {
  const t = somarTotais([a]);
  if (t.trabalho > 0) return formatDuracao(t.trabalho);
  if (t.viagem > 0) return `${formatDuracao(t.viagem)} viagem`;
  if (t.km > 0) return `${t.km.toLocaleString("pt-BR")} km`;
  if (a.diaria_tipo !== "nenhuma") return a.diaria_tipo === "diaria" ? "Diária" : "Refeição";
  return formatDuracao(0);
}

function LinhaCaixa({ item }: { item: CaixaItem }) {
  const classeStatus = item.status === "Recebido"
    ? "bg-success/15 text-success"
    : item.status === "Atrasado"
      ? "bg-destructive/15 text-destructive"
      : item.status === "Previsto" ? "bg-info/15 text-info" : "bg-muted text-muted-foreground";
  return (
    <li>
      <Link to={item.avulso ? "/recebimentos-avulsos" : "/relatorios-salvos"} search={item.relatorio ? { abrir: item.relatorio.id } : {}} className="press flex min-h-14 items-center gap-2 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{item.clienteNome ?? item.relatorio?.cliente_nome}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{item.data ? formatDateBR(item.data) : "Sem data prevista"} · {item.descricao}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-bold tabular-nums">{formatCurrency(item.valor)}</span>
          <span className={`mt-0.5 inline-flex rounded-full px-2 py-0.5 text-[0.65rem] font-semibold ${classeStatus}`}>{item.status}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
      </Link>
    </li>
  );
}

function Resumo() {
  const hoje = todayISO();
  const [mes, setMes] = useState(() => todayISO().slice(0, 7));
  const [escala, setEscala] = useState<EscalaPainel>("mes");
  const [caixaAberto, setCaixaAberto] = useState(false);
  const chavePeriodo = chavePeriodoPainel(mes, escala);
  const { data: apontamentos = [], isLoading } = useQuery({
    queryKey: ["apontamentos"],
    queryFn: fetchApontamentos,
  });
  const { data: relatorios = [] } = useQuery({ queryKey: ["relatorios-salvos"], queryFn: fetchRelatoriosSalvos, select: relatoriosConfirmados });
  const { data: vinculos } = useQuery({ queryKey: ["relatorios-apontamentos"], queryFn: fetchRelatoriosComApontamentos, networkMode: "always" });
  const { data: avulsos = [] } = useQuery(recebimentosAvulsosQuery());
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const caixa = useMemo(() => caixaDoMes(relatorios, chavePeriodo, hoje, avulsos, clientes), [relatorios, chavePeriodo, hoje, avulsos, clientes]);

  const doPeriodo = useMemo(
    () => registrosDoPeriodo(apontamentos, chavePeriodo),
    [apontamentos, chavePeriodo],
  );
  const totais = somarTotais(doPeriodo);
  const ultimos = doPeriodo.slice(0, 3);

  const moverMes = (diferenca: number) => {
    const [ano, numeroMes] = mes.split("-").map(Number);
    if (!ano || !numeroMes) return;
    const data = new Date(ano + (escala === "ano" ? diferenca : 0), numeroMes - 1 + (escala === "mes" ? diferenca : 0), 1);
    setMes(`${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`);
  };

  const nomeMes = new Date(`${mes}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", ...(mes.slice(0, 4) === hoje.slice(0, 4) ? {} : { year: "numeric" }) });
  const periodo = escala === "ano" ? mes.slice(0, 4) : nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1);

  const longa = new Date(`${hoje}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const dataLonga = longa.charAt(0).toUpperCase() + longa.slice(1);
  const totalAberto = useMemo(() => relatorios.reduce((total, item) => total + Math.round(saldoRelatorio(item) * 100), 0) / 100, [relatorios]);
  const pendencias = useMemo(() => listarPendencias({ apontamentos, emRelatorio: vinculos ? apontamentosEmRelatorios(vinculos) : undefined, relatorios, hoje }), [apontamentos, vinculos, relatorios, hoje]);

  const barras = useMemo(() => {
    if (escala === "ano") {
      return Array.from({ length: 12 }, (_, index) => {
        const dia = `${mes.slice(0, 4)}-${String(index + 1).padStart(2, "0")}`;
        const totaisDia = somarTotais(registrosDoPeriodo(doPeriodo, dia));
        return { dia, minutos: totaisDia.trabalho, viagem: totaisDia.viagem };
      });
    }
    const inicio = new Date(`${mes}-01T12:00:00`);
    const dias = new Date(inicio.getFullYear(), inicio.getMonth() + 1, 0).getDate();
    return Array.from({ length: dias }, (_, index) => {
      const dia = `${mes}-${String(index + 1).padStart(2, "0")}`;
      const totaisDia = somarTotais(doPeriodo.filter((item) => item.data === dia));
      return { dia, minutos: totaisDia.trabalho, viagem: totaisDia.viagem };
    });
  }, [mes, doPeriodo, escala]);
  const maximoDia = Math.max(1, ...barras.map((item) => item.minutos + item.viagem));
  const gruposCaixa = [
    { titulo: "Recebido", ...caixa.recebido, dica: "" },
    { titulo: "Previsto", ...caixa.previsto, dica: caixa.previsto.atrasados > 0 ? `Inclui ${caixa.previsto.atrasados} atrasado(s).` : "" },
    { titulo: "Sem data", ...caixa.semData, dica: "Defina uma data para acompanhar o recebimento." },
  ];
  const partes = [
    { rotulo: "Recebido", total: caixa.recebido.total, cor: "bg-header-ok" },
    { rotulo: "Previsto", total: caixa.previsto.total, cor: "bg-header-foreground" },
    { rotulo: "Sem data", total: caixa.semData.total, cor: "bg-header-warn" },
  ];
  const cabecalho = <button type="button" className="press mt-4 block w-full text-left" aria-expanded={caixaAberto} aria-controls="caixa-detalhes" onClick={() => setCaixaAberto((aberto) => !aberto)}>
    <span className="block text-sm text-header-muted">Total a receber em aberto</span>
    <span className="mt-0.5 flex items-center justify-between gap-2"><span className={`font-display font-bold tabular-nums ${totalAberto >= 1_000_000 ? "text-3xl" : "text-[2.35rem]"} leading-tight`}>{formatCurrency(totalAberto)}</span><ChevronDown aria-hidden className={`h-5 w-5 shrink-0 text-header-muted transition-transform ${caixaAberto ? "rotate-180" : ""}`} /></span>
    <span aria-hidden className="mt-3 flex h-2.5 gap-[3px] overflow-hidden rounded-full bg-header-foreground/15">{partes.map(({ rotulo, total, cor }) => total > 0 ? <span key={rotulo} className={`min-w-1.5 ${cor}`} style={{ flexGrow: total, flexBasis: 0 }} /> : null)}</span>
    <span className="mt-3 flex justify-between gap-2">{partes.map(({ rotulo, total, cor }) => <span key={rotulo} className="min-w-0"><span className="flex items-center gap-1.5 text-[0.8rem] text-header-muted"><span aria-hidden className={`size-2 shrink-0 rounded-[2px] ${cor}`} />{rotulo}</span><span className="font-display mt-0.5 block whitespace-nowrap text-sm font-bold tabular-nums">{formatCurrency(total)}</span></span>)}</span>
  </button>;

  return (
    <PageShell
      title={periodo}
      subtitle={dataLonga}
      headerExtra={cabecalho}
      action={<>
        <Button type="button" size="icon" aria-label={escala === "mes" ? "Mês anterior" : "Ano anterior"} onClick={() => moverMes(-1)}><ChevronLeft /></Button>
        <Button type="button" size="icon" aria-label={escala === "mes" ? "Próximo mês" : "Próximo ano"} onClick={() => moverMes(1)}><ChevronRight /></Button>
      </>}
    >
      {caixaAberto ? <section id="caixa-detalhes" className="ios-group px-4 pb-3 pt-1" aria-label={`Caixa de ${periodo}`}>
        {gruposCaixa.map((grupo) => <div key={grupo.titulo} className="mt-3">
          <p className="flex justify-between gap-2 text-sm font-semibold"><span>{grupo.titulo} · {grupo.itens.length}</span><span className="tabular-nums">{formatCurrency(grupo.total)}</span></p>
          {grupo.dica && grupo.itens.length > 0 ? <p className="mt-1 text-xs text-muted-foreground">{grupo.dica}</p> : null}
          {grupo.itens.length > 0 ? <ul className="divide-y divide-border">{grupo.itens.map((item) => <LinhaCaixa key={`${item.avulso?.id ?? item.relatorio?.id}-${item.parcela?.id ?? item.descricao}`} item={item} />)}</ul> : <p className="py-2 text-xs text-muted-foreground">Nenhum item.</p>}
        </div>)}
      </section> : null}

      <section aria-label={`Horas de ${periodo}`} className="ios-group p-4">
        <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-2">
          {[["Trabalho", duracaoCurta(totais.trabalho)], ["Viagem", duracaoCurta(totais.viagem)], ["Rodados", `${totais.km.toLocaleString("pt-BR")} km`]].map(([rotulo, valor]) => <div key={rotulo} className="min-w-0"><p className="text-[0.8rem] text-muted-foreground">{rotulo}</p><p className="font-display mt-0.5 whitespace-nowrap text-lg font-bold tabular-nums">{valor}</p></div>)}
          <Button type="button" variant="ghost" className="-mr-2 -mt-1 px-2 text-xs text-primary" aria-label={escala === "mes" ? "Mostrar total do ano" : "Mostrar informações do mês"} onClick={() => setEscala(escala === "mes" ? "ano" : "mes")}>{escala === "mes" ? "Ver ano" : "Ver mês"}</Button>
        </div>
        <svg role="img" aria-label={`Horas trabalhadas e de viagem por ${escala === "mes" ? "dia" : "mês"} em ${periodo}`} className="mt-3 h-16 w-full" viewBox={`0 0 ${barras.length * 10} 64`} preserveAspectRatio="none">
          {barras.map(({ dia, minutos, viagem }, index) => {
            const total = minutos + viagem;
            const alturaTotal = total > 0 ? Math.max(6, (total / maximoDia) * 62) : 3;
            const alturaViagem = total > 0 ? (viagem / total) * alturaTotal : 0;
            const x = index * 10 + 1.5;
            const topo = 64 - alturaTotal;
            return <g key={dia}><title>{dia}: {formatDuracao(minutos)} de trabalho{viagem > 0 ? ` · ${formatDuracao(viagem)} de viagem` : ""}</title>
              {total === 0 ? <rect x={x} y={61} width={7} height={3} rx={1} className={dia === hoje ? "fill-primary" : "fill-border"} /> : null}
              {minutos > 0 ? <rect x={x} y={topo + alturaViagem} width={7} height={alturaTotal - alturaViagem} rx={1.5} className="fill-primary" /> : null}
              {viagem > 0 ? <rect x={x} y={topo} width={7} height={Math.max(2, alturaViagem - (minutos > 0 ? 2 : 0))} rx={1.5} className="fill-warning" /> : null}
            </g>;
          })}
        </svg>
        <div aria-hidden className="mt-1.5 flex justify-between text-xs text-muted-foreground">{(escala === "ano" ? ["jan", "abr", "jul", "out", "dez"] : ["1", "8", "15", "22", String(barras.length)]).map((rotulo) => <span key={rotulo}>{rotulo}</span>)}</div>
        <div className="mt-2 flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-primary" />Trabalho</span><span className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-warning" />Viagem</span></div>
      </section>

      <PrecisaDeVoce itens={pendencias} />

      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold">Recentes <span className="font-sans font-normal text-muted-foreground">· {doPeriodo.length} no {escala === "mes" ? "mês" : "ano"}</span></h2>
          <Link to="/historico" className="-my-2 inline-flex min-h-11 items-center text-sm font-semibold text-primary">Ver tudo</Link>
        </div>
        {isLoading ? <p className="ios-group p-4 text-sm text-muted-foreground">Carregando...</p> : ultimos.length === 0 ? <p className="ios-group p-4 text-sm text-muted-foreground">Nenhum apontamento neste {escala === "mes" ? "mês" : "ano"}.</p>
          : <ul className="ios-group divide-y divide-border">{ultimos.map((a) => <li key={a.id}><Link to="/apontamento/$id" params={{ id: a.id }} className="press flex min-h-16 items-center gap-3 px-4 py-2.5"><span className="w-9 shrink-0 text-center"><span className="font-display block text-lg font-bold leading-tight">{Number(a.data.slice(8, 10))}</span><span className="block text-xs text-muted-foreground">{new Date(`${a.data}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</span></span><span className="min-w-0 flex-1"><span className="block truncate text-[0.95rem] font-semibold">{a.clientes?.nome ?? "—"}</span>{a.cliente_final || a.maquina_servico ? <span className="block truncate text-sm text-muted-foreground">{a.cliente_final || a.maquina_servico}</span> : null}</span><span className="font-display shrink-0 text-sm font-bold tabular-nums">{seloRecente(a)}</span></Link></li>)}</ul>}
      </section>

      <NovoRecebimentoAvulsoButton />
      <LembretesPainel />
    </PageShell>
  );
}
