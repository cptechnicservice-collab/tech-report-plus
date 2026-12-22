import { detectarSobreposicoes, conflitosNaoConfirmados } from "@/lib/sobreposicao";
import { RecebimentosAvulsosSection } from "@/components/RecebimentosAvulsos";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check, ChevronDown, ChevronRight, Copy, FileText, Search, UserRound, X } from "lucide-react";
import { formatDuracao } from "@/lib/duracao-format";
import { calcularValorApontamento, formatCurrency, formatUsd, textoDiariaComValor } from "@/lib/financeiro";
import { fetchApontamentoPecas } from "@/lib/apontamento-pecas";
import { usdDoApontamento } from "@/lib/apontamento-resumo";
import { nomeCurto } from "@/lib/pendencias";

import { PageShell } from "@/components/PageShell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { apontamentosEmRelatorios, apontamentosSelecionados, fetchRelatoriosComApontamentos, podeSelecionarApontamento } from "@/lib/relatorios";
import { getPendingApontamentoIds, subscribeOfflineStatus } from "@/lib/offline";
import {
  calcularTotais,
  fetchApontamentos,
  fetchClientes,
  fetchValores,
  formatDateBR,
  formatMinutes,
  normalizeSearchText,
  normalizeTime,
  somarTotais,
  todayISO,
} from "@/lib/apontamentos";

export const Route = createFileRoute("/_authenticated/historico")({
  validateSearch: (search: Record<string, unknown>): { sem?: boolean } => (search["sem"] === true || search["sem"] === "true" ? { sem: true } : {}),
  head: () => ({
    meta: [
      { title: "Histórico de apontamentos — CP TECHNIC Horas" },
      {
        name: "description",
        content: "Consulte apontamentos por data e cliente, filtre por período e edite registros.",
      },
      { property: "og:title", content: "Histórico de apontamentos — CP TECHNIC Horas" },
      {
        property: "og:description",
        content: "Busca por cliente e período com totais de horas e quilometragem.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Historico,
});

function Historico() {
  // Opened from the home screen: every entry without a report, in any month.
  const { sem = false } = Route.useSearch();
  const navigate = useNavigate();
  const [modoSelecao, setModoSelecao] = useState(false);
  const [idsSelecionados, setIdsSelecionados] = useState<Set<string>>(new Set());
  const [confirmarInclusao, setConfirmarInclusao] = useState<Apt | null>(null);
  const [visibleCount, setVisibleCount] = useState(40);
  const [busca, setBusca] = useState("");
  const [de, setDe] = useState(() => (sem ? "" : inicioDoMes()));
  const [ate, setAte] = useState(() => (sem ? "" : fimDoMes()));
  const [clienteId, setClienteId] = useState("");
  const [clienteBusca, setClienteBusca] = useState("");
  const [clienteFiltroAberto, setClienteFiltroAberto] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [detalheId, setDetalheId] = useState<string | null>(null);
  const [somenteSemRelatorio, setSomenteSemRelatorio] = useState(sem);

  useEffect(() => {
    const refresh = () => void getPendingApontamentoIds().then(setPendingIds);
    refresh();
    return subscribeOfflineStatus(refresh);
  }, []);

  const { data: apontamentos = [], isLoading } = useQuery({
    queryKey: ["apontamentos"],
    queryFn: fetchApontamentos,
  });
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const valoresQuery = useQuery({ queryKey: ["valores"], queryFn: fetchValores, networkMode: "always" });
  const pecasQuery = useQuery({ queryKey: ["apontamento-pecas"], queryFn: fetchApontamentoPecas, networkMode: "always" });
  const relatoriosApontamentosQuery = useQuery({ queryKey: ["relatorios-apontamentos"], queryFn: fetchRelatoriosComApontamentos, networkMode: "always" });
  const vinculosRelatorios = useMemo(() => apontamentosEmRelatorios(relatoriosApontamentosQuery.data ?? []), [relatoriosApontamentosQuery.data]);
  const conflitos = useMemo(() => detectarSobreposicoes(apontamentos), [apontamentos]);
  const concluidos = useMemo(() => new Set((relatoriosApontamentosQuery.data ?? []).filter(r => r.status_relatorio === "concluido").flatMap(r => r.apontamentos_snapshot.map(a => a.id))), [relatoriosApontamentosQuery.data]);
  const valoresDiarios = useMemo(() => new Map(apontamentos.map((apontamento) => [
    apontamento.id,
    calcularValorApontamento(apontamento, valoresQuery.data ?? [], pecasQuery.data ?? [], { tabela: "auto" }),
  ])), [apontamentos, valoresQuery.data, pecasQuery.data]);

  const filtrados = useMemo(() => {
    const termo = normalizeSearchText(busca);
    return apontamentos.filter((a) => {
      if (clienteId && a.cliente_id !== clienteId) return false;
      if (de && a.data < de) return false;
      if (ate && a.data > ate) return false;
      if (somenteSemRelatorio && vinculosRelatorios.has(a.id)) return false;
      if (!termo) return true;
      return (
        normalizeSearchText(a.clientes?.nome ?? "").includes(termo) ||
        normalizeSearchText(a.maquina_servico ?? "").includes(termo)
      );
    });
  }, [apontamentos, busca, de, ate, clienteId, somenteSemRelatorio, vinculosRelatorios]);

  const clientesEncontrados = useMemo(() => {
    const termo = normalizeSearchText(clienteBusca);
    return clientes.filter((cliente) => !termo || normalizeSearchText(cliente.nome).includes(termo));
  }, [clientes, clienteBusca]);

  const totais = somarTotais(filtrados);
  const hasFilters = Boolean(busca || de || ate || clienteId || somenteSemRelatorio);
  const esteMes = de === inicioDoMes() && ate === fimDoMes();
  const periodoAtivo = Boolean(de || ate) && !esteMes;
  const clearFilters = () => {
    setBusca("");
    setDe("");
    setAte("");
    setClienteId("");
    setClienteBusca("");
    setSomenteSemRelatorio(false);
  };

  const selecionados = useMemo(() => apontamentosSelecionados(apontamentos, idsSelecionados), [apontamentos, idsSelecionados]);
  const totaisSelecionados = somarTotais(selecionados);
  const diasSelecionados = new Set(selecionados.map((item) => item.data)).size;
  const valorSelecionado = selecionados.reduce((total, item) => total + (valoresDiarios.get(item.id)?.totalGeral ?? 0), 0);
  const clienteTravado = selecionados[0]?.cliente_id ?? null;

  const alternarSelecionado = (apontamento: Apt, confirmado = false) => {
    if (!podeSelecionarApontamento(selecionados, apontamento)) return;
    const vinculo = vinculosRelatorios.get(apontamento.id);
    if (vinculo && !idsSelecionados.has(apontamento.id) && !confirmado) {
      setConfirmarInclusao(apontamento);
      return;
    }
    setIdsSelecionados((atual) => {
      const proximo = new Set(atual);
      if (proximo.has(apontamento.id)) proximo.delete(apontamento.id);
      else proximo.add(apontamento.id);
      return proximo;
    });
  };

  const cancelarSelecao = () => {
    setModoSelecao(false);
    setIdsSelecionados(new Set());
    setConfirmarInclusao(null);
  };

  const clienteAtalho = clienteTravado ?? clienteId;
  // One tap from the pending days of a client to the report screen, still editable there.
  const sugestao = useMemo(() => {
    if (!relatoriosApontamentosQuery.data) return null;
    const grupos = new Map<string, Apt[]>();
    for (const item of apontamentos) if (!vinculosRelatorios.has(item.id)) grupos.set(item.cliente_id, [...(grupos.get(item.cliente_id) ?? []), item]);
    const maior = [...grupos.values()].sort((a, b) => b.length - a.length)[0];
    if (!maior) return null;
    const datas = maior.map((item) => item.data).sort();
    return { ids: maior.map((item) => item.id), nome: nomeCurto(maior[0]?.clientes?.nome ?? "Cliente"), periodo: `${formatDateBR(datas[0]!).slice(0, 5)} a ${formatDateBR(datas[datas.length - 1]!).slice(0, 5)}` };
  }, [apontamentos, vinculosRelatorios, relatoriosApontamentosQuery.data]);

  return (
    <PageShell title="Histórico" subtitle={`${filtrados.length} ${filtrados.length === 1 ? "apontamento" : "apontamentos"} · ${formatDuracao(totais.trabalho + totais.viagem)} · ${totais.km.toLocaleString("pt-BR")} km`}>
      <section className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por cliente ou serviço"
            className="rounded-full bg-secondary pl-9"
          />
        </div>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <Button type="button" className={`h-12 shrink-0 rounded-full px-4 shadow-none text-sm font-semibold ${esteMes ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border bg-card text-foreground hover:bg-card"}`} onClick={() => { if (esteMes) { setDe(""); setAte(""); } else { setDe(inicioDoMes()); setAte(fimDoMes()); } }}>
            <CalendarDays className="mr-1.5 h-4 w-4" /> Este mês
          </Button>
          <Button type="button" className={`h-12 shrink-0 rounded-full px-4 shadow-none text-sm font-semibold ${clienteId ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border bg-card text-foreground hover:bg-card"}`} onClick={() => setFiltrosAbertos((v) => !v)}>
            <UserRound className="mr-1.5 h-4 w-4" />
            <span className="max-w-[9rem] truncate">{clienteId ? clienteBusca || "Cliente" : "Cliente"}</span>
          </Button>
          <Button type="button" className={`h-12 shrink-0 rounded-full px-4 shadow-none text-sm font-semibold tabular-nums ${periodoAtivo ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border bg-card text-foreground hover:bg-card"}`} onClick={() => setFiltrosAbertos((v) => !v)}>
            <CalendarDays className="mr-1.5 h-4 w-4" />
            {periodoAtivo ? `${de ? formatDateBR(de).slice(0, 5) : "…"} – ${ate ? formatDateBR(ate).slice(0, 5) : "…"}` : "Período"}
          </Button>
          <Button type="button" className={`h-12 shrink-0 rounded-full px-4 shadow-none text-sm font-semibold ${somenteSemRelatorio ? "bg-primary text-primary-foreground hover:bg-primary/90" : "border border-border bg-card text-foreground hover:bg-card"}`} onClick={() => setSomenteSemRelatorio((v) => !v)}>
            <FileText className="mr-1.5 h-4 w-4" /> Sem relatório
          </Button>
          {hasFilters && (!esteMes || somenteSemRelatorio) ? (
            <Button type="button" variant="ghost" className="h-12 shrink-0 rounded-full px-3 text-sm text-muted-foreground" onClick={clearFilters}>
              <X className="mr-1 h-4 w-4" /> Limpar
            </Button>
          ) : null}
        </div>
        {filtrosAbertos ? (
          <div className="ios-group space-y-4 p-4">
        <div className="relative space-y-1.5">
          <Label htmlFor="cliente-filtro" className="text-xs text-muted-foreground">
            Cliente
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
            id="cliente-filtro"
              value={clienteBusca}
              onFocus={() => setClienteFiltroAberto(true)}
              onBlur={() => window.setTimeout(() => setClienteFiltroAberto(false), 120)}
              onChange={(event) => {
                setClienteBusca(event.target.value);
                setClienteId("");
                setClienteFiltroAberto(true);
              }}
              placeholder="Todos os clientes"
              autoComplete="off"
              className="h-12 rounded-xl pl-9 pr-10"
            />
            {clienteBusca ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Limpar filtro de cliente"
                className="absolute right-1 top-1/2 h-10 w-10 -translate-y-1/2 rounded-full"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setClienteBusca("");
                  setClienteId("");
                  setClienteFiltroAberto(true);
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
          {clienteFiltroAberto ? (
            <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border bg-card p-1 shadow-sm">
              {clientesEncontrados.length ? (
                clientesEncontrados.map((cliente) => (
                  <Button
                    key={cliente.id}
                    type="button"
                    variant="ghost"
                    className="h-11 w-full justify-between rounded-lg px-3 font-normal"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setClienteId(cliente.id);
                      setClienteBusca(cliente.nome);
                      setClienteFiltroAberto(false);
                    }}
                  >
                    <span className="truncate">{cliente.nome}</span>
                    {clienteId === cliente.id ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                  </Button>
                ))
              ) : (
                <p className="px-3 py-4 text-center text-sm text-muted-foreground">Nenhum cliente encontrado.</p>
              )}
            </div>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 space-y-1.5">
            <Label className="text-xs text-muted-foreground">De</Label>
            <Input
              type="date"
              value={de}
              onChange={(e) => setDe(e.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label className="text-xs text-muted-foreground">Até</Label>
            <Input
              type="date"
              value={ate}
              onChange={(e) => setAte(e.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
        </div>
          </div>
        ) : null}
        {!modoSelecao && sugestao ? <button type="button" onClick={() => void navigate({ to: "/relatorio", search: { apontamentos: sugestao.ids.join(",") } })} className="press flex min-h-16 w-full items-center gap-3 rounded-[1.25rem] bg-tint px-4 py-3 text-left">
          <FileText className="h-5 w-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1"><span className="block font-semibold text-primary">Criar relatório com {sugestao.ids.length} {sugestao.ids.length === 1 ? "apontamento" : "apontamentos"}</span><span className="block text-sm">{sugestao.nome}, {sugestao.periodo}</span></span>
          <ChevronRight className="h-4 w-4 shrink-0 text-primary" />
        </button> : null}
        {!modoSelecao ? <Button type="button" variant="ghost" className="min-h-11 px-1 text-sm font-medium text-primary" onClick={() => setModoSelecao(true)}>
          <FileText className="mr-1.5 h-4 w-4" /> Escolher apontamentos para um relatório
        </Button> : <div className="space-y-2">
          <p className="px-1 text-xs text-muted-foreground">Toque nos apontamentos para escolher. {clienteTravado ? "Um relatório por cliente." : ""}</p>
          {clienteAtalho ? <Button type="button" variant="outline" className="min-h-11 w-full rounded-xl text-sm" onClick={() => {
            const ids = filtrados.filter((item) => item.cliente_id === clienteAtalho && !vinculosRelatorios.has(item.id)).map((item) => item.id);
            setIdsSelecionados(new Set(ids));
          }}>Selecionar todos deste cliente no filtro</Button> : null}
        </div>}
      </section>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : filtrados.length === 0 ? (
        <div className="card-surface space-y-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">
            {hasFilters ? "Nenhum apontamento no filtro atual." : "Nenhum apontamento salvo."}
          </p>
          {hasFilters ? <Button type="button" variant="outline" size="sm" onClick={clearFilters}>Limpar filtros</Button> : null}
        </div>
      ) : (
        <div className="space-y-5">
          {agruparPorMes(filtrados.slice(0, visibleCount)).map((grupo) => (
            <section key={grupo.mes} className="space-y-2.5">
              {!esteMes ? <h2 className="px-1 text-sm font-semibold">{grupo.rotulo}</h2> : null}
              <ul className="ios-group divide-y divide-border">
                {grupo.itens.map((a) => {
                  const t = calcularTotais(a);
                  const ini = normalizeTime(a.trabalho_inicio);
                  const fim = normalizeTime(a.trabalho_fim);
                  const valor = valoresDiarios.get(a.id);
                  const valoresCarregados = valoresQuery.data !== undefined && pecasQuery.data !== undefined;
                  const usd = usdDoApontamento(a);
                  const selecionado = idsSelecionados.has(a.id);
                  const vinculo = vinculosRelatorios.get(a.id);
                  const bloqueado = modoSelecao && !podeSelecionarApontamento(selecionados, a);
                  const aberto = !modoSelecao && detalheId === a.id;
                  const dia = new Date(`${a.data}T12:00:00`);
                  const descricao = `${a.clientes?.nome ?? "cliente"} em ${formatDateBR(a.data)}`;
                  const sobreposto = !concluidos.has(a.id) && conflitosNaoConfirmados(conflitos, a.id, a.alertas_confirmados).length > 0;
                  const linha = <>
                    {modoSelecao ? <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 ${selecionado ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground bg-card"}`}>{selecionado ? <Check className="h-4 w-4" /> : null}</span> : null}
                    <span className="w-8 shrink-0 text-center"><span className="font-display block text-lg font-bold leading-tight">{dia.getDate()}</span><span className="block text-xs text-muted-foreground">{dia.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</span></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.95rem] font-semibold">{nomeCurto(a.clientes?.nome ?? "—")}</span>
                      <span className="block truncate text-sm text-muted-foreground">{[t.trabalho > 0 ? formatDuracao(t.trabalho) : t.viagem > 0 ? `${formatDuracao(t.viagem)} viagem` : "", a.cliente_final || a.maquina_servico].filter(Boolean).join(" · ") || "Sem horário"}</span>
                      {(!vinculo && relatoriosApontamentosQuery.data) || sobreposto || pendingIds.has(a.id) ? <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs font-semibold text-attention">{!vinculo && relatoriosApontamentosQuery.data ? <span>Sem relatório</span> : null}{sobreposto ? <span>Horário sobreposto</span> : null}{pendingIds.has(a.id) ? <span>Não sincronizado</span> : null}</span> : null}
                    </span>
                    <span className="shrink-0 text-right"><span className="font-display block text-[0.95rem] font-bold tabular-nums">{valoresCarregados && valor ? formatCurrency(valor.totalGeral).replace(/^R\$\s?/, "") : valoresQuery.isError || pecasQuery.isError ? "—" : "…"}</span>{usd > 0 ? <span className="block text-xs font-semibold text-success tabular-nums">+ {formatUsd(usd)}</span> : null}</span>
                  </>;
                  return (
                    <li key={a.id} className={bloqueado ? "opacity-40" : ""}>
                      <div className="flex items-stretch">
                        {modoSelecao
                          ? <button type="button" role="checkbox" aria-checked={selecionado} aria-label={`${selecionado ? "Desmarcar" : "Selecionar"} apontamento de ${descricao}`} disabled={bloqueado} onClick={() => alternarSelecionado(a)} className="flex min-h-[4.25rem] min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left disabled:cursor-not-allowed">{linha}</button>
                          : <>
                            <Link to="/apontamento/$id" params={{ id: a.id }} aria-label={`Abrir apontamento de ${descricao}`} className="press flex min-h-[4.25rem] min-w-0 flex-1 items-center gap-3 py-2.5 pl-3">{linha}</Link>
                            <button type="button" aria-expanded={aberto} aria-label={`${aberto ? "Fechar" : "Ver"} detalhes de ${descricao}`} onClick={() => setDetalheId(aberto ? null : a.id)} className="grid w-11 shrink-0 place-items-center text-muted-foreground"><ChevronDown className={`h-4 w-4 transition-transform ${aberto ? "rotate-180" : ""}`} /></button>
                          </>}
                      </div>
                      {aberto ? <div className="space-y-2 bg-muted/50 px-4 py-3 text-sm">
                        <p className="tabular-nums">{ini && fim ? `${ini}–${fim}` : t.trabalho === 0 && t.viagem > 0 ? "Só viagem" : "Sem horário"}{t.viagem > 0 ? ` · ${formatDuracao(t.viagem)} de viagem` : ""}{t.km > 0 ? ` · ${t.km} km` : ""}</p>
                        {a.maquina_servico ? <p className="break-words text-muted-foreground">{a.maquina_servico}</p> : null}
                        {a.diaria_tipo !== "nenhuma" ? <p className="text-muted-foreground">{textoDiariaComValor(a, valoresQuery.data ?? [])}</p> : null}
                        {valoresCarregados && valor ? <dl className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                          {([["Trabalho", valor.financeiro.valorTrabalho], ["Viagem", valor.financeiro.valorViagem], ["KM", valor.financeiro.valorKm], ["Refeições", valor.financeiro.valorDiarias], ["Despesas", valor.financeiro.pedagios + valor.financeiro.outrasDespesas], ["Peças", valor.totalPecas]] as const).map(([rotulo, quantia]) => quantia > 0 ? <div key={rotulo} className="flex justify-between gap-2"><dt className="text-muted-foreground">{rotulo}</dt><dd>{formatCurrency(quantia)}</dd></div> : null)}
                        </dl> : null}
                        {usd > 0 ? <p className="text-xs text-muted-foreground">O valor em dólar é convertido no relatório.</p> : null}
                        {valoresCarregados && valor && !valor.tarifaDisponivel ? <p className="text-xs text-attention">Sem tarifa para esta data: total parcial.</p> : null}
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button asChild variant="outline" className="px-3"><Link to="/novo" search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined, parecido: a.id }}><Copy />Copiar para outro dia</Link></Button>
                          {vinculo ? <Button asChild variant="outline" className="px-3"><Link to="/relatorio" search={{ relatorio: vinculo.relatorioId }} aria-label={`Abrir relatório ${vinculo.numero_relatorio}`}><FileText />Ver relatório</Link></Button> : null}
                        </div>
                      </div> : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {filtrados.length > visibleCount ? <Button type="button" variant="outline" className="h-12 w-full rounded-xl" onClick={() => setVisibleCount((count) => count + 40)}>Carregar mais {Math.min(40, filtrados.length - visibleCount)}</Button> : null}
      <RecebimentosAvulsosSection clienteId={clienteId} inicio={de} fim={ate} busca={busca} />
      {modoSelecao ? <>
        <div className="h-44" aria-hidden="true" />
        <div className="fixed inset-x-3 bottom-[calc(var(--bottom-nav-clearance)-0.75rem)] z-30 mx-auto max-w-lg rounded-[20px] border border-border bg-card p-3 shadow-nav">
          <p className="text-center text-xs font-medium tabular-nums">{selecionados.length} selecionados · {diasSelecionados} {diasSelecionados === 1 ? "dia" : "dias"} · {formatDuracao(totaisSelecionados.trabalho)} trabalho · {totaisSelecionados.km} km</p>
          <p className="mt-0.5 text-center font-display text-lg font-bold text-primary tabular-nums">{formatCurrency(valorSelecionado)}</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="h-12 rounded-xl" onClick={cancelarSelecao}>Cancelar</Button>
            <Button type="button" className="h-12 rounded-xl" disabled={selecionados.length === 0} onClick={() => void navigate({ to: "/relatorio", search: { apontamentos: selecionados.map((item) => item.id).join(",") } })}>Criar relatório</Button>
          </div>
        </div>
      </> : null}
      <AlertDialog open={Boolean(confirmarInclusao)} onOpenChange={(open) => { if (!open) setConfirmarInclusao(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Apontamento já relatado</AlertDialogTitle><AlertDialogDescription>Já está no relatório {confirmarInclusao ? vinculosRelatorios.get(confirmarInclusao.id)?.numero_relatorio : ""}. Incluir mesmo assim?</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => { if (confirmarInclusao) alternarSelecionado(confirmarInclusao, true); setConfirmarInclusao(null); }}>Incluir</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function inicioDoMes() {
  return `${todayISO().slice(0, 7)}-01`;
}

function fimDoMes() {
  const [ano, mes] = todayISO().split("-").map(Number);
  const ultimo = new Date(ano ?? 2000, mes ?? 1, 0).getDate();
  return `${todayISO().slice(0, 7)}-${String(ultimo).padStart(2, "0")}`;
}

type Apt = Awaited<ReturnType<typeof fetchApontamentos>>[number];

function agruparPorMes(lista: Apt[]) {
  const meses: { mes: string; rotulo: string; itens: Apt[] }[] = [];
  for (const item of [...lista].sort((x, y) => y.data.localeCompare(x.data))) {
    const mes = item.data.slice(0, 7);
    let grupo = meses[meses.length - 1];
    if (!grupo || grupo.mes !== mes) {
      const rotulo = new Date(`${mes}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
      grupo = { mes, rotulo: rotulo.charAt(0).toUpperCase() + rotulo.slice(1), itens: [] };
      meses.push(grupo);
    }
    grupo.itens.push(item);
  }
  return meses;
}
