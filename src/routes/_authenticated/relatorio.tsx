import { ArquivoImagem } from "@/components/ArquivoImagem";
import { RecebimentosAvulsosSection } from "@/components/RecebimentosAvulsos";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, FileText, PackagePlus, RefreshCw, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { calcularTotais, fetchApontamentos, fetchClientes, fetchValores, formatDateBR, formatMinutes, normalizeTime, somarTotais, todayISO, type ApontamentoComCliente } from "@/lib/apontamentos";
import { apontamentoAlterado } from "@/lib/apontamento-alterado";
import { arredondarCentavos, calcularTotalGeral, calcularValoresPeriodo, cotacaoDiariasUsdValida, formatCotacaoUsd, formatCurrency, formatDecimalHours, formatUsd, temValorUsd, textoDespesasUsd, textoDiariaComValor, type OpcoesTabela } from "@/lib/financeiro";
import { resumirDiariasUsd } from "@/lib/diarias-resumo";
import { confirmarCopiaAntiga } from "@/lib/list-cache";
import { generateClientReport } from "@/lib/pdf-report";
import type { ReportPartItem } from "@/lib/pdf-report";
import { fetchPecas } from "@/lib/pecas";
import { saveRelatorioOffline } from "@/lib/offline";
import { apontamentosEmRelatorios, apontamentosSelecionados, fetchRelatorioSalvo, fetchRelatoriosComApontamentos, numeroRelatorio, periodoDosApontamentos, reconstruirRelatorio, statusPagamento, type RelatorioSalvo } from "@/lib/relatorios";
import { ajustarParcelasNaoPagas, conferirParcelas, relatorioComParcelas, type Parcela } from "@/lib/parcelas";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { fetchApontamentoPecas } from "@/lib/apontamento-pecas";
import { FloatingInput, FloatingSelect } from "@/components/FloatingField";

export const Route = createFileRoute("/_authenticated/relatorio")({
  validateSearch: (search: Record<string, unknown>): { relatorio?: string | undefined; atualizar?: number; apontamentos?: string } => ({
    ...(typeof search["relatorio"] === "string" ? { relatorio: search["relatorio"] } : {}),
    ...(search["atualizar"] === 1 || search["atualizar"] === "1" ? { atualizar: 1 } : {}),
    ...(typeof search["apontamentos"] === "string" ? { apontamentos: search["apontamentos"] } : {}),
  }),
  head: () => ({ meta: [
    { title: "Relatório por cliente — CP TECHNIC Horas" },
    { name: "description", content: "Gere e compartilhe relatórios de horas, viagens e quilometragem por cliente e período." },
    { property: "og:title", content: "Relatório por cliente — CP TECHNIC Horas" },
    { property: "og:description", content: "Relatórios em PDF de apontamentos por cliente e período." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Relatorio,
});

function iso(date: Date) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function getShortcut(kind: "week" | "lastWeek" | "month") {
  const today = new Date(`${todayISO()}T12:00:00`);
  if (kind === "month") return [`${todayISO().slice(0, 7)}-01`, todayISO()] as const;
  const weekday = (today.getDay() + 6) % 7;
  const monday = new Date(today);
  monday.setDate(today.getDate() - weekday - (kind === "lastWeek" ? 7 : 0));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return [iso(monday), iso(sunday)] as const;
}

type PeriodKind = "week" | "lastWeek" | "month" | "custom";

type Atendimento = {
  inicio: string;
  fim: string;
  dias: number;
  minutos: number;
};

function dayNumber(value: string) {
  const [year, month, day] = value.split("-");
  return Date.UTC(Number(year), Number(month) - 1, Number(day)) / 86_400_000;
}

function isContinuous(previous: string, current: string) {
  const gap = dayNumber(current) - dayNumber(previous);
  const previousDay = new Date(`${previous}T12:00:00`).getDay();
  const currentDay = new Date(`${current}T12:00:00`).getDay();
  return gap === 1 || (gap === 3 && previousDay === 5 && currentDay === 1);
}

function groupAtendimentos(
  items: ApontamentoComCliente[],
  range?: { start: string; end: string },
): Atendimento[] {
  const byDate = new Map<string, ApontamentoComCliente[]>();
  items.forEach((item) => byDate.set(item.data, [...(byDate.get(item.data) ?? []), item]));

  const dates = [...byDate.keys()].sort();
  const groups: string[][] = [];
  dates.forEach((date) => {
    const current = groups.at(-1);
    const previous = current?.at(-1);
    if (current && previous && isContinuous(previous, date)) current.push(date);
    else groups.push([date]);
  });

  const inRange = range
    ? groups.filter((datesInGroup) => {
        const first = datesInGroup[0];
        const last = datesInGroup.at(-1);
        return Boolean(first && last && first <= range.end && last >= range.start);
      })
    : groups;

  return inRange
    .map((datesInGroup) => {
      const inicio = datesInGroup[0];
      const fim = datesInGroup.at(-1);
      if (!inicio || !fim) return null;
      const groupItems = datesInGroup.flatMap((date) => byDate.get(date) ?? []);
      return {
        inicio,
        fim,
        dias: datesInGroup.length,
        minutos: somarTotais(groupItems).trabalho,
      };
    })
    .filter((atendimento): atendimento is Atendimento => atendimento !== null)
    .reverse();
}

function shortDate(value: string) {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

function atendimentoHours(minutes: number) {
  const formatted = formatMinutes(minutes);
  return formatted.endsWith("h00") ? formatted.slice(0, -2) : formatted;
}

function Relatorio() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const atualizacaoSolicitada = useRef(false);
  const [clienteId, setClienteId] = useState("");
  const [idsSelecionados, setIdsSelecionados] = useState<Set<string>>(new Set());
  const selecaoInicializada = useRef("");
  const [tabela, setTabela] = useState<NonNullable<OpcoesTabela["tabela"]>>("auto");
  const [inicio, setInicio] = useState(() => getShortcut("month")[0]);
  const [fim, setFim] = useState(() => getShortcut("month")[1]);
  const [cotacaoUsd, setCotacaoUsd] = useState("");
  const [cotacaoData, setCotacaoData] = useState(() => todayISO());
  const [activePeriod, setActivePeriod] = useState<PeriodKind>("month");
  const [generating, setGenerating] = useState(false);
  const [pecaId, setPecaId] = useState("");
  const [previaAtualizada, setPreviaAtualizada] = useState<RelatorioSalvo | null>(null);
  const [comparacao, setComparacao] = useState<{ antes: RelatorioSalvo; depois: RelatorioSalvo } | null>(null);
  const [usarValoresAtuais, setUsarValoresAtuais] = useState(false);
  const [incluirPecas, setIncluirPecas] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [avisoRecebido, setAvisoRecebido] = useState(false);
  const [avisoParcelas, setAvisoParcelas] = useState(false);
  const [pecasSelecionadas, setPecasSelecionadas] = useState<Array<Omit<ReportPartItem, "quantidade"> & { quantidade: number | "" }>>([]);
  const initializedReportId = useRef<string | null>(null);
  const draftReportId = useRef(crypto.randomUUID());
  const queryClient = useQueryClient();
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const { data: apontamentos = [], isFetched: apontamentosCarregados } = useQuery({ queryKey: ["apontamentos"], queryFn: fetchApontamentos });
  const { data: valores = [] } = useQuery({ queryKey: ["valores"], queryFn: fetchValores });
  const { data: pecas = [] } = useQuery({ queryKey: ["pecas"], queryFn: fetchPecas });
  const { data: apontamentoPecas = [] } = useQuery({ queryKey: ["apontamento-pecas"], queryFn: fetchApontamentoPecas });
  const { data: relatoriosComApontamentos = [], isFetched: vinculosCarregados } = useQuery({ queryKey: ["relatorios-apontamentos"], queryFn: fetchRelatoriosComApontamentos, networkMode: "always" });
  const vinculosRelatorios = useMemo(() => apontamentosEmRelatorios(relatoriosComApontamentos), [relatoriosComApontamentos]);
  const { data: relatorioCarregado, isFetching: lendoRelatorio } = useQuery({
    queryKey: ["relatorio-completo", search.relatorio],
    queryFn: () => { if (!search.relatorio) throw new Error("Relatório não encontrado"); return fetchRelatorioSalvo(search.relatorio); },
    enabled: Boolean(search.relatorio), meta: { heavy: true }, networkMode: "always",
  });
  // The edit starts from one version and stays on it; a newer one only raises a warning.
  const [relatorioAberto, setRelatorioAberto] = useState<RelatorioSalvo | null>(null);
  useEffect(() => { if (relatorioCarregado && !lendoRelatorio) setRelatorioAberto((atual) => atual?.id === relatorioCarregado.id ? atual : relatorioCarregado); }, [relatorioCarregado, lendoRelatorio]);
  const relatorioSalvo = relatorioAberto?.id === search.relatorio ? relatorioAberto : undefined;
  const relatorioEmEdicao = previaAtualizada?.id === search.relatorio ? previaAtualizada : relatorioSalvo;
  const mudouFora = Boolean(relatorioEmEdicao && relatorioCarregado?.id === relatorioEmEdicao.id && !lendoRelatorio && !relatorioEmEdicao.updated_at.endsWith("Z") && relatorioCarregado.updated_at !== relatorioEmEdicao.updated_at);
  useEffect(() => { if (mudouFora) toast.warning("Este relatório mudou em outro aparelho. Volte e abra de novo para ver a versão nova.", { duration: 10_000 }); }, [mudouFora]);
  const apontamentosDisponiveis = relatorioEmEdicao?.apontamentos_snapshot ?? apontamentos;
  const valoresDisponiveis = relatorioEmEdicao?.valores_snapshot ?? valores;
  const temTabelaCliente = Boolean(clienteId && (relatorioEmEdicao && usarValoresAtuais ? valores : valoresDisponiveis).some((valor) => valor.cliente_id === clienteId));
  const tabelaEfetiva = tabela === "cliente" && !temTabelaCliente ? "auto" : tabela;
  const valoresParaSalvar = useMemo(() => relatorioEmEdicao?.valores_snapshot ?? valoresDisponiveis
    .filter((valor) => valor.cliente_id == null || (tabelaEfetiva !== "padrao" && valor.cliente_id === clienteId))
    .map((valor) => ({ ...valor, tabela_usada: tabelaEfetiva })), [relatorioEmEdicao, valoresDisponiveis, clienteId, tabelaEfetiva]);

  useEffect(() => {
    if (!relatorioEmEdicao || initializedReportId.current === relatorioEmEdicao.id) return;
    initializedReportId.current = relatorioEmEdicao.id;
    setClienteId(relatorioEmEdicao.cliente_id ?? relatorioEmEdicao.cliente_snapshot.id);
    setInicio(relatorioEmEdicao.inicio);
    setFim(relatorioEmEdicao.fim);
    setActivePeriod("custom");
    setTabela(relatorioEmEdicao.valores_snapshot.find((valor) => valor.tabela_usada)?.tabela_usada ?? "auto");
    setCotacaoUsd(relatorioEmEdicao.cotacao_usd != null ? String(relatorioEmEdicao.cotacao_usd).replace(".", ",") : "");
    setCotacaoData(relatorioEmEdicao.cotacao_data ?? todayISO());
    setPecasSelecionadas(structuredClone(relatorioEmEdicao.pecas_snapshot));
  }, [relatorioEmEdicao]);
  const invalidPeriod = Boolean(inicio && fim && inicio > fim);
  const modoApontamentos = !relatorioEmEdicao && typeof search.apontamentos === "string";
  const apontamentosDaUrl = useMemo(() => {
    if (typeof search.apontamentos !== "string") return [];
    const ids = new Set(search.apontamentos.split(",").filter(Boolean));
    return apontamentosSelecionados(apontamentos, ids);
  }, [apontamentos, search.apontamentos]);
  const apontamentosCandidatos = useMemo(() => {
    if (relatorioEmEdicao) return relatorioEmEdicao.apontamentos_snapshot;
    if (modoApontamentos) return apontamentosDaUrl;
    return apontamentosDisponiveis.filter((item) => (clienteId === "all" || item.cliente_id === clienteId) && item.data >= inicio && item.data <= fim);
  }, [apontamentosDisponiveis, apontamentosDaUrl, clienteId, inicio, fim, modoApontamentos, relatorioEmEdicao]);
  const filtrados = useMemo(
    () => relatorioEmEdicao?.apontamentos_snapshot ?? apontamentosSelecionados(apontamentosCandidatos, idsSelecionados),
    [apontamentosCandidatos, idsSelecionados, relatorioEmEdicao],
  );
  const atendimentos = useMemo(
    () => groupAtendimentos(
      apontamentosDisponiveis.filter((item) => item.cliente_id === clienteId),
      inicio && fim && !invalidPeriod ? { start: inicio, end: fim } : undefined,
    ),
    [apontamentosDisponiveis, clienteId, inicio, fim, invalidPeriod],
  );

  useEffect(() => {
    if (relatorioEmEdicao || !apontamentosCarregados || !vinculosCarregados) return;
    const chave = modoApontamentos ? `url:${search.apontamentos}` : `${clienteId}:${inicio}:${fim}`;
    if (selecaoInicializada.current === chave) return;
    selecaoInicializada.current = chave;
    if (modoApontamentos) {
      setIdsSelecionados(new Set(apontamentosDaUrl.map((item) => item.id)));
      const clientesDistintos = new Set(apontamentosDaUrl.map((item) => item.cliente_id));
      setClienteId(clientesDistintos.size === 1 ? apontamentosDaUrl[0]?.cliente_id ?? "" : apontamentosDaUrl.length ? "all" : "");
      const periodo = periodoDosApontamentos(apontamentosDaUrl);
      if (periodo) { setInicio(periodo.inicio); setFim(periodo.fim); }
      setActivePeriod("custom");
      return;
    }
    setIdsSelecionados(new Set(apontamentosCandidatos.filter((item) => !vinculosRelatorios.has(item.id)).map((item) => item.id)));
  }, [relatorioEmEdicao, apontamentosCarregados, vinculosCarregados, modoApontamentos, search.apontamentos, clienteId, inicio, fim, apontamentosDaUrl, apontamentosCandidatos, vinculosRelatorios]);

  const totais = somarTotais(filtrados);
  const cotacaoUsdNumero = cotacaoUsd && /^\d*[,.]?\d{0,4}$/.test(cotacaoUsd) && /\d/.test(cotacaoUsd) ? Number(cotacaoUsd.replace(",", ".")) : null;
  const temValorDolar = temValorUsd(filtrados);
  const cotacaoValida = cotacaoDiariasUsdValida(filtrados, cotacaoUsdNumero, cotacaoData);
  const financeiros = useMemo(() => relatorioEmEdicao && (!temValorDolar || (cotacaoUsdNumero === relatorioEmEdicao.cotacao_usd && cotacaoData === relatorioEmEdicao.cotacao_data))
    ? relatorioEmEdicao.financeiro_snapshot
    : calcularValoresPeriodo(filtrados, valoresDisponiveis, { tabela: tabelaEfetiva, cotacaoUsd: cotacaoUsdNumero, cotacaoData }),
  [filtrados, valoresDisponiveis, tabelaEfetiva, relatorioEmEdicao, temValorDolar, cotacaoUsdNumero, cotacaoData]);
  const pecasDosApontamentos = useMemo(() => {
    if (relatorioEmEdicao) return [];
    const ids = new Set(filtrados.map((item) => item.id));
    const grouped = new Map<string, ReportPartItem>();
    apontamentoPecas.filter((item) => ids.has(item.apontamento_id)).forEach((item) => {
      const key = `${item.peca_id ?? item.descricao}|${item.codigo ?? ""}|${item.unidade}|${item.valor_unitario}`;
      const current = grouped.get(key);
      if (current) current.quantidade += item.quantidade;
      else grouped.set(key, { id: key, descricao: item.descricao, codigo: item.codigo, unidade: item.unidade, preco: item.valor_unitario, foto_data_url: item.foto_data_url, quantidade: item.quantidade });
    });
    return [...grouped.values()];
  }, [apontamentoPecas, filtrados, relatorioEmEdicao]);
  const pecasCombinadas = useMemo(() => {
    if (relatorioEmEdicao) return pecasSelecionadas.map((item) => ({ ...item, quantidade: item.quantidade === "" ? 0 : item.quantidade }));
    const grouped = new Map<string, ReportPartItem>();
    [...pecasDosApontamentos, ...pecasSelecionadas].forEach((item) => {
      const quantity = item.quantidade === "" ? 0 : item.quantidade;
      const key = `${item.id}|${item.codigo ?? ""}|${item.unidade}|${item.preco}`;
      const current = grouped.get(key);
      if (current) current.quantidade += quantity;
      else grouped.set(key, { ...item, id: key, quantidade: quantity });
    });
    return [...grouped.values()];
  }, [pecasDosApontamentos, pecasSelecionadas, relatorioEmEdicao]);
  const totalPecas = useMemo(
    () => arredondarCentavos(pecasCombinadas.reduce((total, peca) => total + peca.preco * peca.quantidade, 0)),
    [pecasCombinadas],
  );
  const totalDespesasSalvas = relatorioEmEdicao?.total_despesas ?? 0;
  const descontoSalvo = relatorioEmEdicao?.desconto ?? 0;
  const totalRelatorio = relatorioEmEdicao && financeiros === relatorioEmEdicao.financeiro_snapshot && totalPecas === arredondarCentavos(relatorioEmEdicao.total_pecas)
    ? relatorioEmEdicao.total_geral : calcularTotalGeral({
      servicos: financeiros.totalGeral, pecas: totalPecas, despesas: arredondarCentavos(totalDespesasSalvas), desconto: descontoSalvo, valoresEmCentavos: true,
    }).total;
  const conferenciaParcelas = relatorioEmEdicao && relatorioEmEdicao.parcelas.length > 0
    ? conferirParcelas(totalRelatorio, relatorioEmEdicao.parcelas)
    : null;
  const diariasUsd = financeiros.diariasUsd ?? [];
  const despesasUsd = financeiros.despesasUsd ?? [];
  const resumoDiarias = resumirDiariasUsd(diariasUsd, despesasUsd);

  const pecasValidas = pecasSelecionadas.every((item) => typeof item.quantidade === "number" && item.quantidade > 0);
  const prepararAtualizacao = useCallback(async (automatico = false) => {
    if (!relatorioEmEdicao || !inicio || !fim || invalidPeriod || !pecasValidas) return;
    setAtualizando(true);
    try {
      const [atuais, tarifas, partes] = await Promise.all([
        queryClient.fetchQuery({ queryKey: ["apontamentos"], queryFn: fetchApontamentos, staleTime: 0, networkMode: "always" }),
        !automatico && usarValoresAtuais ? queryClient.fetchQuery({ queryKey: ["valores"], queryFn: fetchValores, staleTime: 0, networkMode: "always" }) : Promise.resolve(valores),
        !automatico && incluirPecas ? queryClient.fetchQuery({ queryKey: ["apontamento-pecas"], queryFn: fetchApontamentoPecas, staleTime: 0, networkMode: "always" }) : Promise.resolve([]),
      ]);
      const antes = { ...relatorioEmEdicao, pecas_snapshot: pecasCombinadas, total_pecas: totalPecas, total_geral: totalRelatorio };
      const depois = reconstruirRelatorio(antes, atuais, tarifas, {
        somenteSelecionados: true, inicio, fim, usarValoresAtuais: !automatico && usarValoresAtuais, tabela: tabelaEfetiva,
        incluirPecas: !automatico && incluirPecas, apontamentoPecas: partes,
        cotacaoUsd: cotacaoUsdNumero, cotacaoData,
      });
      if (automatico && antes.apontamentos_snapshot.length === depois.apontamentos_snapshot.length && antes.apontamentos_snapshot.every((snapshot) => {
        const atual = depois.apontamentos_snapshot.find((item) => item.id === snapshot.id);
        return atual && !apontamentoAlterado(snapshot, atual);
      })) {
        toast.info("Nenhuma alteração nos apontamentos");
        return;
      }
      setComparacao({ antes, depois });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar os apontamentos");
    } finally {
      setAtualizando(false);
    }
  }, [relatorioEmEdicao, inicio, fim, invalidPeriod, pecasValidas, queryClient, usarValoresAtuais, valores, incluirPecas, pecasCombinadas, totalPecas, totalRelatorio, tabelaEfetiva, cotacaoUsdNumero, cotacaoData]);

  useEffect(() => {
    if (search.atualizar !== 1) { atualizacaoSolicitada.current = false; return; }
    if (atualizacaoSolicitada.current || !relatorioEmEdicao || !apontamentosCarregados || clienteId !== (relatorioEmEdicao.cliente_id ?? relatorioEmEdicao.cliente_snapshot.id)) return;
    atualizacaoSolicitada.current = true;
    setUsarValoresAtuais(false);
    setIncluirPecas(false);
    void prepararAtualizacao(true).finally(() => {
      void navigate({ to: "/relatorio", search: { relatorio: relatorioEmEdicao.id }, replace: true });
    });
  }, [search.atualizar, relatorioEmEdicao, apontamentosCarregados, clienteId, prepararAtualizacao, navigate]);

  const shortcut = (kind: "week" | "lastWeek" | "month") => {
    const [start, end] = getShortcut(kind);
    setInicio(start);
    setFim(end);
    setActivePeriod(kind);
  };

  const selectAtendimento = (atendimento: Atendimento) => {
    setInicio(atendimento.inicio);
    setFim(atendimento.fim);
    setActivePeriod("custom");
  };

  const selectCliente = (id: string) => {
    setClienteId(id);
    setTabela("auto");
    const latest = groupAtendimentos(apontamentos.filter((item) => item.cliente_id === id))[0];
    if (latest) selectAtendimento(latest);
  };

  const addPeca = (selectedId: string) => {
    const peca = pecas.find((item) => item.id === selectedId);
    if (!peca) {
      toast.error("Selecione uma peça para adicionar.");
      return;
    }
    setPecasSelecionadas((current) => {
      const existing = current.find((item) => item.id === peca.id);
      if (existing) return current.map((item) => item.id === peca.id ? { ...item, quantidade: (typeof item.quantidade === "number" ? item.quantidade : 0) + 1 } : item);
      return [...current, { id: peca.id, descricao: peca.descricao, codigo: peca.codigo, unidade: peca.unidade, preco: peca.preco, foto_data_url: peca.foto_data_url, quantidade: 1 }];
    });
    setPecaId("");
  };

  const setPecaQuantidade = (id: string, quantidade: number | "") => {
    setPecasSelecionadas((current) => current.map((item) => item.id === id ? { ...item, quantidade } : item));
  };

  const pecasParaSalvar = () => pecasCombinadas;
  const porCliente = useMemo(() => clientes.map((cliente) => {
    const items = filtrados.filter((item) => item.cliente_id === cliente.id);
    const itemIds = new Set(items.map((item) => item.id));
    const totalParts = apontamentoPecas.filter((part) => itemIds.has(part.apontamento_id)).reduce((sum, part) => sum + part.valor_unitario * part.quantidade, 0);
    return { cliente, items, financeiro: calcularValoresPeriodo(items, valoresDisponiveis, { tabela: tabelaEfetiva, cotacaoUsd: cotacaoUsdNumero, cotacaoData }), totalParts };
  }).filter((entry) => entry.items.length > 0), [apontamentoPecas, clientes, filtrados, valoresDisponiveis, tabelaEfetiva, cotacaoUsdNumero, cotacaoData]);

  const save = useMutation({
    mutationFn: async (parcelasAlternativas?: Parcela[]) => {
      if (search.relatorio && !relatorioEmEdicao) throw new Error("O relatório ainda está carregando. Tente de novo em instantes.");
      const cliente = relatorioEmEdicao?.cliente_snapshot ?? clientes.find((item) => item.id === clienteId);
      if (!cliente || clienteId === "all" || !inicio || !fim || invalidPeriod || (filtrados.length === 0 && !relatorioEmEdicao)) throw new Error("Selecione um cliente com apontamentos no período.");
      if (!pecasValidas) throw new Error("Informe uma quantidade maior que zero para cada peça.");
      if (!cotacaoValida) throw new Error("Informe a cotação do dólar e a data da cotação.");
      const report = {
        ...(relatorioEmEdicao ?? {}),
        id: relatorioEmEdicao?.id ?? draftReportId.current,
        numero_relatorio: relatorioEmEdicao?.numero_relatorio ?? numeroRelatorio(draftReportId.current),
        cliente_id: cliente.id,
        cliente_nome: cliente.nome,
        inicio,
        fim,
        total_servicos: financeiros.totalGeral,
        total_pecas: totalPecas,
        total_geral: totalRelatorio,
        cliente_snapshot: structuredClone(cliente),
        apontamentos_snapshot: structuredClone(filtrados),
        valores_snapshot: structuredClone(valoresParaSalvar),
        pecas_snapshot: structuredClone(pecasParaSalvar()),
        financeiro_snapshot: structuredClone(financeiros),
        cotacao_usd: temValorDolar ? cotacaoUsdNumero : null,
        cotacao_data: temValorDolar ? cotacaoData : null,
        observacao_relatorio: relatorioEmEdicao?.observacao_relatorio ?? "",
        despesas_snapshot: relatorioEmEdicao?.despesas_snapshot ?? [],
        total_despesas: relatorioEmEdicao?.total_despesas ?? 0,
        desconto: descontoSalvo,
        status_relatorio: relatorioEmEdicao?.status_relatorio ?? "pendente" as const,
        pagamento_status: statusPagamento(totalRelatorio, relatorioEmEdicao?.valor_recebido ?? 0),
        valor_recebido: relatorioEmEdicao?.valor_recebido ?? 0,
        data_recebimento: relatorioEmEdicao?.data_recebimento ?? null,
        forma_pagamento: relatorioEmEdicao?.forma_pagamento ?? null,
      };
      const comParcelas = parcelasAlternativas && relatorioEmEdicao
        ? relatorioComParcelas({ ...relatorioEmEdicao, ...report, parcelas: parcelasAlternativas }, parcelasAlternativas)
        : report;
      return saveRelatorioOffline(relatorioEmEdicao ? { ...comParcelas, created_at: relatorioEmEdicao.created_at } : comParcelas);
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] });
      queryClient.setQueryData(["relatorio-completo", result.record.id], result.record);
      if (relatorioEmEdicao) setPreviaAtualizada(result.record);
      const action = relatorioEmEdicao ? "atualizado" : "salvo";
      toast.success(result.queued ? `Relatório ${action} no aparelho — será enviado quando houver conexão` : `Relatório ${action}`);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível salvar o relatório"),
  });

  const generate = async () => {
    const cliente = relatorioEmEdicao?.cliente_snapshot ?? clientes.find((item) => item.id === clienteId);
    if (!cliente || !inicio || !fim || invalidPeriod) return;
    if (filtrados.length === 0 && !relatorioEmEdicao) {
      toast.warning("Nenhum apontamento no período selecionado");
      return;
    }
    if (!cotacaoValida) {
      toast.warning("Informe a cotação do dólar e a data da cotação");
      return;
    }
    if (!confirmarCopiaAntiga(relatorioEmEdicao)) return;
    setGenerating(true);
    try {
      if (!pecasValidas) {
        toast.warning("Informe uma quantidade maior que zero para cada peça");
        return;
      }
      await generateClientReport(
        cliente,
        filtrados,
        valoresParaSalvar,
        pecasParaSalvar(),
        inicio,
        fim,
        financeiros,
        relatorioEmEdicao?.observacao_relatorio ?? "",
        relatorioEmEdicao?.despesas_snapshot ?? [],
        relatorioEmEdicao?.numero_relatorio ?? numeroRelatorio(draftReportId.current),
        descontoSalvo,
        { cotacaoUsd: cotacaoUsdNumero, cotacaoData },
        "",
        undefined,
        totalDespesasSalvas,
      );
    } catch (error) {
      toast.error(error instanceof Error ? `Não foi possível gerar o PDF: ${error.message}` : "Não foi possível gerar o PDF");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <PageShell title={relatorioEmEdicao ? "Editar relatório" : "Relatório"} subtitle={relatorioEmEdicao ? "Documento salvo" : "Cliente e período"} backTo={relatorioEmEdicao ? "/relatorios-salvos" : "/historico"}>
      {relatorioEmEdicao ? <Section title="Atualizar apontamentos">
        <Button type="button" variant="outline" className="min-h-12 w-full whitespace-normal" disabled={atualizando || save.isPending || invalidPeriod || !inicio || !fim || !pecasValidas} onClick={() => void prepararAtualizacao()}>
          <RefreshCw className="mr-2 h-5 w-5 shrink-0" />{atualizando ? "Buscando apontamentos..." : "Atualizar com apontamentos atuais"}
        </Button>
        <FloatingSelect id="report-precos" label="Preços" value={usarValoresAtuais ? "atuais" : "congelados"} onChange={(event) => setUsarValoresAtuais(event.target.value === "atuais")}>
          <option value="congelados">Manter os do relatório</option>
          <option value="atuais">Usar valores atuais</option>
        </FloatingSelect>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={incluirPecas} onChange={(event) => setIncluirPecas(event.target.checked)} className="h-5 w-5 accent-primary" />Incluir peças lançadas nos apontamentos</label>
      </Section> : null}
      <AlertDialog open={Boolean(comparacao)} onOpenChange={(open) => { if (!open) setComparacao(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Confirmar atualização?</AlertDialogTitle><AlertDialogDescription>Antes → Depois. A prévia será atualizada; para gravar, toque em Atualizar.</AlertDialogDescription></AlertDialogHeader>
          {comparacao ? <dl className="space-y-2 text-sm">
            <div>Dias: {new Set(comparacao.antes.apontamentos_snapshot.map((item) => item.data)).size} → {new Set(comparacao.depois.apontamentos_snapshot.map((item) => item.data)).size}</div>
            <div>Trabalho: {formatMinutes(comparacao.antes.financeiro_snapshot.horasTrabalhadas)} → {formatMinutes(comparacao.depois.financeiro_snapshot.horasTrabalhadas)}</div>
            <div>Viagem: {formatMinutes(comparacao.antes.financeiro_snapshot.horasViagem)} → {formatMinutes(comparacao.depois.financeiro_snapshot.horasViagem)}</div>
            <div>KM: {comparacao.antes.financeiro_snapshot.km} → {comparacao.depois.financeiro_snapshot.km}</div>
            <div className="font-semibold">Total: {formatCurrency(comparacao.antes.total_geral)} → {formatCurrency(comparacao.depois.total_geral)}</div>
          </dl> : null}
          <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => {
            if (!comparacao) return;
            setPreviaAtualizada(comparacao.depois);
            setInicio(comparacao.depois.inicio);
            setFim(comparacao.depois.fim);
            setActivePeriod("custom");
            setPecasSelecionadas(structuredClone(comparacao.depois.pecas_snapshot));
          }}>Confirmar</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={avisoRecebido} onOpenChange={setAvisoRecebido}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Recebimento acima do total</AlertDialogTitle><AlertDialogDescription>Já foram recebidos {formatCurrency(relatorioEmEdicao?.valor_recebido ?? 0)}, acima do novo total de {formatCurrency(totalRelatorio)}. O recebimento será mantido.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => save.mutate(undefined)}>Gravar mesmo assim</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={avisoParcelas} onOpenChange={setAvisoParcelas}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Parcelas não fecham com o total</AlertDialogTitle>
            <AlertDialogDescription>O novo total é {formatCurrency(totalRelatorio)}, mas as parcelas somam {formatCurrency(conferenciaParcelas?.soma ?? 0)}. Ajuste somente as parcelas não pagas ou mantenha o cronograma atual.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-secondary text-secondary-foreground hover:bg-secondary/80" onClick={() => { setAvisoParcelas(false); save.mutate(undefined); }}>Manter parcelas</AlertDialogAction>
            <AlertDialogAction onClick={() => {
              if (!relatorioEmEdicao) return;
              const ajustadas = ajustarParcelasNaoPagas(relatorioEmEdicao.parcelas, totalRelatorio);
              if (!conferirParcelas(totalRelatorio, ajustadas).fecha) {
                toast.error("Não é possível ajustar sem alterar parcelas pagas. Revise os valores manualmente.");
                return;
              }
              setAvisoParcelas(false);
              save.mutate(ajustadas);
            }}>Ajustar não pagas</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {clienteId ? <RecebimentosAvulsosSection clienteId={clienteId === "all" ? undefined : clienteId} inicio={inicio} fim={fim} editable={false} /> : null}
      <Section title="Dados do relatório">
        <FloatingSelect label="Cliente" id="report-client" value={clienteId} disabled={Boolean(relatorioEmEdicao) || modoApontamentos} onChange={(event) => selectCliente(event.target.value)}>
            <option value="">Selecione o cliente</option>
            {!relatorioEmEdicao ? <option value="all">Todos os clientes</option> : null}
            {relatorioEmEdicao && !clientes.some((item) => item.id === clienteId) ? <option value={clienteId}>{relatorioEmEdicao.cliente_nome}</option> : null}
            {clientes.map((cliente) => <option key={cliente.id} value={cliente.id}>{cliente.nome}</option>)}
        </FloatingSelect>
        {!relatorioEmEdicao || usarValoresAtuais ? <FloatingSelect id="report-tabela" label="Valores" value={tabelaEfetiva} onChange={(event) => setTabela(event.target.value === "padrao" ? "padrao" : event.target.value === "cliente" ? "cliente" : "auto")}>
          <option value="auto">Automático (como apontado)</option>
          <option value="padrao">Padrão</option>
          {temTabelaCliente ? <option value="cliente">Especial do cliente</option> : null}
        </FloatingSelect> : null}
        {!modoApontamentos && clienteId !== "all" && clienteId && atendimentos.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Atendimentos recentes</p>
            <div className="divide-y divide-border overflow-hidden rounded-xl border bg-card">
              {atendimentos.map((atendimento) => {
                const selected = inicio === atendimento.inicio && fim === atendimento.fim;
                const period = atendimento.inicio === atendimento.fim
                  ? shortDate(atendimento.inicio)
                  : `${shortDate(atendimento.inicio)} – ${shortDate(atendimento.fim)}`;
                return (
                  <Button
                    key={`${atendimento.inicio}-${atendimento.fim}`}
                    type="button"
                    variant="ghost"
                    className={`h-11 w-full justify-start rounded-none px-3 text-sm font-medium ${selected ? "bg-accent text-accent-foreground" : ""}`}
                    aria-pressed={selected}
                    onClick={() => selectAtendimento(atendimento)}
                  >
                    {period} · {atendimento.dias} {atendimento.dias === 1 ? "dia" : "dias"} · {atendimentoHours(atendimento.minutos)}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-secondary p-1">
          <Button type="button" variant="ghost" size="sm" disabled={modoApontamentos} className={activePeriod === "week" ? "bg-card" : ""} aria-pressed={activePeriod === "week"} onClick={() => shortcut("week")}>Esta semana</Button>
          <Button type="button" variant="ghost" size="sm" disabled={modoApontamentos} className={activePeriod === "lastWeek" ? "bg-card" : ""} aria-pressed={activePeriod === "lastWeek"} onClick={() => shortcut("lastWeek")}>Semana passada</Button>
          <Button type="button" variant="ghost" size="sm" disabled={modoApontamentos} className={activePeriod === "month" ? "bg-card" : ""} aria-pressed={activePeriod === "month"} onClick={() => shortcut("month")}>Este mês</Button>
          <Button type="button" variant="ghost" size="sm" disabled={modoApontamentos} className={activePeriod === "custom" ? "bg-card" : ""} aria-pressed={activePeriod === "custom"} onClick={() => { setActivePeriod("custom"); document.getElementById("report-start")?.focus(); }}>Personalizado</Button>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-[repeat(2,minmax(0,1fr))]">
          <div className="w-full min-w-0 max-w-full"><FloatingInput disabled={modoApontamentos} className="w-full min-w-0 max-w-full appearance-none" id="report-start" label="De" type="date" value={inicio} onChange={(event) => { setInicio(event.target.value); setActivePeriod("custom"); }} /></div>
          <div className="w-full min-w-0 max-w-full"><FloatingInput disabled={modoApontamentos} className="w-full min-w-0 max-w-full appearance-none" id="report-end" label="Até" type="date" value={fim} onChange={(event) => { setFim(event.target.value); setActivePeriod("custom"); }} /></div>
        </div>
        {invalidPeriod && <p className="text-sm font-medium text-destructive">A data “De” deve ser anterior ou igual à data “Até”.</p>}
        <p className="text-xs text-muted-foreground">{filtrados.length} apontamento(s) · {formatMinutes(totais.trabalho)} trabalho · {formatMinutes(totais.viagem)} viagem · {totais.km} km</p>
        {!relatorioEmEdicao && clienteId && apontamentosCandidatos.length > 0 ? <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setIdsSelecionados(new Set(apontamentosCandidatos.map((item) => item.id)))}>Marcar todos</Button>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setIdsSelecionados(new Set())}>Desmarcar</Button>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card px-3">
            {apontamentosCandidatos.map((apontamento) => {
              const total = calcularTotais(apontamento);
              const marcado = idsSelecionados.has(apontamento.id);
              const vinculo = vinculosRelatorios.get(apontamento.id);
              return <li key={apontamento.id}>
                <label className="flex min-h-16 cursor-pointer items-center gap-3 py-3">
                  <input type="checkbox" checked={marcado} onChange={() => setIdsSelecionados((atual) => {
                    const proximo = new Set(atual);
                    if (proximo.has(apontamento.id)) proximo.delete(apontamento.id);
                    else proximo.add(apontamento.id);
                    return proximo;
                  })} className="h-5 w-5 shrink-0 accent-primary" aria-label={`${marcado ? "Desmarcar" : "Marcar"} apontamento de ${formatDateBR(apontamento.data)}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{formatDateBR(apontamento.data)}</span>
                    {apontamento.cliente_final ? <span className="block text-xs text-muted-foreground">→ {apontamento.cliente_final}</span> : null}
                    {apontamento.diaria_tipo !== "nenhuma" ? <span className="block text-xs text-muted-foreground">{textoDiariaComValor(apontamento, valoresDisponiveis, { tabela: tabelaEfetiva })}</span> : null}
                    {textoDespesasUsd(apontamento) ? <span className="block text-xs text-muted-foreground">{textoDespesasUsd(apontamento)}</span> : null}
                    <span className="block text-xs text-muted-foreground">{apontamento.trabalho_inicio && apontamento.trabalho_fim ? `${normalizeTime(apontamento.trabalho_inicio)} – ${normalizeTime(apontamento.trabalho_fim)}` : "Sem horário"} · {formatMinutes(total.trabalho)} · {total.km} km</span>
                    {vinculo ? <span className="mt-1 block text-xs font-medium text-primary">No relatório {vinculo.numero_relatorio}</span> : null}
                  </span>
                </label>
              </li>;
            })}
          </ul>
        </div> : null}
        {relatorioEmEdicao ? <ul className="divide-y divide-border">
          {filtrados.map((snapshot) => {
            const atual = apontamentos.find((item) => item.id === snapshot.id);
            if (!atual) return <li key={snapshot.id} className="min-h-11 py-3 text-xs text-muted-foreground">{formatDateBR(snapshot.data)} · Apontamento indisponível</li>;
            const total = calcularTotais(atual);
            return <li key={snapshot.id}><Link to="/apontamento/$id" params={{ id: atual.id }} search={{ retorno: relatorioEmEdicao.id }} className="flex min-h-11 items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{formatDateBR(atual.data)} {apontamentoAlterado(snapshot, atual) ? <span className="ml-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground">alterado</span> : null}</p>
                {(atual.cliente_final ?? snapshot.cliente_final) ? <p className="text-xs text-muted-foreground">→ {atual.cliente_final ?? snapshot.cliente_final}</p> : null}
                {atual.diaria_tipo !== "nenhuma" ? <p className="text-xs text-muted-foreground">{textoDiariaComValor(atual, valoresDisponiveis, { tabela: tabelaEfetiva })}</p> : null}
                {textoDespesasUsd(atual) ? <p className="text-xs text-muted-foreground">{textoDespesasUsd(atual)}</p> : null}
                <p className="text-xs text-muted-foreground">{atual.trabalho_inicio && atual.trabalho_fim ? `${normalizeTime(atual.trabalho_inicio)} – ${normalizeTime(atual.trabalho_fim)}` : "Sem horário de trabalho"} · {formatMinutes(total.trabalho)} trabalho · {formatMinutes(total.viagem)} viagem · {total.km} km</p>
              </div><ChevronRight aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
            </Link></li>;
          })}
        </ul> : null}
      </Section>
      {temValorDolar ? <Section title="Cotação do dólar" hint="obrigatória">
        <div className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          <FloatingInput id="cotacao-usd" label="US$ 1 = R$" inputMode="decimal" value={cotacaoUsd} onChange={(event) => { if (/^\d*[,.]?\d{0,4}$/.test(event.target.value)) setCotacaoUsd(event.target.value); }} />
          <FloatingInput id="cotacao-data" label="Data da cotação" type="date" value={cotacaoData} onChange={(event) => setCotacaoData(event.target.value)} />
        </div>
        {!cotacaoValida ? <p className="text-sm font-medium text-destructive">Informe uma cotação maior que zero e sua data para salvar ou gerar o PDF.</p> : null}
        <div className="space-y-2 rounded-xl bg-secondary p-3">
          <p className="text-sm font-semibold">{despesasUsd.length > 0 ? "VALORES EM DÓLAR" : "DIÁRIAS EM DÓLAR"}</p>
          {diariasUsd.length > 0 ? <p className="text-xs text-muted-foreground">Dias: {resumoDiarias.dias} ({resumoDiarias.quantidadeDias} {resumoDiarias.quantidadeDias === 1 ? "dia" : "dias"})</p> : null}
          {resumoDiarias.grupos.map((grupo) => <div key={grupo.valorUsd} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm tabular-nums">
            <span className="min-w-0">{grupo.quantidade} × {formatUsd(grupo.valorUsd)}</span><span>= {formatUsd(grupo.subtotalUsd)}</span>
          </div>)}
          {despesasUsd.length > 0 ? <>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm tabular-nums">
              <span className="min-w-0 break-words">Despesas ({resumoDiarias.descricaoDespesas || "pedágio e outras"})</span><span>= {formatUsd(resumoDiarias.despesasUsd)}</span>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-sm font-medium tabular-nums"><span>Subtotal</span><span>= {formatUsd(resumoDiarias.subtotalUsd)}</span></div>
          </> : null}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 text-xs tabular-nums">
            <span className="min-w-0">Cotação {cotacaoData ? formatDateBR(cotacaoData) : "não informada"}</span><span>× R$ {formatCotacaoUsd(cotacaoUsdNumero ?? 0)}</span>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border pt-2 text-sm font-bold tabular-nums">
            <span className="min-w-0">Total em reais</span><span>= {formatCurrency(resumoDiarias.totalBrl)}</span>
          </div>
        </div>
      </Section> : null}
      {clienteId === "all" ? (
        <Section title="Resumo por cliente" hint={`${porCliente.length} cliente(s)`}>
          {porCliente.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum apontamento no período.</p> : <ul className="divide-y divide-border">{porCliente.map(({ cliente, items, financeiro, totalParts }) => <li key={cliente.id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{cliente.nome}</p><p className="text-xs text-muted-foreground">{items.length} apontamento(s){totalParts > 0 ? ` · Peças ${formatCurrency(totalParts)}` : ""}</p></div><p className="shrink-0 font-semibold tabular-nums">{formatCurrency(financeiro.totalGeral + totalParts)}</p></li>)}</ul>}
          <p className="text-xs text-muted-foreground">Selecione um cliente específico para salvar ou gerar o PDF.</p>
        </Section>
      ) : null}
      {clienteId !== "all" ? <Section title="Peças utilizadas" hint={totalPecas > 0 ? formatCurrency(totalPecas) : ""}>
        {pecasDosApontamentos.length > 0 ? <div className="rounded-lg bg-secondary p-3"><p className="text-xs font-semibold text-muted-foreground">VINCULADAS AOS APONTAMENTOS</p>{pecasDosApontamentos.map((part) => <div key={part.id} className="mt-2 flex justify-between gap-3 text-sm"><span className="truncate">{part.descricao} · {part.quantidade} {part.unidade}</span><span className="shrink-0 tabular-nums">{formatCurrency(part.preco * part.quantidade)}</span></div>)}</div> : null}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
          <select value={pecaId} onChange={(event) => setPecaId(event.target.value)} className="ios-field h-12 min-w-0 border px-3" aria-label="Selecionar peça">
            <option value="">Selecione uma peça</option>
            {pecas.map((peca) => <option key={peca.id} value={peca.id}>{peca.descricao} · {formatCurrency(peca.preco)}</option>)}
          </select>
          {pecaId ? <Button type="button" size="icon" variant="outline" className="h-12 w-12 rounded-xl" aria-label="Limpar peça selecionada" title="Limpar seleção" onClick={() => setPecaId("")}><X className="h-5 w-5" /></Button> : null}
          <Button type="button" size="icon" className="h-12 w-12 rounded-xl" aria-label="Adicionar peça" title="Adicionar peça" disabled={!pecaId} onClick={() => addPeca(pecaId)}><PackagePlus className="h-5 w-5" /></Button>
        </div>
        {pecasSelecionadas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma peça adicionada a este relatório.</p>
        ) : (
          <ul className="divide-y divide-border">
            {pecasSelecionadas.map((peca) => (
              <li key={peca.id} className="grid grid-cols-[minmax(0,1fr)_5rem_2.5rem] items-center gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-2">{peca.foto_data_url ? <ArquivoImagem refValue={peca.foto_data_url} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : null}<div className="min-w-0"><p className="truncate text-sm font-medium">{peca.descricao}</p><p className="text-xs text-muted-foreground">{formatCurrency(peca.preco)} por {peca.unidade} · {formatCurrency(peca.preco * (peca.quantidade === "" ? 0 : peca.quantidade))}</p></div></div>
                <Input
                  type="text"
                  inputMode="decimal"
                  value={peca.quantidade}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => {
                    const value = event.target.value.replace(",", ".");
                    if (value === "") setPecaQuantidade(peca.id, "");
                    else if (/^\d*\.?\d*$/.test(value)) setPecaQuantidade(peca.id, Number(value));
                  }}
                  className="h-10 rounded-lg text-right tabular-nums"
                  aria-label={`Quantidade de ${peca.descricao}`}
                />
                <Button type="button" variant="ghost" size="icon" className="h-10 w-10 rounded-full text-destructive" aria-label={`Remover ${peca.descricao}`} onClick={() => setPecasSelecionadas((current) => current.filter((item) => item.id !== peca.id))}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </Section> : null}
      <Section title="Detalhamento financeiro">
        <dl className="text-sm">
          <ValueRow label={`Horas trabalhadas · ${formatDecimalHours(financeiros.horasTrabalhadas)} h × valores vigentes`} value={financeiros.valorTrabalho} />
          <ValueRow label={`Horas de viagem · ${formatDecimalHours(financeiros.horasViagem)} h × valores vigentes`} value={financeiros.valorViagem} />
          <ValueRow label={`KM · ${financeiros.km} × valores vigentes`} value={financeiros.valorKm} />
          <ValueRow label={`Diárias · ${financeiros.diariasInteiras + financeiros.meiasDiarias} almoço(s), ${financeiros.diariasInteiras + (financeiros.jantasAvulsas ?? 0)} janta(s)${(financeiros.diariasIndependentes ?? 0) > 0 ? `, ${financeiros.diariasIndependentes} Diária(s)` : ""}`} value={financeiros.valorDiarias} />
          <ValueRow label="Pedágios" value={financeiros.pedagios} />
          <ValueRow label="Outras despesas" value={financeiros.outrasDespesas} />
          {totalPecas > 0 ? <ValueRow label={`Peças utilizadas · ${pecasCombinadas.length} item(ns)`} value={totalPecas} /> : null}
          {totalDespesasSalvas > 0 ? <ValueRow label="Despesas adicionais" value={totalDespesasSalvas} /> : null}
          {descontoSalvo > 0 ? <ValueRow label="Desconto" value={-descontoSalvo} /> : null}
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-4 text-base font-bold">
            <dt>TOTAL GERAL</dt><dd className="tabular-nums text-primary">{formatCurrency(totalRelatorio)}</dd>
          </div>
        </dl>
      </Section>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-14 rounded-xl text-base font-semibold" disabled={!clienteId || clienteId === "all" || !inicio || !fim || invalidPeriod || (filtrados.length === 0 && !relatorioEmEdicao) || !pecasValidas || !cotacaoValida || save.isPending} onClick={() => {
          if (conferenciaParcelas && !conferenciaParcelas.fecha) setAvisoParcelas(true);
          else if ((relatorioEmEdicao?.valor_recebido ?? 0) > totalRelatorio) setAvisoRecebido(true);
          else save.mutate(undefined);
        }}>
          <Save className="mr-2 h-5 w-5" /> {save.isPending ? "Salvando..." : relatorioEmEdicao ? "Atualizar" : "Salvar relatório"}
        </Button>
        <Button className="h-14 rounded-xl text-base font-semibold" disabled={!clienteId || clienteId === "all" || !inicio || !fim || invalidPeriod || !cotacaoValida || generating} onClick={() => void generate()}>
          <FileText className="mr-2 h-5 w-5" /> {generating ? "Gerando..." : "Gerar PDF"}
        </Button>
      </div>
    </PageShell>
  );
}

function ValueRow({ label, value }: { label: string; value: number }) {
  return <div className="flex min-h-10 items-center justify-between gap-3 py-2 first:pt-0"><dt className="text-muted-foreground">{label}</dt><dd className="shrink-0 font-semibold tabular-nums">{formatCurrency(value)}</dd></div>;
}
