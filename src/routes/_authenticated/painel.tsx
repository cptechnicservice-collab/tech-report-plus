import { recebimentosAvulsosQuery } from "@/lib/recebimentos-avulsos";
import { LembretesPainel } from "@/components/LembretesPainel";
import { NovoRecebimentoAvulsoButton } from "@/components/RecebimentosAvulsos";
import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, Users, Package, CircleDollarSign } from "lucide-react";
import { formatDuracao } from "@/lib/duracao-format";
import { formatCurrency } from "@/lib/financeiro";
import { empresaPadrao, fetchEmpresa } from "@/lib/empresa";

import { BrandMark } from "@/components/BrandMark";
import { PageShell } from "@/components/PageShell";
import { PagamentosCard } from "@/components/PagamentosAlertas";
import { Button } from "@/components/ui/button";
import {
  type ApontamentoComCliente,
  fetchApontamentos,
  fetchClientes,
  formatDateBR,
  somarTotais,
  todayISO,
} from "@/lib/apontamentos";
import { relatoriosConfirmados, fetchRelatoriosSalvos } from "@/lib/relatorios";
import { chavePeriodoPainel, registrosDoPeriodo, saldoDoPeriodo, type EscalaPainel } from "@/lib/painel-periodo";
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

const LARGURA_BARRA = 6;
const RAIO_BARRA = 3;

/** Desenha um trecho da barra empilhada com cantos arredondados só onde precisa. */
function caminhoBarra(x: number, y: number, altura: number, raioTopo: number, raioBase: number) {
  const topo = Math.min(raioTopo, altura / 2);
  const base = Math.min(raioBase, altura / 2);
  const direita = x + LARGURA_BARRA;
  return [
    `M ${x} ${y + topo}`,
    `A ${topo} ${topo} 0 0 1 ${x + topo} ${y}`,
    `H ${direita - topo}`,
    `A ${topo} ${topo} 0 0 1 ${direita} ${y + topo}`,
    `V ${y + altura - base}`,
    `A ${base} ${base} 0 0 1 ${direita - base} ${y + altura}`,
    `H ${x + base}`,
    `A ${base} ${base} 0 0 1 ${x} ${y + altura - base}`,
    "Z",
  ].join(" ");
}

/** Selo do card de recente: mostra o que o dia realmente teve (trabalho, viagem ou quilômetros). */
function seloRecente(a: ApontamentoComCliente) {
  const t = somarTotais([a]);
  if (t.trabalho > 0) return formatDuracao(t.trabalho);
  if (t.viagem > 0) return `${formatDuracao(t.viagem)} viagem`;
  if (t.km > 0) return `${t.km.toLocaleString("pt-BR")} km`;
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
  const { data: empresa } = useQuery({ queryKey: ["dados-empresa"], queryFn: fetchEmpresa });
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
  const { data: avulsos = [] } = useQuery(recebimentosAvulsosQuery());
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const caixa = useMemo(() => caixaDoMes(relatorios, mes, hoje, avulsos, clientes), [relatorios, mes, hoje, avulsos, clientes]);

  const doPeriodo = useMemo(
    () => registrosDoPeriodo(apontamentos, chavePeriodo),
    [apontamentos, chavePeriodo],
  );
  const totais = somarTotais(doPeriodo);
  const ultimos = doPeriodo.slice(0, 3);
  const nomeEmpresa = (empresa?.nome_fantasia ?? "").trim() || empresaPadrao.nome_fantasia;
  const horasExibidas = formatDuracao(totais.trabalho);
  const tamanhoHoras = horasExibidas.length > 12 ? "text-[36px]" : horasExibidas.length > 9 ? "text-[46px]" : "text-[60px]";

  const moverMes = (diferenca: number) => {
    const [ano, numeroMes] = mes.split("-").map(Number);
    if (!ano || !numeroMes) return;
    const data = new Date(ano + (escala === "ano" ? diferenca : 0), numeroMes - 1 + (escala === "mes" ? diferenca : 0), 1);
    setMes(`${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`);
  };

  const nomeMes = new Date(`${mes}-01T12:00:00`).toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  const periodo = escala === "ano" ? mes.slice(0, 4) : nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1);

  const dataCurta = (() => {
    const d = new Date(`${hoje}T12:00:00`);
    const semana = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
    const mesCurto = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
    return `${semana.charAt(0).toUpperCase()}${semana.slice(1)}, ${d.getDate()} ${mesCurto}`;
  })();
  const aReceber = saldoDoPeriodo(relatorios, chavePeriodo);
  const ontem = (() => { const d = new Date(`${hoje}T12:00:00`); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })();
  const diaRelativo = (iso: string) => (iso === hoje ? "Hoje" : iso === ontem ? "Ontem" : formatDateBR(iso).slice(0, 5));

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
    { titulo: "Recebido no mês", itens: caixa.recebido.itens, dica: "" },
    { titulo: "Previsto ainda no mês", itens: caixa.previsto.itens, dica: "" },
    { titulo: "Sem data prevista", itens: caixa.semData.itens, dica: "Defina uma data para acompanhar o recebimento." },
  ];

  return (
    <PageShell
      compact
      brand={<BrandMark />}
      title={nomeEmpresa}
      titleTruncate
      subtitle={`CNPJ ${(empresa ?? empresaPadrao).cnpj} · ${dataCurta}`}
      action={
        <Link to="/mais" aria-label="Perfil e mais opções" className="press grid h-11 w-11 place-items-center rounded-full border border-border bg-card font-display text-sm font-bold">
          CP
        </Link>
      }
    >
      <section aria-label={escala === "mes" ? "Resumo do mês" : "Resumo do ano"} className="month-hero p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center rounded-full bg-hero-pill">
            <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" aria-label={escala === "mes" ? "Mês anterior" : "Ano anterior"} onClick={() => moverMes(-1)}><ChevronLeft className="h-4 w-4" /></Button>
            <span className="min-w-0 text-[10px] font-medium" title={periodo}>{periodo}</span>
            <Button type="button" variant="ghost" size="icon" className="h-11 w-11 shrink-0 rounded-full text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" aria-label={escala === "mes" ? "Próximo mês" : "Próximo ano"} onClick={() => moverMes(1)}><ChevronRight className="h-4 w-4" /></Button>
          </div>
          <Button type="button" variant="ghost" aria-label={escala === "mes" ? "Mostrar total do ano" : "Mostrar informações do mês"} onClick={() => setEscala(escala === "mes" ? "ano" : "mes")} className="h-11 shrink-0 rounded-full border border-primary-foreground/15 px-3 text-[10px] font-semibold text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground">{escala === "mes" ? "Ver ano" : "Ver mês"}</Button>
        </div>
        <h2 className="mt-6 font-sans text-xs font-medium uppercase tracking-[0.2em] text-hero-label">Horas trabalhadas</h2>
        <p className={`font-display mt-1 whitespace-nowrap font-bold leading-tight tabular-nums ${tamanhoHoras}`}>{horasExibidas}</p>
        <svg role="img" aria-label={`Horas trabalhadas e de viagem por ${escala === "mes" ? "dia" : "mês"} em ${periodo}`} className="mt-5 mb-3 h-16 w-full" viewBox={`0 0 ${barras.length * 10} 64`} preserveAspectRatio="none">
          {barras.map(({ dia, minutos, viagem }, index) => {
            const total = minutos + viagem;
            const alturaTotal = total > 0 ? Math.max(5, (total / maximoDia) * 60) : 0;
            const alturaViagem = total > 0 && viagem > 0 ? (viagem / total) * alturaTotal : 0;
            const alturaTrabalho = alturaTotal - alturaViagem;
            const x = index * 10 + 1;
            const topo = 64 - alturaTotal;
            const fimDeSemana = escala === "mes" && [0, 6].includes(new Date(`${dia}T12:00:00`).getDay());
            return <g key={dia}><title>{dia}: {formatDuracao(minutos)} de trabalho{viagem > 0 ? ` · ${formatDuracao(viagem)} de viagem` : ""}</title><rect x={x} y={0} width={LARGURA_BARRA} height={64} rx={RAIO_BARRA} className="fill-hero-bar" opacity={fimDeSemana ? 0 : 1} />{fimDeSemana ? <rect x={x} y={0} width={LARGURA_BARRA} height={64} rx={RAIO_BARRA} className="fill-black" opacity={0.5} /> : <rect x={x} y={0} width={LARGURA_BARRA} height={64} rx={RAIO_BARRA} className="fill-primary-foreground" opacity={0.09} />}{alturaTrabalho > 0 ? (viagem > 0 ? <path d={caminhoBarra(x, topo + alturaViagem, alturaTrabalho, 0, RAIO_BARRA)} className="fill-primary" /> : <rect x={x} y={topo} width={LARGURA_BARRA} height={alturaTotal} rx={RAIO_BARRA} className="fill-primary" />) : null}{alturaViagem > 0 ? <path d={caminhoBarra(x, topo, alturaViagem, RAIO_BARRA, alturaTrabalho > 0 ? 0 : RAIO_BARRA)} className="fill-warning" /> : null}{dia === hoje ? <rect x={x} y={0} width={LARGURA_BARRA} height={64} rx={RAIO_BARRA} className="fill-none stroke-primary-foreground/70" strokeWidth={1} /> : null}</g>;
          })}
        </svg>
        <div className="mb-5 flex items-center justify-center gap-4 text-[10px] font-medium text-hero-label">
          <span className="flex items-center gap-1.5"><span className="size-2 shrink-0 rounded-full bg-primary" />Trabalho</span>
          <span className="flex items-center gap-1.5"><span className="size-2 shrink-0 rounded-full bg-warning" />Viagem</span>
        </div>
        <div className="-mx-2 grid grid-cols-[1fr_1fr_1.3fr] divide-x divide-primary-foreground/8 rounded-[24px] bg-hero-strip py-4">
          <div className="min-w-0 px-2 text-center"><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-hero-label">Viagem</p><p className={`font-display mt-2 whitespace-nowrap font-bold tabular-nums ${formatDuracao(totais.viagem).length > 8 ? "text-sm" : "text-base"}`}>{formatDuracao(totais.viagem)}</p></div>
          <div className="min-w-0 px-2 text-center"><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-hero-label">Rodados</p><p className="font-display mt-2 text-base font-bold tabular-nums">{totais.km.toLocaleString("pt-BR")} <span className="text-[10px] font-medium">km</span></p></div>
          <div className="min-w-0 px-1 text-center"><p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-hero-label">A receber</p><p className="font-display mt-2 break-words text-sm font-bold text-money tabular-nums">{formatCurrency(aReceber)}</p></div>
        </div>
      </section>
      <section className="ios-group overflow-hidden" aria-label="Caixa do mês">
        <button type="button" className="w-full p-4 text-left" aria-expanded={caixaAberto} aria-controls="caixa-do-mes-detalhes" onClick={() => setCaixaAberto((aberto) => !aberto)}>
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-icon-bg text-primary"><CircleDollarSign className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="text-sm font-semibold">Caixa de {nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1)}</h2>
                {caixa.previsto.atrasados > 0 ? <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[0.65rem] font-semibold text-destructive">{caixa.previsto.atrasados} atrasado{caixa.previsto.atrasados === 1 ? "" : "s"}</span> : null}
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">Por datas de pagamento e vencimento</p>
            </div>
            <ChevronRight className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${caixaAberto ? "rotate-90" : ""}`} />
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="min-w-0"><span className="block min-h-8 text-[10px] font-medium leading-tight text-muted-foreground">Recebido no mês</span><strong className="mt-1 block text-[13px] text-success tabular-nums sm:text-base">{formatCurrency(caixa.recebido.total)}</strong></div>
            <div className="min-w-0"><span className="block min-h-8 text-[10px] font-medium leading-tight text-muted-foreground">Previsto ainda no mês</span><strong className="mt-1 block text-[13px] text-info tabular-nums sm:text-base">{formatCurrency(caixa.previsto.total)}</strong></div>
            <div className="min-w-0"><span className="block min-h-8 text-[10px] font-medium leading-tight text-muted-foreground">Sem data prevista</span><strong className="mt-1 block text-[13px] text-muted-foreground tabular-nums sm:text-base">{formatCurrency(caixa.semData.total)}</strong></div>
          </div>
        </button>
        {caixaAberto ? <div id="caixa-do-mes-detalhes" className="border-t border-border px-4 pb-3">
          {gruposCaixa.map((grupo) => <div key={grupo.titulo} className="mt-3">
            <p className="text-xs font-semibold uppercase text-muted-foreground">{grupo.titulo} · {grupo.itens.length}</p>
            {grupo.dica ? <p className="mt-1 text-xs text-muted-foreground">{grupo.dica}</p> : null}
            {grupo.itens.length > 0 ? <ul className="divide-y divide-border">{grupo.itens.map((item) => <LinhaCaixa key={`${item.avulso?.id ?? item.relatorio?.id}-${item.parcela?.id ?? item.descricao}`} item={item} />)}</ul> : <p className="py-2 text-xs text-muted-foreground">Nenhum item.</p>}
          </div>)}
        </div> : null}
      </section>
      <Button asChild className="h-[76px] w-full justify-start gap-3 rounded-[24px] px-4 shadow-glow">
        <Link to="/novo" search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined }}><span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-primary-foreground/18"><Plus className="size-6!" /></span><span className="font-display flex-1 text-left text-base font-bold">Novo apontamento</span><ChevronRight className="size-6!" /></Link>
      </Button>
      <div className="grid grid-cols-3 gap-2">
        {[{ to: "/clientes", label: "Clientes", icon: Users }, { to: "/pecas", label: "Peças", icon: Package }, { to: "/valores", label: "Valores", icon: CircleDollarSign }].map(({ to, label, icon: Icon }) => <Button asChild key={to} variant="outline" className="h-14 rounded-[20px] px-2 text-xs"><Link to={to}><Icon className="text-primary" />{label}</Link></Button>)}
      </div>
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Recentes <span className="font-normal">· {doPeriodo.length} no {escala === "mes" ? "mês" : "ano"}</span></h2>
          <Link to="/historico" className="inline-flex min-h-11 items-center text-xs font-semibold text-primary">Ver tudo</Link>
        </div>
        {isLoading ? <p className="ios-group p-4 text-sm text-muted-foreground">Carregando...</p> : ultimos.length === 0 ? (
          <div className="ios-group space-y-3 px-5 py-8 text-center"><p className="font-display font-bold">Nenhum apontamento neste {escala === "mes" ? "mês" : "ano"}</p><p className="text-sm text-muted-foreground">Registre o primeiro atendimento para começar a somar suas horas.</p><Button asChild className="rounded-full"><Link to="/novo" search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined }}><Plus />Novo apontamento</Link></Button></div>
        ) : <ul className="space-y-2.5">{ultimos.map((a) => <li key={a.id}><Link to="/apontamento/$id" params={{ id: a.id }} className="press ios-group flex min-h-20 items-center gap-3 rounded-[22px] px-3 py-3"><span className="grid h-14 w-12 shrink-0 content-center rounded-[14px] bg-icon-bg text-center text-primary"><span className="font-display text-xl font-bold">{Number(a.data.slice(8, 10))}</span><span className="text-[9px] font-semibold uppercase">{new Date(`${a.data}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</span></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{a.clientes?.nome ?? "—"}</span><span className="mt-1 block text-xs text-muted-foreground">{diaRelativo(a.data)}</span></span><span className="font-display shrink-0 rounded-full bg-icon-bg px-3 py-2 text-xs font-bold text-primary tabular-nums">{seloRecente(a)}</span></Link></li>)}</ul>}
      </section>

      <PagamentosCard relatorios={relatorios} />
      <NovoRecebimentoAvulsoButton />
      <LembretesPainel />
      {/* Folga extra: a barra flutuante e seu botão central ficam sobre o fim da página. */}
      <div aria-hidden className="h-4" />
    </PageShell>
  );
}
