import { detectarSobreposicoes, conflitosNaoConfirmados } from "@/lib/sobreposicao";
import { RecebimentosAvulsosSection } from "@/components/RecebimentosAvulsos";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check, ChevronRight, Clock, Copy, FileText, MapPin, Search, UserRound, X } from "lucide-react";
import { formatDuracao } from "@/lib/duracao-format";
import { calcularValorApontamento, formatCurrency, formatUsd, textoDiariaComValor } from "@/lib/financeiro";
import { fetchApontamentoPecas } from "@/lib/apontamento-pecas";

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

  return (
    <PageShell large title="Histórico">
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
        {!modoSelecao ? <Button type="button" variant="ghost" className="min-h-11 px-1 text-sm font-medium text-primary" onClick={() => setModoSelecao(true)}>
          <FileText className="mr-1.5 h-4 w-4" /> Criar relatório
        </Button> : <div className="space-y-2">
          <p className="px-1 text-xs text-muted-foreground">Toque nos apontamentos para escolher. {clienteTravado ? "Um relatório por cliente." : ""}</p>
          {clienteAtalho ? <Button type="button" variant="outline" className="min-h-11 w-full rounded-xl text-sm" onClick={() => {
            const ids = filtrados.filter((item) => item.cliente_id === clienteAtalho && !vinculosRelatorios.has(item.id)).map((item) => item.id);
            setIdsSelecionados(new Set(ids));
          }}>Selecionar todos deste cliente no filtro</Button> : null}
        </div>}
        <div className="grid grid-cols-3 divide-x divide-border rounded-[24px] border border-border bg-card py-3">
          {[
            { icon: FileText, value: `${filtrados.length}`, label: filtrados.length === 1 ? "atendimento" : "atendimentos" },
            { icon: Clock, value: formatDuracao(totais.trabalho + totais.viagem), label: "horas" },
            { icon: MapPin, value: `${totais.km.toLocaleString("pt-BR")} km`, label: "rodados" },
          ].map(({ icon: Icon, value, label }) => (
            <div key={label} className="flex items-center justify-center gap-1.5 px-1.5">
              <Icon className="h-5 w-5 shrink-0 text-muted-foreground" />
              <p className="min-w-0 text-xs leading-tight text-muted-foreground"><strong className="block truncate text-sm text-foreground tabular-nums">{value}</strong>{label}</p>
            </div>
          ))}
        </div>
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
          {agruparPorData(filtrados.slice(0, visibleCount)).map((dia) => (
            <section key={dia.data} className="space-y-2">
              <h2 className="px-1 text-xs font-semibold tracking-wide text-muted-foreground">{dia.rotulo}</h2>
              <ul className="relative space-y-3 pl-6 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-px before:bg-border">
                {dia.itens.map((a) => {
                  const t = calcularTotais(a);
                  const ini = normalizeTime(a.trabalho_inicio);
                  const fim = normalizeTime(a.trabalho_fim);
                  const pendente = pendingIds.has(a.id);
                  const valor = valoresDiarios.get(a.id);
                  const valoresCarregados = valoresQuery.data !== undefined && pecasQuery.data !== undefined;
                  const selecionado = idsSelecionados.has(a.id);
                  const vinculo = vinculosRelatorios.get(a.id);
                  const bloqueado = modoSelecao && !podeSelecionarApontamento(selecionados, a);
                  return (
                    <li key={a.id} className="relative">
                      <span aria-hidden className="absolute -left-[22px] top-5 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-background" />
                      <div className={`ios-group press relative ${bloqueado ? "opacity-40" : ""}`}>
                        {modoSelecao ? <button type="button" tabIndex={-1} aria-hidden disabled={bloqueado} onClick={() => alternarSelecionado(a)} className="absolute inset-0 z-0 rounded-[inherit] disabled:cursor-not-allowed" /> : (
                          <Link to="/apontamento/$id" params={{ id: a.id }} aria-label={`Abrir apontamento de ${a.clientes?.nome ?? "cliente"} em ${formatDateBR(a.data)}`} className="absolute inset-0 z-0 rounded-[inherit]" />
                        )}
                        {modoSelecao ? <button
                          type="button"
                          role="checkbox"
                          aria-checked={selecionado}
                          aria-label={`${selecionado ? "Desmarcar" : "Selecionar"} apontamento de ${a.clientes?.nome ?? "cliente"} em ${formatDateBR(a.data)}`}
                          disabled={bloqueado}
                          onClick={() => alternarSelecionado(a)}
                          className="absolute left-1 top-2 z-20 grid h-11 w-11 place-items-center rounded-full text-primary disabled:cursor-not-allowed"
                        ><span className={`grid h-6 w-6 place-items-center rounded-md border-2 ${selecionado ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground bg-card"}`}>{selecionado ? <Check className="h-4 w-4" /> : null}</span></button> : null}
                        <div className={`pointer-events-none relative z-10 p-4 pr-14 ${modoSelecao ? "pl-14" : ""}`}>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="min-w-0 break-words text-[0.95rem] font-bold">{a.clientes?.nome ?? "—"}</p>
                            <span className="flex flex-wrap items-center justify-end gap-1.5">
                              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.68rem] font-semibold ${pendente ? "bg-chip text-muted-foreground" : "bg-success/15 text-success"}`}>
                                {pendente ? <FileText className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                                {pendente ? "Pendente de sincronização" : "Sincronizado"}
                              </span>
                              {!concluidos.has(a.id) && conflitosNaoConfirmados(conflitos, a.id, a.alertas_confirmados).length > 0 ? <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[0.68rem] text-muted-foreground">Horário sobreposto</span> : null}
                              {!modoSelecao ? (vinculo ? (
                                <Link to="/relatorio" search={{ relatorio: vinculo.relatorioId }} aria-label={`Abrir relatório ${vinculo.numero_relatorio}`} className="pointer-events-auto relative z-20 inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-semibold text-primary">
                                  <FileText className="h-3 w-3" /> {vinculo.numero_relatorio}
                                </Link>
                              ) : (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[0.68rem] font-semibold text-warning">
                                  <FileText className="h-3 w-3" /> Sem relatório
                                </span>
                              )) : null}
                            </span>
                          </div>
                          {a.maquina_servico ? <p className="mt-0.5 truncate text-sm text-muted-foreground">{a.maquina_servico}</p> : null}
                          {a.cliente_final ? <p className="mt-0.5 truncate text-xs text-muted-foreground">→ {a.cliente_final}</p> : null}
                          {a.diaria_tipo !== "nenhuma" ? <p className="mt-0.5 text-xs text-muted-foreground">{textoDiariaComValor(a, valoresQuery.data ?? [])}</p> : null}
                          <p className="mt-1.5 flex items-center gap-1.5 truncate text-sm tabular-nums">
                            <Clock className="h-4 w-4 shrink-0 text-muted-foreground" />
                            {ini && fim ? `${ini}–${fim} · ${formatDuracao(t.trabalho)}` : t.trabalho === 0 && t.viagem > 0 ? `Só viagem · ${formatDuracao(t.viagem)}` : "Sem horário"}
                            {t.km > 0 ? <span className="text-muted-foreground"> · {t.km} km</span> : null}
                          </p>
                          <div className="mt-3 border-t border-border pt-2.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                              <span className="text-xs text-muted-foreground">Total do apontamento</span>
                              <strong className="font-display text-base text-primary tabular-nums">
                                {valoresCarregados && valor ? formatCurrency(valor.totalGeral) : valoresQuery.isError || pecasQuery.isError ? "Indisponível" : "Calculando…"}
                              </strong>
                            </div>
                            {valoresCarregados && valor ? <>
                              <p className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                                {[
                                  ["Trabalho", valor.financeiro.valorTrabalho],
                                  ["Viagem", valor.financeiro.valorViagem],
                                  ["KM", valor.financeiro.valorKm],
                                  ["Refeições", valor.financeiro.valorDiarias],
                                  ["Despesas", valor.financeiro.pedagios + valor.financeiro.outrasDespesas],
                                  ["Peças", valor.totalPecas],
                                ].map(([rotulo, quantia]) => typeof quantia === "number" && (quantia > 0
                                  || (rotulo === "Despesas" && a.despesas_moeda === "USD" && (a.pedagio ?? 0) + (a.outras_despesas ?? 0) > 0))
                                  ? <span key={rotulo}>{rotulo} {rotulo === "Despesas" && a.despesas_moeda === "USD"
                                    ? `${formatUsd((a.pedagio ?? 0) + (a.outras_despesas ?? 0))} (convertida no relatório)`
                                    : formatCurrency(quantia)}</span> : null)}
                              </p>
                              {!valor.tarifaDisponivel ? <p className="mt-1 text-xs text-muted-foreground">Sem tarifa para esta data: total parcial.</p> : null}
                            </> : null}
                          </div>
                        </div>
                        {!modoSelecao ? <ChevronRight className="pointer-events-none absolute right-3 top-5 h-5 w-5 text-muted-foreground" /> : null}
                        {!modoSelecao ? <Link
                          to="/novo"
                          search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined, parecido: a.id }}
                          className="press absolute bottom-1.5 right-9 z-20 grid h-11 w-11 place-items-center rounded-[14px] text-primary"
                          aria-label="Novo a partir deste"
                          title="Novo a partir deste"
                        >
                          <Copy className="h-4 w-4" />
                        </Link> : null}
                      </div>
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

function agruparPorData(lista: Apt[]) {
  const dias: { data: string; rotulo: string; itens: Apt[] }[] = [];
  const ordenada = [...lista].sort((x, y) => (x.data < y.data ? 1 : x.data > y.data ? -1 : 0));
  for (const a of ordenada) {
    let dia = dias[dias.length - 1];
    if (!dia || dia.data !== a.data) {
      const d = new Date(`${a.data}T12:00:00`);
      const semana = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      const mes = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      dia = { data: a.data, rotulo: `${semana}, ${d.getDate()} ${mes}`.toUpperCase(), itens: [] };
      dias.push(dia);
    }
    dia.itens.push(a);
  }
  return dias;
}
