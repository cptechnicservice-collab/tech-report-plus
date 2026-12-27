import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChartNoAxesCombined, ChevronLeft, ChevronRight, Clock3, CircleDollarSign, HandCoins, ReceiptText, Route as RouteIcon, TriangleAlert, Users } from "lucide-react";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { formatDuracao } from "@/lib/duracao-format";
import { formatCurrency } from "@/lib/financeiro";
import { fetchClientes, todayISO } from "@/lib/apontamentos";
import { comporFonteDesempenho, evolucaoMensal, rankingClientes, resumoDesempenho, type PeriodoDesempenho, type RelatorioDesempenho } from "@/lib/desempenho";
import { recebimentosAvulsosQuery } from "@/lib/recebimentos-avulsos";
import { fetchRelatorioSalvo, fetchRelatoriosSalvos, relatoriosConfirmados, type RelatorioSalvo } from "@/lib/relatorios";

export const Route = createFileRoute("/_authenticated/desempenho")({
  validateSearch: (search: Record<string, unknown>): { periodo?: string; tipo?: string; meses?: string; ranking?: string } => ({
    ...(typeof search["periodo"] === "string" && /^\d{4}(?:-\d{2})?$/.test(search["periodo"]) ? { periodo: search["periodo"] } : {}),
    ...(typeof search["tipo"] === "string" ? { tipo: search["tipo"] } : {}),
    ...(search["meses"] === "6" || search["meses"] === "12" ? { meses: search["meses"] } : {}),
    ...(search["ranking"] === "pendencia" ? { ranking: search["ranking"] } : {}),
  }),
  head: () => ({ meta: [
    { title: "Desempenho — CP TECHNIC Horas" },
    { name: "description", content: "Consulta empresarial de faturamento, caixa, horas e clientes da assistência técnica." },
    { property: "og:title", content: "Desempenho — CP TECHNIC Horas" },
    { property: "og:description", content: "Indicadores privados derivados dos relatórios e recebimentos já salvos." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Desempenho,
});

function somarMeses(mes: string, diferenca: number) {
  const [ano = 2000, numero = 1] = mes.split("-").map(Number);
  const data = new Date(Date.UTC(ano, numero - 1 + diferenca, 1));
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, "0")}`;
}

function nomeMes(mes: string) {
  return new Date(`${mes}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
}

function valorOuIndisponivel(valor: number | null, formato: (valor: number) => string) {
  return valor === null ? "Indisponível" : formato(valor);
}

function Desempenho() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const hoje = todayISO();
  const tipo: PeriodoDesempenho["tipo"] = search.tipo === "anual" ? "anual" : "mensal";
  const periodo = tipo === "anual"
    ? (search.periodo?.slice(0, 4) ?? hoje.slice(0, 4))
    : (search.periodo && /^\d{4}-\d{2}$/.test(search.periodo) ? search.periodo : hoje.slice(0, 7));
  const periodoAtual: PeriodoDesempenho = { tipo, valor: periodo };
  const quantidadeMeses = search.meses === "12" ? 12 : 6;
  const ordenacao = search.ranking === "pendencia" ? "pendencia" : "faturamento";
  const atualizar = (patch: Partial<{ periodo: string; tipo: string; meses: string; ranking: string }>) => {
    void navigate({ to: "/desempenho", search: { ...search, ...patch }, replace: true });
  };

  const relatoriosQuery = useQuery({ queryKey: ["relatorios-salvos"], queryFn: fetchRelatoriosSalvos, networkMode: "always" });
  const avulsosQuery = useQuery(recebimentosAvulsosQuery());
  const clientesQuery = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes, networkMode: "always" });
  const relatorios = useMemo(() => relatoriosConfirmados(relatoriosQuery.data ?? []), [relatoriosQuery.data]);
  const avulsos = avulsosQuery.data ?? [];
  const clientes = clientesQuery.data ?? [];
  const relatoriosPeriodo = relatorios.filter((item) => tipo === "mensal" ? item.fim.startsWith(periodo) : item.fim.startsWith(`${periodo}-`));
  const relatoriosDisponiveis = relatoriosQuery.data !== undefined;
  const avulsosDisponiveis = avulsosQuery.data !== undefined;
  const snapshotsQuery = useQuery({
    queryKey: ["desempenho-snapshots", tipo, periodo, relatoriosPeriodo.map((item) => [item.id, item.updated_at])],
    enabled: relatoriosPeriodo.length > 0,
    networkMode: "always",
    queryFn: async () => Promise.all(relatoriosPeriodo.map(async (item) => {
      try { return await fetchRelatorioSalvo(item.id); } catch { return null; }
    })),
  });
  const completos = useMemo(() => new Map((snapshotsQuery.data ?? []).filter((item): item is RelatorioSalvo => Boolean(item)).map((item) => [item.id, item])), [snapshotsQuery.data]);
  const fontes = useMemo<RelatorioDesempenho[]>(() => relatorios.map((item) => comporFonteDesempenho(item, completos.get(item.id))), [relatorios, completos]);
  const resumo = useMemo(() => resumoDesempenho(fontes, avulsos, clientes, periodoAtual, hoje, { relatorios: relatoriosDisponiveis, avulsos: avulsosDisponiveis }), [fontes, avulsos, clientes, periodo, tipo, hoje, relatoriosDisponiveis, avulsosDisponiveis]);
  const evolucao = useMemo(() => evolucaoMensal(relatorios, avulsos, clientes, periodoAtual, quantidadeMeses, hoje), [relatorios, avulsos, clientes, periodo, tipo, quantidadeMeses, hoje]);
  const ranking = useMemo(() => rankingClientes(relatorios, periodoAtual).sort((a, b) => ordenacao === "pendencia" ? b.pendencia - a.pendencia || a.nome.localeCompare(b.nome) : b.faturamento - a.faturamento || a.nome.localeCompare(b.nome)).slice(0, 8), [relatorios, periodo, tipo, ordenacao]);
  const maximo = Math.max(1, ...evolucao.flatMap((item) => [item.faturamento, item.recebido]));
  const periodoLabel = tipo === "anual" ? periodo : new Date(`${periodo}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const mover = (diferenca: number) => atualizar({ periodo: tipo === "anual" ? String(Number(periodo) + diferenca) : somarMeses(periodo, diferenca) });

  return <PageShell title="Desempenho" subtitle="Gestão da assistência técnica" backTo="/resumos">
    <section className="rounded-2xl bg-brand-header p-5 text-brand-header-foreground shadow-nav" aria-label="Faturamento por competência">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><p className="flex items-center gap-2 text-xs text-brand-header-foreground/65"><ChartNoAxesCombined className="h-4 w-4" />Faturamento por competência</p>
          <p className="mt-2 break-words text-[2rem] font-bold leading-none tabular-nums">{valorOuIndisponivel(resumo.faturamento, formatCurrency)}</p></div>
        <CircleDollarSign className="h-7 w-7 shrink-0 text-brand-header-foreground/60" />
      </div>
      <p className="mt-4 text-sm font-semibold first-letter:uppercase">{periodoLabel}</p>
      <p className="mt-2 text-xs leading-snug text-brand-header-foreground/65">Competência = mês da data final do relatório. Somente relatórios confirmados, com os totais salvos e congelados.</p>
    </section>

    <section className="ios-group space-y-3 p-3" aria-label="Filtros de desempenho">
      <div className="flex items-center justify-between gap-2">
        <div className="flex rounded-lg bg-secondary p-1" aria-label="Tipo de período">
          {(["mensal", "anual"] as const).map((opcao) => <Button key={opcao} type="button" size="sm" variant={tipo === opcao ? "default" : "ghost"} className="h-9 rounded-md px-3 text-xs capitalize" onClick={() => atualizar({ tipo: opcao, periodo: opcao === "anual" ? periodo.slice(0, 4) : `${periodo.slice(0, 4)}-${hoje.slice(5, 7)}` })}>{opcao}</Button>)}
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Período anterior" onClick={() => mover(-1)}><ChevronLeft className="h-5 w-5" /></Button>
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10" aria-label="Próximo período" onClick={() => mover(1)}><ChevronRight className="h-5 w-5" /></Button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-xs text-muted-foreground">Evolução mensal</span>
        <div className="flex rounded-lg bg-secondary p-1" aria-label="Quantidade de meses">
          {([6, 12] as const).map((quantidade) => <Button key={quantidade} type="button" size="sm" variant={quantidadeMeses === quantidade ? "default" : "ghost"} className="h-8 rounded-md px-3 text-xs" onClick={() => atualizar({ meses: String(quantidade) })}>{quantidade} meses</Button>)}
        </div>
      </div>
    </section>

    {relatoriosQuery.isLoading ? <p className="ios-group p-4 text-sm text-muted-foreground">Carregando dados já salvos…</p> : relatoriosQuery.isError && !relatoriosDisponiveis ? <p className="ios-group p-4 text-sm text-muted-foreground">Não foi possível consultar os relatórios nem encontrar uma cópia local. Abra o app com conexão para atualizar os dados.</p> : null}

    {avulsosQuery.isError && !avulsosDisponiveis ? <p className="ios-group p-4 text-sm text-attention">Recebido indisponível: não foi possível consultar os recebimentos avulsos nem encontrar uma cópia local.</p> : null}

    <section className="grid grid-cols-2 gap-2">
      <div className="ios-group min-w-0 p-4"><HandCoins className="h-5 w-5 text-success" /><p className="mt-3 text-sm text-muted-foreground">Recebido</p><p className="mt-1 break-words text-lg font-bold tabular-nums">{valorOuIndisponivel(resumo.recebido, formatCurrency)}</p><p className="mt-1 text-xs text-muted-foreground">Por data de pagamento, com avulsos</p></div>
      <div className="ios-group min-w-0 p-4"><ReceiptText className="h-5 w-5 text-primary" /><p className="mt-3 text-sm text-muted-foreground">A receber</p><p className="mt-1 break-words text-lg font-bold tabular-nums">{valorOuIndisponivel(resumo.aReceber, formatCurrency)}</p><p className="mt-1 text-xs text-muted-foreground">Saldo aberto, sem somar parcelas de novo</p></div>
    </section>

    <section className="grid grid-cols-2 gap-2">
      <div className="ios-group min-w-0 p-4"><Clock3 className="h-5 w-5 text-primary" /><p className="mt-3 text-sm text-muted-foreground">Horas trabalhadas</p><p className="mt-1 break-words text-lg font-bold tabular-nums">{valorOuIndisponivel(resumo.horasTrabalhadas, formatDuracao)}</p></div>
      <div className="ios-group min-w-0 p-4"><RouteIcon className="h-5 w-5 text-primary" /><p className="mt-3 text-sm text-muted-foreground">Horas de viagem</p><p className="mt-1 break-words text-lg font-bold tabular-nums">{valorOuIndisponivel(resumo.horasViagem, formatDuracao)}</p></div>
    </section>

    <Section title="Receita de mão de obra por hora" hint="sem peças ou reembolsos">
      <p className="break-words text-2xl font-bold tabular-nums">{valorOuIndisponivel(resumo.receitaHora, formatCurrency)}</p>
      <p className="text-xs leading-snug text-muted-foreground">Valor do trabalho dos snapshots ÷ horas trabalhadas. Não inclui peças, despesas ou reembolsos.</p>
      {resumo.snapshotsIncompletos > 0 ? <p className="flex gap-2 text-xs leading-snug text-attention"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{resumo.snapshotsIncompletos} relatório(s) sem snapshot completo da mesma revisão; os indicadores técnicos não foram estimados.</p> : null}
      {snapshotsQuery.isLoading ? <p className="text-xs text-muted-foreground">Lendo snapshots do período…</p> : null}
    </Section>

    <Section title="Despesas registradas" hint="valores já lançados">
      <p className="text-2xl font-bold tabular-nums">{valorOuIndisponivel(resumo.despesas, formatCurrency)}</p>
      <p className="text-xs leading-snug text-muted-foreground">Soma despesas extras dos relatórios e pedágios/outras despesas dos snapshots. Os dados atuais não separam reembolsos, portanto nenhum reembolso foi estimado.</p>
      {resumo.despesasIncompletas > 0 ? <p className="text-xs text-attention">Despesas dos apontamentos indisponíveis em {resumo.despesasIncompletas} relatório(s); o valor pode estar incompleto.</p> : null}
    </Section>

    <Section title="Evolução mensal" hint={`${quantidadeMeses} meses · competência x caixa`}>
      {!relatoriosDisponiveis || !avulsosDisponiveis ? <p className="text-sm text-muted-foreground">Evolução indisponível enquanto faltar uma fonte de relatórios ou recebimentos.</p> : evolucao.every((item) => item.faturamento === 0 && item.recebido === 0) ? <p className="text-sm text-muted-foreground">Nenhum faturamento ou recebimento nos meses exibidos.</p> : <div className="space-y-3">{evolucao.map((item) => <div key={item.mes} className="grid grid-cols-[3rem_minmax(0,1fr)] gap-2 text-xs">
        <span className="capitalize text-muted-foreground">{nomeMes(item.mes)}</span>
        <div className="min-w-0 space-y-1"><div className="flex items-center gap-2"><span className="h-2.5 shrink-0 rounded-sm bg-primary" style={{ width: `${item.faturamento ? Math.max(2, item.faturamento / maximo * 100) : 0}%` }} /><span className="tabular-nums">{formatCurrency(item.faturamento)}</span></div><div className="flex items-center gap-2"><span className="h-2.5 shrink-0 rounded-sm bg-success" style={{ width: `${item.recebido ? Math.max(2, item.recebido / maximo * 100) : 0}%` }} /><span className="tabular-nums">{formatCurrency(item.recebido)}</span></div></div>
      </div>)}</div>}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary" />Faturado</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-success" />Recebido</span></p>
    </Section>

    <Section title="Ranking de clientes" hint="mesmo período">
      <div className="flex rounded-lg bg-secondary p-1" aria-label="Ordenar ranking">
        <Button type="button" size="sm" variant={ordenacao === "faturamento" ? "default" : "ghost"} className="h-9 flex-1 rounded-md text-xs" onClick={() => atualizar({ ranking: "faturamento" })}>Faturamento</Button>
        <Button type="button" size="sm" variant={ordenacao === "pendencia" ? "default" : "ghost"} className="h-9 flex-1 rounded-md text-xs" onClick={() => atualizar({ ranking: "pendencia" })}>Pendência</Button>
      </div>
      {!relatoriosDisponiveis ? <p className="text-sm text-muted-foreground">Ranking indisponível: faltam relatórios ou uma cópia local.</p> : ranking.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum relatório confirmado neste período.</p> : <ol className="divide-y divide-border">{ranking.map((item, index) => <li key={item.clienteId ?? item.nome} className="flex min-h-12 items-center gap-3 py-2"><span className="w-5 shrink-0 text-center text-xs text-muted-foreground">{index + 1}</span><Users className="h-4 w-4 shrink-0 text-primary" /><span className="min-w-0 flex-1 truncate text-sm font-medium">{item.nome}</span><span className="shrink-0 text-right text-xs tabular-nums"><span className="block font-semibold">{formatCurrency(ordenacao === "pendencia" ? item.pendencia : item.faturamento)}</span><span className="text-muted-foreground">{ordenacao === "pendencia" ? "pendente" : "faturado"}</span></span></li>)}</ol>}
    </Section>

    <p className="px-1 text-xs leading-snug text-muted-foreground">Faturamento não é lucro: a rentabilidade líquida depende de custos internos que ainda não são cadastrados. Esta tela só consulta dados existentes; não grava nem altera relatórios.</p>
    <p className="px-1 text-xs leading-snug text-muted-foreground">Sem conexão, os valores podem vir das cópias guardadas no aparelho e estar desatualizados.</p>
    <Link to="/resumos" className="press flex min-h-11 items-center justify-center rounded-xl border border-border text-sm font-medium text-primary">Voltar aos Resumos</Link>
  </PageShell>;
}
