import { confirmarAlerta } from "@/lib/alertas";
import { ArquivoImagem, ArquivoComprovante } from "@/components/ArquivoImagem";
import { RecebimentosAvulsosSection } from "@/components/RecebimentosAvulsos";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, ChevronDown, CircleAlert, CircleCheck, Clock3, Download, Eye, EyeOff, FilePenLine, FileText, HandCoins, History, ImagePlus, MessageSquareText, Paperclip, Plus, ReceiptText, Search, Send, SlidersHorizontal, Trash2, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { PageShell, Section } from "@/components/PageShell";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { fetchApontamentos, formatDateBR, normalizeSearchText } from "@/lib/apontamentos";
import { arredondarCentavos, centavos, formatCurrency } from "@/lib/financeiro";
import { isDecimalBRInput, parseDecimalBR } from "@/lib/decimal-br";
import { salvarArquivo } from "@/lib/arquivos";
import { ParcelamentoEditor, parcelasDoEstado, type ParcelamentoState } from "@/components/ParcelamentoEditor";
import { localTodayISO, recebimentosDoRelatorio, relatorioComParcelas, somaParcelas, vencimentoInfo } from "@/lib/parcelas";
import { deleteRelatorioOffline, saveRelatorioOffline } from "@/lib/offline";
import { generateClientReport, generatePaymentReceipt } from "@/lib/pdf-report";
import { alertaApontamentosRelatorio, fetchRelatoriosComApontamentos, etapaRelatorio, fetchRelatoriosSalvos, fetchRelatorioSalvo, formasPagamento, statusPagamento, statusRelatorioOptions, type AnexoDespesa, type DespesaRelatorio, type EtapaRelatorio, type FormaPagamento, type PagamentoStatus, type RelatorioSalvo, type RelatorioResumo, type StatusRelatorio } from "@/lib/relatorios";
import { listarVersoesRelatorio, restaurarRegistro, type RegistroVersao } from "@/lib/versoes";

type DespesaEditavel = Omit<DespesaRelatorio, "valor"> & { valor: string; anexos: AnexoDespesa[] };

const MAX_PDF_SIZE = 5 * 1024 * 1024;
const STATUS_FILTER_STORAGE_KEY = "cp-technic-relatorios-status";
const AVULSOS_FILTER_STORAGE_KEY = "cp-technic-relatorios-avulsos";
const STATUS_RELATORIO_ORDER: Record<StatusRelatorio, number> = {
  orcamento_nao_confirmado: 3,
  pendente: 0,
  aguardando_pagamento: 1,
  concluido: 2,
};

const ETAPA_APARENCIA: Record<EtapaRelatorio, { faixa: string; etiqueta: string; contador: string; Icon: LucideIcon }> = {
  orcamento: { faixa: "bg-muted-foreground/40", etiqueta: "bg-muted text-muted-foreground", contador: "border-border bg-muted text-muted-foreground", Icon: FileText },
  enviar: { faixa: "bg-warning", etiqueta: "bg-warning/15 text-warning-foreground", contador: "border-warning/25 bg-warning/10 text-warning-foreground", Icon: Send },
  aguardando: { faixa: "bg-info", etiqueta: "bg-info/15 text-info", contador: "border-info/25 bg-info/10 text-info", Icon: Clock3 },
  atrasado: { faixa: "bg-destructive", etiqueta: "bg-destructive/15 text-destructive", contador: "border-destructive/25 bg-destructive/10 text-destructive", Icon: CircleAlert },
  pago: { faixa: "bg-success", etiqueta: "bg-success/15 text-success", contador: "border-success/25 bg-success/10 text-success", Icon: CircleCheck },
};
const ETAPAS_CONTADOR = ["enviar", "aguardando", "atrasado", "pago"] as const;
type EtapaContador = typeof ETAPAS_CONTADOR[number];
const ETAPA_CONTADOR_ROTULO: Record<EtapaContador, string> = { enviar: "A enviar", aguardando: "Aguardando", atrasado: "Atrasado", pago: "Pago" };

const FILTROS_VENCIMENTO = [
  { id: "todos", label: "Todos" },
  { id: "atrasado", label: "Atrasados" },
  { id: "hoje", label: "Hoje" },
  { id: "7", label: "7 dias" },
  { id: "30", label: "30 dias" },
  { id: "pago", label: "Pagos" },
] as const;
type FiltroVencimento = typeof FILTROS_VENCIMENTO[number]["id"];

const attachmentContent = (anexo: AnexoDespesa) => typeof anexo === "string" ? anexo : anexo.conteudo;
const attachmentIsPdf = (anexo: AnexoDespesa) => typeof anexo !== "string" && anexo.tipo === "pdf";


const tiposDespesa = [
  { value: "pedagio", label: "Pedágio" },
  { value: "hotel", label: "Hotel" },
  { value: "estacionamento", label: "Estacionamento" },
  { value: "bagagem", label: "Excesso de bagagem" },
  { value: "diversos", label: "Outros (descreva)" },
] as const;
const tiposLegados = { alimentacao: "Alimentação", combustivel: "Combustível" } as const;
type TipoDespesa = typeof tiposDespesa[number]["value"] | keyof typeof tiposLegados;

export const Route = createFileRoute("/_authenticated/relatorios-salvos")({
  validateSearch: (search: Record<string, unknown>): { status?: PagamentoStatus | "aberto" | "recebido"; periodo?: string; financeiro?: boolean; abrir?: string; vencimento?: FiltroVencimento; naoConfirmados?: boolean } => {
    const value = search["status"];
    const periodo = typeof search["periodo"] === "string" && /^\d{4}(?:-\d{2})?$/.test(search["periodo"])
      ? search["periodo"]
      : undefined;
    const status = value === "aberto" || value === "recebido" || value === "pendente" || value === "parcial" || value === "pago"
      ? value
      : undefined;
    return {
      ...(status ? { status } : {}),
      ...(periodo ? { periodo } : {}),
      ...(search["financeiro"] === true ? { financeiro: true } : {}),
      ...(search["naoConfirmados"] === true ? { naoConfirmados: true } : {}),
      ...(typeof search["abrir"] === "string" ? { abrir: search["abrir"] } : {}),
      ...(typeof search["vencimento"] === "string" && FILTROS_VENCIMENTO.some((f) => f.id === search["vencimento"]) ? { vencimento: search["vencimento"] as FiltroVencimento } : {}),
    };
  },
  head: () => ({ meta: [
    { title: "Relatórios salvos — CP TECHNIC Horas" },
    { name: "description", content: "Consulte relatórios finais salvos por cliente, com peças e valores congelados." },
    { property: "og:title", content: "Relatórios salvos — CP TECHNIC Horas" },
    { property: "og:description", content: "Histórico privado de relatórios finais por cliente." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: RelatoriosSalvos,
});

function RelatoriosSalvos() {
  const search = Route.useSearch();
  const [busca, setBusca] = useState("");
  const [periodo, setPeriodo] = useState<"ultimos" | "30" | "60" | "todos">(search.periodo ? "todos" : "ultimos");
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [status, setStatus] = useState<"todos" | "aberto" | "recebido" | PagamentoStatus>(search.status ?? "todos");
  const [statusRelatorio, setStatusRelatorio] = useState<"todos" | "ativos" | StatusRelatorio>(search.financeiro ? "todos" : "ativos");
  const [recebimento, setRecebimento] = useState<RelatorioSalvo | null>(null);
  const [valorRecebido, setValorRecebido] = useState("");
  const [dataRecebimento, setDataRecebimento] = useState("");
  const [formaPagamento, setFormaPagamento] = useState<FormaPagamento>("pix");
  const [relatorioObservacao, setRelatorioObservacao] = useState<RelatorioSalvo | null>(null);
  const [observacao, setObservacao] = useState("");
  const [desconto, setDesconto] = useState("");
  const [despesas, setDespesas] = useState<DespesaEditavel[]>([]);
  const [anexoAberto, setAnexoAberto] = useState<string | null>(null);
  const [parcelamento, setParcelamento] = useState<ParcelamentoState>({ parcelar: false, quantidade: 2, primeiro: "", parcelas: [], dataPrevista: "" });
  const [filtroVencimento, setFiltroVencimento] = useState<FiltroVencimento>(search.vencimento ?? "todos");
  const [mostrarAvulsos, setMostrarAvulsos] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [etapaFiltro, setEtapaFiltro] = useState<EtapaContador | null>(null);
  const [expandidoId, setExpandidoId] = useState<string | null>(null);
  const [versoesRelatorio, setVersoesRelatorio] = useState<RelatorioResumo | null>(null);
  const [versaoRestaurar, setVersaoRestaurar] = useState<RegistroVersao | null>(null);
  const [gerandoVersaoId, setGerandoVersaoId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const apontamentosQuery = useQuery({ queryKey: ["apontamentos"], queryFn: fetchApontamentos, networkMode: "always" });
  const vinculosQuery = useQuery({ queryKey: ["relatorios-apontamentos"], queryFn: fetchRelatoriosComApontamentos, networkMode: "always" });
  const alertas = useMemo(() => {
    if (!apontamentosQuery.isSuccess || !vinculosQuery.isSuccess) return new Map();
    return new Map(vinculosQuery.data.map(r => [r.id, alertaApontamentosRelatorio({ ...r, apontamentos_snapshot: r.apontamentos_snapshot as RelatorioSalvo["apontamentos_snapshot"] }, apontamentosQuery.data)]));
  }, [apontamentosQuery.data, apontamentosQuery.isSuccess, vinculosQuery.data, vinculosQuery.isSuccess]);
  const manterRelatorio = useMutation({
    mutationFn: async ({ id, assinatura }: { id: string; assinatura: string }) => {
      const salvo = await fetchRelatorioSalvo(id);
      return saveRelatorioOffline({ ...salvo, alertas_confirmados: confirmarAlerta(salvo.alertas_confirmados, assinatura) });
    },
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] }); void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] }); },
    onError: () => toast.error("Não foi possível guardar a confirmação"),
  });
  const { data: relatorios = [], isLoading } = useQuery({ queryKey: ["relatorios-salvos"], queryFn: fetchRelatoriosSalvos });
  const versoesQuery = useQuery({
    queryKey: ["versoes-relatorio", versoesRelatorio?.id],
    queryFn: () => listarVersoesRelatorio(versoesRelatorio!.id),
    enabled: Boolean(versoesRelatorio),
    networkMode: "always",
    retry: false,
  });
  const restaurarVersao = useMutation({
    mutationFn: restaurarRegistro,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] }),
        queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] }),
        queryClient.invalidateQueries({ queryKey: ["versoes-relatorio"] }),
      ]);
      setVersaoRestaurar(null);
      setVersoesRelatorio(null);
      toast.success("Versão restaurada; o estado anterior também foi guardado");
    },
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível restaurar a versão"),
  });

  useEffect(() => {
    if (search.status) {
      window.localStorage.setItem(STATUS_FILTER_STORAGE_KEY, search.status);
      return;
    }
    const savedStatus = window.localStorage.getItem(STATUS_FILTER_STORAGE_KEY);
    if (savedStatus === "todos" || savedStatus === "aberto" || savedStatus === "recebido" || savedStatus === "pendente" || savedStatus === "parcial" || savedStatus === "pago") {
      setStatus(savedStatus);
    }
  }, [search.status]);

  useEffect(() => {
    setMostrarAvulsos(window.localStorage.getItem(AVULSOS_FILTER_STORAGE_KEY) === "1");
  }, []);

  const toggleAvulsos = () => {
    setMostrarAvulsos((atual) => {
      const proximo = !atual;
      window.localStorage.setItem(AVULSOS_FILTER_STORAGE_KEY, proximo ? "1" : "0");
      return proximo;
    });
  };

  const selectStatus = (value: "todos" | "aberto" | "recebido" | PagamentoStatus) => {
    setStatus(value);
    window.localStorage.setItem(STATUS_FILTER_STORAGE_KEY, value);
  };

  const clearFilters = () => {
    setBusca("");
    setPeriodo("ultimos");
    selectStatus("todos");
    setStatusRelatorio("ativos");
    setEtapaFiltro(null);
  };

  const relatoriosFiltrados = useMemo(() => {
    const term = normalizeSearchText(busca);
    const agora = new Date();
    const limiteDias = periodo === "30" ? 30 : periodo === "60" ? 60 : null;
    return relatorios.filter((item) => {
      if (term && !normalizeSearchText(item.cliente_nome).includes(term)) return false;
      const naoConfirmado = item.status_relatorio === "orcamento_nao_confirmado";
      if (Boolean(search.naoConfirmados) !== naoConfirmado) return false;
      if (search.naoConfirmados) return true;
      if (statusRelatorio === "ativos" && item.status_relatorio === "concluido") return false;
      if (statusRelatorio !== "todos" && statusRelatorio !== "ativos" && item.status_relatorio !== statusRelatorio) return false;
      if (status === "aberto" && item.pagamento_status === "pago") return false;
      if (status === "recebido" && item.valor_recebido <= 0) return false;
      if (status !== "todos" && status !== "aberto" && status !== "recebido" && item.pagamento_status !== status) return false;
      if (filtroVencimento !== "todos") {
        const recs = recebimentosDoRelatorio(item);
        const ok = recs.some((r) => filtroVencimento === "pago" ? r.info.tipo === "pago"
          : filtroVencimento === "atrasado" ? r.info.tipo === "atrasado"
          : filtroVencimento === "hoje" ? r.info.tipo === "hoje"
          : r.info.tipo !== "pago" && r.info.tipo !== "atrasado" && r.info.dias <= Number(filtroVencimento));
        if (!ok) return false;
      }
      if (search.periodo) {
        const dataPeriodo = status === "recebido" ? item.data_recebimento : item.fim;
        if (!dataPeriodo?.startsWith(search.periodo)) return false;
      }
      if (limiteDias == null) return true;
      const limite = new Date(agora);
      limite.setDate(limite.getDate() - limiteDias);
      return new Date(item.created_at) >= limite;
    });
  }, [busca, periodo, relatorios, search.naoConfirmados, search.periodo, status, statusRelatorio, filtroVencimento]);

  const hoje = localTodayISO();
  const relatoriosComEtapa = useMemo(() => relatoriosFiltrados.map((item) => ({ item, etapa: etapaRelatorio(item, hoje) })), [relatoriosFiltrados, hoje]);
  const contadores = useMemo(() => {
    const resultado: Record<EtapaContador, { quantidade: number; total: number }> = {
      enviar: { quantidade: 0, total: 0 }, aguardando: { quantidade: 0, total: 0 },
      atrasado: { quantidade: 0, total: 0 }, pago: { quantidade: 0, total: 0 },
    };
    for (const { item, etapa } of relatoriosComEtapa) {
      if (etapa.etapa === "orcamento") continue;
      resultado[etapa.etapa].quantidade += 1;
      resultado[etapa.etapa].total += etapa.etapa === "enviar" || etapa.etapa === "pago" ? item.total_geral : etapa.faltaReceber;
    }
    return resultado;
  }, [relatoriosComEtapa]);
  const relatoriosVisiveis = useMemo(() => relatoriosComEtapa
    .filter(({ etapa }) => !etapaFiltro || etapa.etapa === etapaFiltro)
    .sort((a, b) => {
      const atrasoDifference = Number(b.etapa.etapa === "atrasado") - Number(a.etapa.etapa === "atrasado");
      if (atrasoDifference !== 0) return atrasoDifference;
      const statusDifference = STATUS_RELATORIO_ORDER[a.item.status_relatorio] - STATUS_RELATORIO_ORDER[b.item.status_relatorio];
      if (statusDifference !== 0) return statusDifference;
      return new Date(b.item.created_at).getTime() - new Date(a.item.created_at).getTime();
    })
    .slice(0, periodo === "ultimos" ? 12 : undefined), [relatoriosComEtapa, etapaFiltro, periodo]);

  useEffect(() => {
    if (!search.abrir) return;
    const alvo = relatorios.find((item) => item.id === search.abrir);
    if (alvo) openRecebimento(alvo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.abrir, relatorios.length]);

  const filtros = [
    { id: "ultimos", label: "Últimos" },
    { id: "30", label: "30 dias" },
    { id: "60", label: "60 dias" },
    { id: "todos", label: "Todos" },
  ] as const;

  const remove = useMutation({
    mutationFn: deleteRelatorioOffline,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] });
      toast.success(result.queued ? "Exclusão salva no aparelho" : "Relatório excluído");
    },
    onError: () => toast.error("Não foi possível excluir o relatório"),
  });

  const generate = async (summary: RelatorioResumo) => {
    setGeneratingId(summary.id);
    try {
      const item = await fetchRelatorioSalvo(summary.id);
      await generateClientReport(
        item.cliente_snapshot,
        item.apontamentos_snapshot,
        item.valores_snapshot,
        item.pecas_snapshot,
        item.inicio,
        item.fim,
        item.financeiro_snapshot,
        item.observacao_relatorio,
        item.despesas_snapshot,
        item.numero_relatorio,
        item.desconto,
        { cotacaoUsd: item.cotacao_usd ?? null, cotacaoData: item.cotacao_data ?? null },
      );
    } catch (error) {
      toast.error(error instanceof Error ? `Não foi possível gerar o PDF: ${error.message}` : "Não foi possível gerar o PDF");
    } finally {
      setGeneratingId(null);
    }
  };

  const generateVersao = async (versao: RegistroVersao) => {
    setGerandoVersaoId(versao.id);
    try {
      const item = versao.dados as unknown as RelatorioSalvo;
      await generateClientReport(
        item.cliente_snapshot,
        item.apontamentos_snapshot,
        item.valores_snapshot,
        item.pecas_snapshot,
        item.inicio,
        item.fim,
        item.financeiro_snapshot,
        item.observacao_relatorio ?? "",
        item.despesas_snapshot ?? [],
        item.numero_relatorio,
        item.desconto ?? 0,
        { cotacaoUsd: item.cotacao_usd ?? null, cotacaoData: item.cotacao_data ?? null },
        "VERSÃO ANTERIOR",
      );
    } catch (error) {
      toast.error(error instanceof Error ? `Não foi possível gerar o PDF: ${error.message}` : "Não foi possível gerar o PDF");
    } finally { setGerandoVersaoId(null); }
  };

  const openRecebimento = async (summary: RelatorioResumo) => {
    try {
    const item = await fetchRelatorioSalvo(summary.id);
    setRecebimento(item);
    setValorRecebido(String(item.valor_recebido > 0 ? item.valor_recebido : item.total_geral).replace(".", ","));
    const today = new Date();
    const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    setDataRecebimento(item.data_recebimento ?? localToday);
    setFormaPagamento(item.forma_pagamento ?? "pix");
    } catch { toast.error("Não foi possível abrir o relatório"); }
  };

  const saveRecebimento = useMutation({
    mutationFn: async () => {
      if (!recebimento) throw new Error("Relatório não encontrado.");
      const value = Number(valorRecebido.replace(",", "."));
      if (!Number.isFinite(value) || value <= 0) throw new Error("Informe um valor recebido maior que zero.");
      if (!dataRecebimento) throw new Error("Informe a data do recebimento.");
      return saveRelatorioOffline({
        ...recebimento,
        valor_recebido: value,
        data_recebimento: dataRecebimento,
        forma_pagamento: formaPagamento,
        pagamento_status: statusPagamento(recebimento.total_geral, value),
      });
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] });
      setRecebimento(null);
      toast.success(result.queued ? "Recebimento salvo no aparelho" : "Recebimento registrado");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível registrar o recebimento"),
  });

  const pagarParcela = useMutation({
    mutationFn: async ({ parcelaId, pago }: { parcelaId: string; pago: boolean }) => {
      if (!recebimento) throw new Error("Relatório não encontrado.");
      if (pago && !dataRecebimento) throw new Error("Informe a data do pagamento.");
      const parcelas = recebimento.parcelas.map((p) => p.id === parcelaId
        ? { ...p, pago_em: pago ? dataRecebimento : null, forma_pagamento: pago ? formaPagamento : null }
        : p);
      const atualizado = relatorioComParcelas(recebimento, parcelas);
      const result = await saveRelatorioOffline(atualizado);
      setRecebimento(atualizado);
      return result;
    },
    onSuccess: (result, vars) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] });
      toast.success(result.queued ? "Parcela salva no aparelho" : vars.pago ? "Parcela marcada como paga" : "Pagamento desfeito");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível salvar a parcela"),
  });

  const saveStatusRelatorio = useMutation({
    mutationFn: async ({ item, value }: { item: RelatorioResumo; value: StatusRelatorio }) =>
      saveRelatorioOffline({ ...await fetchRelatorioSalvo(item.id), status_relatorio: value }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] });
      toast.success(result.queued ? "Status salvo no aparelho" : "Status atualizado");
    },
    onError: () => toast.error("Não foi possível atualizar o status"),
  });

  const openObservacao = async (summary: RelatorioResumo) => {
    try {
    const item = await fetchRelatorioSalvo(summary.id);
    setRelatorioObservacao(item);
    setObservacao(item.observacao_relatorio ?? "");
    setParcelamento({
      parcelar: item.parcelas.length > 0,
      quantidade: item.parcelas[0]?.total ?? 2,
      primeiro: item.parcelas[0]?.vencimento ?? "",
      parcelas: item.parcelas.map((p) => ({ ...p, valor: p.valor.toFixed(2).replace(".", ",") })),
      dataPrevista: item.data_pagamento_prevista ?? "",
    });
    setDesconto(item.desconto > 0 ? String(item.desconto).replace(".", ",") : "");
    setDespesas((item.despesas_snapshot ?? []).map((despesa) => ({
      ...despesa,
      tipo: despesa.tipo ?? "diversos",
      data: despesa.data ?? item.fim,
      anexos: despesa.anexos ?? [],
      valor: String(despesa.valor).replace(".", ","),
    })));
    } catch { toast.error("Não foi possível abrir o relatório"); }
  };

  const addExpensePhotos = async (despesaId: string, files: FileList | null, replaceIndex?: number) => {
    if (!files?.length) return;
    try {
      const photos = await Promise.all(Array.from(files).map((file) => salvarArquivo(file, "comprovantes")));
      setDespesas((current) => current.map((despesa) => {
        if (despesa.id !== despesaId) return despesa;
        if (replaceIndex == null) return { ...despesa, anexos: [...despesa.anexos, ...photos] };
        const anexos = [...despesa.anexos];
        const replacement = photos[0];
        if (replacement) anexos[replaceIndex] = replacement;
        return { ...despesa, anexos };
      }));
    } catch {
      toast.error("Não foi possível usar essa foto");
    }
  };

  const addExpensePdfs = async (despesaId: string, files: FileList | null, replaceIndex?: number) => {
    if (!files?.length) return;
    const selected = Array.from(files);
    if (selected.some((file) => file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf"))) {
      toast.error("Escolha somente arquivos PDF");
      return;
    }
    if (selected.some((file) => file.size > MAX_PDF_SIZE)) {
      toast.error("Cada PDF pode ter no máximo 5 MB");
      return;
    }
    try {
      const pdfs = await Promise.all(selected.map(async (file): Promise<AnexoDespesa> => ({
        tipo: "pdf",
        nome: file.name,
        conteudo: await salvarArquivo(file, "comprovantes"),
      })));
      setDespesas((current) => current.map((despesa) => {
        if (despesa.id !== despesaId) return despesa;
        if (replaceIndex == null) return { ...despesa, anexos: [...despesa.anexos, ...pdfs] };
        const anexos = [...despesa.anexos];
        const replacement = pdfs[0];
        if (replacement) anexos[replaceIndex] = replacement;
        return { ...despesa, anexos };
      }));
    } catch {
      toast.error("Não foi possível usar esse PDF");
    }
  };

  const saveObservacao = useMutation({
    mutationFn: async () => {
      if (!relatorioObservacao) throw new Error("Relatório não encontrado.");
      const despesasValidas = despesas.map((despesa) => ({
        id: despesa.id,
        tipo: despesa.tipo ?? "diversos" as const,
        descricao: despesa.descricao.trim(),
        data: despesa.data || relatorioObservacao.fim,
        valor: parseDecimalBR(despesa.valor) ?? 0,
        anexos: despesa.anexos,
      }));
      if (despesasValidas.some((despesa) => !despesa.descricao || !Number.isFinite(despesa.valor) || despesa.valor <= 0)) {
        throw new Error("Preencha a descrição e um valor maior que zero em cada despesa.");
      }
      const totalDespesas = arredondarCentavos(despesasValidas.reduce((total, despesa) => total + despesa.valor, 0));
      const subtotal = relatorioObservacao.total_servicos + relatorioObservacao.total_pecas + totalDespesas;
      const descontoNumerico = parseDecimalBR(desconto) ?? 0;
      if (!Number.isFinite(descontoNumerico) || descontoNumerico < 0) throw new Error("Informe um desconto válido.");
      if (descontoNumerico > subtotal) throw new Error("O desconto não pode ser maior que o total do relatório.");
      const totalGeral = arredondarCentavos(subtotal - descontoNumerico);
      const parcelas = parcelamento.parcelar ? parcelasDoEstado(parcelamento) : [];
      if (parcelamento.parcelar) {
        if (parcelas.length < 2) throw new Error("Escolha a data do 1º vencimento para gerar as parcelas.");
        if (parcelas.some((p) => !p.vencimento || p.valor <= 0)) throw new Error("Cada parcela precisa de data e valor maior que zero.");
        if (centavos(somaParcelas(parcelas)) !== centavos(totalGeral)) throw new Error(`A soma das parcelas (${formatCurrency(somaParcelas(parcelas))}) não fecha com o total (${formatCurrency(totalGeral)}).`);
      }
      const base = { ...relatorioObservacao, total_geral: totalGeral, data_pagamento_prevista: parcelamento.parcelar ? null : (parcelamento.dataPrevista || null) };
      if (parcelamento.parcelar || relatorioObservacao.parcelas.length > 0) Object.assign(base, relatorioComParcelas(base, parcelas));
      return saveRelatorioOffline({
        ...base,
        observacao_relatorio: observacao.trim(),
        despesas_snapshot: despesasValidas,
        total_despesas: totalDespesas,
        desconto: descontoNumerico,
        total_geral: totalGeral,
        pagamento_status: statusPagamento(totalGeral, base.valor_recebido),
      });
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      void queryClient.invalidateQueries({ queryKey: ["relatorios-apontamentos"] });
      setRelatorioObservacao(null);
      toast.success(result.queued ? "Informações salvas no aparelho" : "Valores e informações salvos");
    },
    onError: (error) => {
      const detalhe = error && typeof error === "object" && "message" in error ? String((error as { message: unknown }).message) : "";
      console.error("Falha ao salvar informações do relatório", error);
      toast.error(detalhe ? `Não foi possível salvar: ${detalhe}` : "Não foi possível salvar as informações");
    },
  });

  const generateReceipt = async (summary: RelatorioResumo) => {
    setGeneratingId(`recibo-${summary.id}`);
    try {
      const item = await fetchRelatorioSalvo(summary.id);
      if (!item.data_recebimento || !item.forma_pagamento || item.valor_recebido <= 0) return;
      const ultimaPaga = [...item.parcelas].filter((p) => p.pago_em).sort((a, b) => (b.pago_em ?? "").localeCompare(a.pago_em ?? "") || b.numero - a.numero)[0];
      await generatePaymentReceipt({
        cliente: item.cliente_snapshot,
        inicio: item.inicio,
        fim: item.fim,
        valorRecebido: ultimaPaga ? ultimaPaga.valor : item.valor_recebido,
        formaPagamento: formasPagamento.find((option) => option.value === (ultimaPaga?.forma_pagamento ?? item.forma_pagamento))?.label ?? "Outro",
        dataRecebimento: ultimaPaga?.pago_em ?? item.data_recebimento,
        ...(ultimaPaga ? { parcela: `Parcela ${ultimaPaga.numero}/${ultimaPaga.total} · vencimento ${formatDateBR(ultimaPaga.vencimento)}` } : item.data_pagamento_prevista ? { parcela: `Vencimento ${formatDateBR(item.data_pagamento_prevista)}` } : {}),
      });
    } catch (error) {
      toast.error(error instanceof Error ? `Não foi possível gerar o recibo: ${error.message}` : "Não foi possível gerar o recibo");
    } finally {
      setGeneratingId(null);
    }
  };

  const statusInfo: Record<PagamentoStatus, { label: string; className: string }> = {
    pendente: { label: "Pendente", className: "bg-warning/15 text-warning-foreground" },
    parcial: { label: "Parcial", className: "bg-info/15 text-info" },
    pago: { label: "Pago", className: "bg-success/15 text-success" },
  };

  const filtrosAtivos = [periodo !== "ultimos", status !== "todos", filtroVencimento !== "todos", statusRelatorio !== "ativos", etapaFiltro !== null].filter(Boolean).length;
  const resumoFiltros = [
    filtros.find((f) => f.id === periodo)?.label,
    status === "todos" ? null : status === "aberto" ? "Em aberto" : status === "recebido" ? "Recebidos" : statusInfo[status].label,
    filtroVencimento === "todos" ? null : `Vencimento: ${FILTROS_VENCIMENTO.find((f) => f.id === filtroVencimento)?.label}`,
    statusRelatorio === "ativos" ? "Ativos" : statusRelatorio === "todos" ? "Todas as situações" : statusRelatorioOptions.find((f) => f.value === statusRelatorio)?.label,
    etapaFiltro ? `Etapa: ${ETAPA_CONTADOR_ROTULO[etapaFiltro]}` : null,
    mostrarAvulsos ? "Avulsos visíveis" : null,
  ].filter(Boolean).join(" · ");

  return (
    <PageShell title={search.naoConfirmados ? "Orçamentos não confirmados" : "Relatórios salvos"} subtitle={search.naoConfirmados ? "Mude para Pendente quando o cliente confirmar" : `${relatorios.filter((item) => item.status_relatorio !== "orcamento_nao_confirmado").length} documento(s)`} backTo="/mais">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Buscar cliente" className="h-14 rounded-xl bg-card pl-12 pr-12 shadow-card" />
        {busca ? <Button type="button" variant="ghost" size="icon" aria-label="Limpar busca" onClick={() => setBusca("")} className="absolute right-1.5 top-1/2 h-10 w-10 -translate-y-1/2 rounded-full"><X className="h-4 w-4" /></Button> : null}
      </div>

      {search.periodo ? (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-secondary px-4 py-3 text-sm">
          <span className="font-medium">Período: {search.periodo.length === 4 ? search.periodo : new Date(`${search.periodo}-01T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" })}</span>
          <Button asChild type="button" variant="ghost" size="sm" className="h-8 rounded-lg px-3"><Link to="/relatorios-salvos" search={search.status ? { status: search.status } : {}}>Limpar</Link></Button>
        </div>
      ) : null}

      {!search.naoConfirmados ? <div className="grid grid-cols-2 gap-2" aria-label="Resumo por etapa">
        {ETAPAS_CONTADOR.map((etapa) => {
          const aparencia = ETAPA_APARENCIA[etapa];
          const contador = contadores[etapa];
          return <Button key={etapa} type="button" variant="outline" aria-pressed={etapaFiltro === etapa} onClick={() => setEtapaFiltro((atual) => atual === etapa ? null : etapa)} className={`h-auto min-h-20 flex-col items-start gap-1 whitespace-normal rounded-2xl border px-3 py-3 text-left shadow-none ${aparencia.contador} ${etapaFiltro === etapa ? "ring-2 ring-primary ring-offset-2" : ""}`}>
            <span className="text-xs font-semibold">{ETAPA_CONTADOR_ROTULO[etapa]} · {contador.quantidade}</span>
            <span className="text-sm font-bold tabular-nums">{etapa === "aguardando" ? "falta " : ""}{formatCurrency(contador.total)}</span>
          </Button>;
        })}
      </div> : null}

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <p className="min-w-0 text-xs leading-relaxed text-muted-foreground">{resumoFiltros}</p>
        <Button type="button" variant="outline" className="h-11 shrink-0 gap-2 rounded-lg bg-card px-3" onClick={() => setFiltrosAbertos(true)} aria-haspopup="dialog" aria-expanded={filtrosAbertos}>
          <SlidersHorizontal className="h-4 w-4" />
          Filtros
          {filtrosAtivos > 0 ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-xs text-primary-foreground">{filtrosAtivos}</span> : null}
        </Button>
      </div>

      <Drawer open={filtrosAbertos} onOpenChange={setFiltrosAbertos} shouldScaleBackground={false}>
        <DrawerContent className="mx-auto max-w-lg overflow-hidden bg-card">
          <DrawerHeader className="grid grid-cols-[minmax(0,1fr)_auto] items-center text-left">
            <div className="min-w-0">
              <DrawerTitle>Filtros</DrawerTitle>
              <DrawerDescription>{relatoriosVisiveis.length} documento(s) encontrado(s)</DrawerDescription>
            </div>
            <DrawerClose asChild><Button type="button" variant="ghost" size="icon" aria-label="Fechar filtros"><X className="h-5 w-5" /></Button></DrawerClose>
          </DrawerHeader>
          <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-4 pb-4" data-vaul-no-drag>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase text-muted-foreground">Período dos relatórios</p>
        <div className="grid grid-cols-4" role="tablist" aria-label="Período dos relatórios">
          {filtros.map((filtro) => (
            <Button
              key={filtro.id}
              type="button"
              variant="ghost"
              role="tab"
              aria-selected={periodo === filtro.id}
              className={`relative h-12 rounded-none px-1 text-sm font-medium ${periodo === filtro.id ? "text-primary" : "text-muted-foreground"}`}
              onClick={() => setPeriodo(filtro.id)}
            >
              {filtro.label}
              {periodo === filtro.id ? <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary" /> : null}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase text-muted-foreground">Status do pagamento</p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Status do pagamento">
        {(["todos", "aberto", "recebido", "pendente", "parcial", "pago"] as const).map((value) => (
          <Button key={value} type="button" size="sm" variant={status === value ? "default" : "outline"} className="h-10 rounded-lg px-2" aria-pressed={status === value} onClick={() => selectStatus(value)}>
            {value === "todos" ? "Todos" : value === "aberto" ? "Em aberto" : value === "recebido" ? "Recebidos" : statusInfo[value].label}
          </Button>
        ))}
      </div>
      </div>

      <div className="space-y-2">
        <p className="px-1 text-xs font-semibold uppercase text-muted-foreground">Vencimento</p>
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Vencimento">
          {FILTROS_VENCIMENTO.map((f) => (
            <Button key={f.id} type="button" size="sm" variant={filtroVencimento === f.id ? "default" : "outline"} className="h-10 rounded-lg px-2" aria-pressed={filtroVencimento === f.id} onClick={() => setFiltroVencimento(f.id)}>{f.label}</Button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="px-1 text-xs font-semibold uppercase text-muted-foreground">Situação do relatório</p>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Situação do relatório">
          {(["todos", "ativos", "pendente", "aguardando_pagamento", "concluido"] as const).map((value) => (
            <Button key={value} type="button" size="sm" variant={statusRelatorio === value ? "default" : "outline"} className={`min-h-10 h-auto whitespace-normal rounded-lg px-2 py-2 leading-snug ${value === "aguardando_pagamento" ? "col-span-2" : ""}`} aria-pressed={statusRelatorio === value} onClick={() => setStatusRelatorio(value)}>
              {value === "todos" ? "Todos" : value === "ativos" ? "Ativos" : statusRelatorioOptions.find((option) => option.value === value)?.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border pt-4">
        <p className="min-w-0 text-sm font-medium">Recebimentos avulsos</p>
        <Button type="button" size="sm" variant={mostrarAvulsos ? "default" : "outline"} aria-pressed={mostrarAvulsos} className="rounded-full px-4" onClick={toggleAvulsos}>
          {mostrarAvulsos ? <EyeOff className="mr-2 h-4 w-4" /> : <Eye className="mr-2 h-4 w-4" />}
          {mostrarAvulsos ? "Ocultar" : "Mostrar"}
        </Button>
      </div>
          </div>
          <DrawerFooter className="shrink-0 border-t border-border bg-card">
            <DrawerClose asChild><Button type="button" className="h-11 w-full">Ver {relatoriosVisiveis.length} documento(s)</Button></DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {mostrarAvulsos ? <RecebimentosAvulsosSection periodo={search.periodo} busca={busca} /> : null}

      {isLoading ? <p className="px-1 text-sm text-muted-foreground">Carregando...</p> : relatoriosVisiveis.length === 0 ? (
        <div className="ios-group px-5 py-10 text-center"><FileText className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 font-semibold">{relatorios.length ? "Nenhum resultado para estes filtros" : "Nenhum relatório salvo"}</p><p className="mt-1 text-sm text-muted-foreground">{relatorios.length ? "Ajuste ou limpe os filtros para ver outros relatórios." : "Salve um relatório para consultá-lo aqui."}</p>{relatorios.length ? <Button type="button" variant="outline" className="mt-4 rounded-xl" onClick={clearFilters}>Limpar filtros</Button> : null}</div>
      ) : (
        <Section title="Documentos" hint={`${relatoriosVisiveis.length} exibido(s)`}>
          <ul className="-my-4 space-y-3 py-4">
            {relatoriosVisiveis.map(({ item, etapa }) => {
              const aparencia = ETAPA_APARENCIA[etapa.etapa];
              const Icon = aparencia.Icon;
              const aberto = expandidoId === item.id;
              const alerta = alertas.get(item.id);
              return <li key={item.id} className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-card">
                <span className={`absolute inset-y-0 left-0 w-[5px] ${aparencia.faixa}`} aria-hidden="true" />
                <button type="button" aria-expanded={aberto} aria-controls={`report-actions-${item.id}`} onClick={() => setExpandidoId(aberto ? null : item.id)} className="min-h-24 w-full py-4 pl-5 pr-3 text-left">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 flex-1 truncate font-semibold">{item.cliente_nome}</p>
                    <div className="flex shrink-0 items-center gap-1.5"><p className="text-base font-bold tabular-nums text-primary">{formatCurrency(item.total_geral)}</p><ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${aberto ? "rotate-180" : ""}`} /></div>
                  </div>
                  <span className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.68rem] font-semibold ${aparencia.etiqueta}`}><Icon className="h-3.5 w-3.5" />{etapa.rotulo}</span>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{etapa.detalhe}</p>
                  {etapa.totalParcelas > 0 ? <div className="mt-3 flex gap-1" role="img" aria-label={`${etapa.pagas} de ${etapa.totalParcelas} parcelas pagas`}>{item.parcelas.map((parcela) => <span key={parcela.id} className={`h-1.5 min-w-1 flex-1 rounded-full ${parcela.pago_em ? "bg-success" : "bg-info/20"}`} />)}</div> : null}
                </button>
                {alerta && !alerta.confirmado && item.status_relatorio !== "concluido" ? <div role="status" className="border-t border-border px-4 py-3 pl-5 text-sm">
                  <p>Apontamentos alterados após salvar: {alerta.alterados} alterado(s), {alerta.excluidos} excluído(s). Diferença: {alerta.diferenca > 0 ? "+" : ""}{formatCurrency(alerta.diferenca)}.</p>
                  <div className="mt-2 flex flex-wrap gap-2"><Button asChild variant="outline" size="sm"><Link to="/relatorio" search={{ relatorio: item.id, atualizar: 1 }}>Revisar</Link></Button><Button variant="outline" size="sm" disabled={manterRelatorio.isPending} onClick={() => manterRelatorio.mutate({ id: item.id, assinatura: alerta.assinatura })}>Manter como está</Button></div>
                </div> : null}
                {aberto ? <div id={`report-actions-${item.id}`} className="border-t border-border px-4 py-4 pl-5">
                  <p className="text-xs text-muted-foreground">Serviços {formatCurrency(item.total_servicos)} · Peças {formatCurrency(item.total_pecas)}{item.total_despesas > 0 ? ` · Despesas ${formatCurrency(item.total_despesas)}` : ""}{item.desconto > 0 ? ` · Desconto ${formatCurrency(item.desconto)}` : ""}</p>
                  {alerta && item.status_relatorio === "concluido" ? <p className="mt-2 text-xs text-muted-foreground">Há apontamentos alterados após salvar. Diferença informativa: {formatCurrency(alerta.diferenca)}. O relatório concluído mantém os valores salvos.</p> : null}
                  {item.observacao_relatorio ? <p className="mt-2 text-xs text-muted-foreground">Obs.: {item.observacao_relatorio}</p> : null}
                  {etapa.etapa === "enviar" ? <Button className="mt-4 h-11 w-full rounded-xl" disabled={saveStatusRelatorio.isPending} onClick={() => saveStatusRelatorio.mutate({ item, value: "aguardando_pagamento" })}><Send className="mr-2 h-4 w-4" />Marcar como enviado</Button> : null}
                  <div className="mt-4">
                    <label htmlFor={`report-status-${item.id}`} className="mb-1 block text-xs font-medium text-muted-foreground">Situação</label>
                    <select id={`report-status-${item.id}`} aria-label={`Situação do relatório de ${item.cliente_nome}`} value={item.status_relatorio} disabled={saveStatusRelatorio.isPending} onChange={(event) => saveStatusRelatorio.mutate({ item, value: event.target.value as StatusRelatorio })} className="ios-field h-11 w-full border px-3 text-sm font-medium">
                      {statusRelatorioOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button asChild variant="outline" className="h-10 rounded-xl"><Link to="/relatorio" search={{ relatorio: item.id }}><FilePenLine className="mr-2 h-4 w-4" />Editar</Link></Button>
                    <Button variant="outline" className="h-10 rounded-xl" onClick={() => openRecebimento(item)}><HandCoins className="mr-2 h-4 w-4" />Recebimento</Button>
                    <Button variant="outline" className="h-10 rounded-xl" onClick={() => openObservacao(item)}><MessageSquareText className="mr-2 h-4 w-4" />Valores e obs.</Button>
                    <Button variant="outline" className="h-10 rounded-xl" onClick={() => setVersoesRelatorio(item)}><History className="mr-2 h-4 w-4" />Versões</Button>
                    <Button variant="secondary" className="h-10 rounded-xl" disabled={generatingId === item.id} onClick={() => void generate(item)}><Download className="mr-2 h-4 w-4" />Relatório</Button>
                    {item.valor_recebido > 0 ? <Button variant="secondary" className="h-10 rounded-xl" disabled={generatingId === `recibo-${item.id}`} onClick={() => void generateReceipt(item)}><ReceiptText className="mr-2 h-4 w-4" />Recibo</Button> : <AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" className="h-10 rounded-xl text-destructive"><Trash2 className="mr-2 h-4 w-4" />Excluir</Button></AlertDialogTrigger><AlertDialogContent className="max-w-[calc(100%-2rem)] rounded-2xl"><AlertDialogHeader><AlertDialogTitle>Excluir relatório?</AlertDialogTitle><AlertDialogDescription>O relatório salvo de {item.cliente_nome} será removido. Os apontamentos originais não serão apagados. Você pode recuperar em Mais → Lixeira.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={() => remove.mutate(item.id)}>Excluir</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>}
                    {item.valor_recebido > 0 ? <AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" className="col-span-2 h-10 rounded-xl text-destructive"><Trash2 className="mr-2 h-4 w-4" />Excluir</Button></AlertDialogTrigger><AlertDialogContent className="max-w-[calc(100%-2rem)] rounded-2xl"><AlertDialogHeader><AlertDialogTitle>Excluir relatório?</AlertDialogTitle><AlertDialogDescription>O relatório salvo de {item.cliente_nome} será removido. Os apontamentos originais não serão apagados. Você pode recuperar em Mais → Lixeira.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={() => remove.mutate(item.id)}>Excluir</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog> : null}
                  </div>
                </div> : null}
              </li>;
            })}
          </ul>
        </Section>
      )}
      <Drawer open={Boolean(recebimento)} onOpenChange={(open) => { if (!open) setRecebimento(null); }}>
        <DrawerContent onOpenAutoFocus={(event) => event.preventDefault()} className="mx-auto max-w-lg rounded-t-3xl pb-[max(env(safe-area-inset-bottom),1rem)]">
          <DrawerHeader className="text-left">
            <DrawerTitle>Registrar recebimento</DrawerTitle>
            <DrawerDescription>{recebimento?.cliente_nome} · Total {recebimento ? formatCurrency(recebimento.total_geral) : ""}</DrawerDescription>
          </DrawerHeader>
          <div className="max-h-[60vh] space-y-4 overflow-y-auto px-4">
            {recebimento && recebimento.parcelas.length > 0 ? (
              <ul className="space-y-2">
                {recebimento.parcelas.map((parcela) => { const info = vencimentoInfo(parcela.vencimento, parcela.pago_em); return (
                  <li key={parcela.id} className={`rounded-xl border p-3 ${info.tipo === "atrasado" ? "border-destructive/40" : "border-border"}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div><p className="text-sm font-semibold">Parcela {parcela.numero}/{parcela.total} · {formatCurrency(parcela.valor)}</p><p className="text-xs text-muted-foreground">Vencimento {formatDateBR(parcela.vencimento)}{parcela.pago_em ? ` · pago em ${formatDateBR(parcela.pago_em)}` : ""}</p></div>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[0.68rem] font-semibold ${info.className}`}>{info.label}</span>
                    </div>
                    <Button type="button" size="sm" variant={parcela.pago_em ? "ghost" : "default"} className="mt-2 h-10 w-full rounded-xl" disabled={pagarParcela.isPending} onClick={() => pagarParcela.mutate({ parcelaId: parcela.id, pago: !parcela.pago_em })}>{parcela.pago_em ? "Desfazer pagamento" : "Marcar como pago"}</Button>
                  </li>
                ); })}
              </ul>
            ) : null}
            {recebimento && recebimento.parcelas.length > 0 ? null : <div className="space-y-1.5"><Label htmlFor="payment-value">Valor recebido</Label><Input id="payment-value" inputMode="decimal" value={valorRecebido} onChange={(event) => setValorRecebido(event.target.value)} className="h-12 rounded-xl" /></div>}
            <div className="space-y-1.5"><Label htmlFor="payment-date">{recebimento && recebimento.parcelas.length > 0 ? "Data do pagamento" : "Data"}</Label><Input id="payment-date" type="date" value={dataRecebimento} onChange={(event) => setDataRecebimento(event.target.value)} className="h-12 rounded-xl" /></div>
            <div className="space-y-1.5"><Label htmlFor="payment-method">Forma de pagamento</Label><select id="payment-method" value={formaPagamento} onChange={(event) => setFormaPagamento(event.target.value as FormaPagamento)} className="ios-field h-12 w-full border px-3">{formasPagamento.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>
          </div>
          <DrawerFooter>
            {recebimento && recebimento.parcelas.length > 0 ? null : <Button className="h-12 rounded-xl" disabled={saveRecebimento.isPending} onClick={() => saveRecebimento.mutate()}>{saveRecebimento.isPending ? "Salvando..." : "Confirmar recebimento"}</Button>}
            <DrawerClose asChild><Button variant="ghost" className="h-11 rounded-xl">Cancelar</Button></DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
      <Dialog open={Boolean(relatorioObservacao)} onOpenChange={(open) => { if (!open) setRelatorioObservacao(null); }}>
        <DialogContent keyboardPosition="bottom" onOpenAutoFocus={(event) => event.preventDefault()} className="bottom-3 left-3 right-3 top-[max(env(safe-area-inset-top),0.75rem)] flex w-auto max-w-lg translate-x-0 translate-y-0 grid-rows-none flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:left-1/2 sm:right-auto sm:w-[calc(100%-2rem)] sm:-translate-x-1/2">
          <DialogHeader className="shrink-0 border-b border-border px-4 py-4 pr-12 text-left">
            <DialogTitle>Valores e observação</DialogTitle>
            <DialogDescription>{relatorioObservacao?.cliente_nome} · informações do PDF final</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-5">
            <div>
              <Label htmlFor="saved-report-discount">Desconto</Label>
              <Input id="saved-report-discount" type="text" inputMode="decimal" className="mt-1.5 h-12 rounded-xl text-right tabular-nums" value={desconto} onChange={(event) => { const value = event.target.value; if (isDecimalBRInput(value)) setDesconto(value); }} placeholder="0,00" />
              <p className="mt-1 text-xs text-muted-foreground">Valor em reais descontado do total final.</p>
            </div>
            <div>
              <Label htmlFor="saved-report-note">Observação</Label>
              <Textarea id="saved-report-note" className="mt-1.5" value={observacao} onChange={(event) => setObservacao(event.target.value)} placeholder="Detalhes gerais do relatório" rows={4} />
            </div>
            {relatorioObservacao ? <ParcelamentoEditor total={Math.max(0, relatorioObservacao.total_servicos + relatorioObservacao.total_pecas + despesas.reduce((t, d) => t + (parseDecimalBR(d.valor) || 0), 0) - (parseDecimalBR(desconto) || 0))} value={parcelamento} onChange={setParcelamento} /> : null}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-sm font-semibold">Despesas adicionais</p><p className="text-xs text-muted-foreground">Hotel, pedágio ou outras despesas</p></div>
                <Button type="button" variant="outline" size="icon" className="h-10 w-10 shrink-0 rounded-full" aria-label="Adicionar despesa" onClick={() => setDespesas((current) => [...current, { id: crypto.randomUUID(), tipo: "diversos", descricao: "", data: relatorioObservacao?.fim ?? "", valor: "", anexos: [] }])}><Plus className="h-4 w-4" /></Button>
              </div>
              {despesas.length === 0 ? <p className="rounded-xl bg-secondary px-3 py-4 text-center text-sm text-muted-foreground">Nenhuma despesa adicionada.</p> : (
                <div className="space-y-3">
                  {despesas.map((despesa, index) => (
                    <div key={despesa.id} className="space-y-3 rounded-xl border border-border p-3">
                      <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold">Despesa {index + 1}</p>{despesa.anexos.length > 0 ? <span className="inline-flex items-center gap-1 text-xs font-medium text-primary"><Paperclip className="h-3.5 w-3.5" />{despesa.anexos.length}</span> : null}<Button type="button" variant="ghost" size="icon" className="ml-auto h-9 w-9 rounded-full text-destructive" aria-label={`Remover despesa ${index + 1}`} onClick={() => setDespesas((current) => current.filter((item) => item.id !== despesa.id))}><Trash2 className="h-4 w-4" /></Button></div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1"><Label htmlFor={`expense-type-${despesa.id}`}>Tipo</Label><select id={`expense-type-${despesa.id}`} value={despesa.tipo ?? "diversos"} onChange={(event) => setDespesas((current) => current.map((item) => item.id === despesa.id ? { ...item, tipo: event.target.value as TipoDespesa } : item))} className="ios-field h-11 w-full border px-3">{tiposDespesa.map((tipo) => <option key={tipo.value} value={tipo.value}>{tipo.label}</option>)}{despesa.tipo && despesa.tipo in tiposLegados ? <option value={despesa.tipo}>{tiposLegados[despesa.tipo as keyof typeof tiposLegados]}</option> : null}</select></div>
                        <div className="space-y-1"><Label htmlFor={`expense-date-${despesa.id}`}>Data</Label><Input id={`expense-date-${despesa.id}`} type="date" value={despesa.data ?? ""} onChange={(event) => setDespesas((current) => current.map((item) => item.id === despesa.id ? { ...item, data: event.target.value } : item))} className="h-11 rounded-xl" /></div>
                      </div>
                      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
                        <div className="space-y-1"><Label htmlFor={`expense-description-${despesa.id}`}>Descrição</Label><Input id={`expense-description-${despesa.id}`} value={despesa.descricao} onChange={(event) => setDespesas((current) => current.map((item) => item.id === despesa.id ? { ...item, descricao: event.target.value } : item))} placeholder="Ex.: Estacionamento aeroporto" className="h-11 rounded-xl" /></div>
                        <div className="space-y-1"><Label htmlFor={`expense-value-${despesa.id}`}>Valor</Label><Input id={`expense-value-${despesa.id}`} type="text" inputMode="decimal" value={despesa.valor} onChange={(event) => { const value = event.target.value; if (isDecimalBRInput(value)) setDespesas((current) => current.map((item) => item.id === despesa.id ? { ...item, valor: value } : item)); }} placeholder="0,00" className="h-11 rounded-xl text-right tabular-nums" /></div>
                      </div>
                      {despesa.anexos.length > 0 ? <div className="grid grid-cols-3 gap-2">{despesa.anexos.map((anexo, anexoIndex) => <div key={`${despesa.id}-${anexoIndex}`} className="relative aspect-square overflow-hidden rounded-lg border bg-muted"><Button type="button" variant="ghost" className="h-full w-full rounded-none p-0" aria-label={`Visualizar comprovante ${anexoIndex + 1}`} onClick={() => setAnexoAberto(attachmentContent(anexo))}>{attachmentIsPdf(anexo) ? <span className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center"><FileText className="h-7 w-7 text-primary" /><span className="line-clamp-2 text-[0.65rem] font-medium">{typeof anexo === "string" ? "PDF" : anexo.nome}</span></span> : <ArquivoImagem refValue={attachmentContent(anexo)} alt={`Comprovante ${anexoIndex + 1}`} className="h-full w-full object-cover" />}</Button><div className="absolute bottom-1 right-1 flex gap-1"><Button asChild type="button" variant="secondary" size="icon" className="h-7 w-7 rounded-full shadow"><label aria-label={`Substituir comprovante ${anexoIndex + 1}`}>{attachmentIsPdf(anexo) ? <FileText className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />}<input type="file" accept={attachmentIsPdf(anexo) ? "application/pdf,.pdf" : "image/*"} className="sr-only" onChange={(event) => attachmentIsPdf(anexo) ? void addExpensePdfs(despesa.id, event.target.files, anexoIndex) : void addExpensePhotos(despesa.id, event.target.files, anexoIndex)} /></label></Button><Button type="button" variant="destructive" size="icon" className="h-7 w-7 rounded-full shadow" aria-label={`Excluir comprovante ${anexoIndex + 1}`} onClick={() => setDespesas((current) => current.map((item) => item.id === despesa.id ? { ...item, anexos: item.anexos.filter((_, photoIndex) => photoIndex !== anexoIndex) } : item))}><Trash2 className="h-3.5 w-3.5" /></Button></div></div>)}</div> : null}
                      <div className="grid grid-cols-3 gap-2"><Button asChild type="button" variant="outline" className="h-10 rounded-xl px-2"><label><Camera className="mr-1.5 h-4 w-4" />Câmera<input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(event) => void addExpensePhotos(despesa.id, event.target.files)} /></label></Button><Button asChild type="button" variant="outline" className="h-10 rounded-xl px-2"><label><ImagePlus className="mr-1.5 h-4 w-4" />Fotos<input type="file" accept="image/*" multiple className="sr-only" onChange={(event) => void addExpensePhotos(despesa.id, event.target.files)} /></label></Button><Button asChild type="button" variant="outline" className="h-10 rounded-xl px-2"><label><FileText className="mr-1.5 h-4 w-4" />PDF<input type="file" accept="application/pdf,.pdf" multiple className="sr-only" onChange={(event) => void addExpensePdfs(despesa.id, event.target.files)} /></label></Button></div>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-border pt-3 text-sm font-bold"><span>Total das despesas</span><span className="tabular-nums text-primary">{formatCurrency(despesas.reduce((total, despesa) => total + (parseDecimalBR(despesa.valor) || 0), 0))}</span></div>
                </div>
              )}
            </div>
          </div>
          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-card px-4 py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] sm:flex-row">
            <Button variant="ghost" className="h-11 rounded-xl sm:order-first" onClick={() => setRelatorioObservacao(null)}>Cancelar</Button>
            <Button className="h-11 rounded-xl" disabled={saveObservacao.isPending} onClick={() => saveObservacao.mutate()}>{saveObservacao.isPending ? "Salvando..." : "Salvar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Drawer open={Boolean(versoesRelatorio)} onOpenChange={open => { if (!open && !restaurarVersao.isPending) setVersoesRelatorio(null); }}>
        <DrawerContent className="mx-auto max-w-lg rounded-t-3xl">
          <DrawerHeader className="text-left"><DrawerTitle>Versões do relatório</DrawerTitle><DrawerDescription>{versoesRelatorio?.cliente_nome} · estados guardados antes das alterações</DrawerDescription></DrawerHeader>
          <div data-vaul-no-drag className="max-h-[65vh] min-h-0 overflow-y-auto px-4 pb-5">
            {versoesQuery.isPending ? <p className="py-5 text-sm text-muted-foreground">Carregando versões...</p> : versoesQuery.isError ? <div className="py-4"><p className="text-sm text-muted-foreground">{versoesQuery.error instanceof Error ? versoesQuery.error.message : "Não foi possível consultar as versões."}</p><Button variant="outline" className="mt-3" onClick={() => void versoesQuery.refetch()}>Tentar novamente</Button></div> : (versoesQuery.data?.length ?? 0) === 0 ? <p className="py-5 text-sm text-muted-foreground">Ainda não há versões anteriores deste relatório.</p> : <ul className="space-y-3">
              {versoesQuery.data?.map(versao => {
                const total = Number(versao.dados["total_geral"] ?? 0);
                const status = String(versao.dados["status_relatorio"] ?? "pendente");
                return <li key={versao.id} className="rounded-xl border border-border p-3">
                  <p className="text-sm font-semibold">{new Date(versao.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>
                  <p className="mt-1 text-sm"><span className="font-bold tabular-nums text-primary">{formatCurrency(total)}</span><span className="text-muted-foreground"> · {statusRelatorioOptions.find(option => option.value === status)?.label ?? status}</span></p>
                  <div className="mt-3 grid grid-cols-2 gap-2"><Button variant="outline" size="sm" disabled={gerandoVersaoId === versao.id} onClick={() => void generateVersao(versao)}><Download className="mr-2 h-4 w-4" />{gerandoVersaoId === versao.id ? "Gerando..." : "Ver PDF"}</Button><Button variant="outline" size="sm" onClick={() => setVersaoRestaurar(versao)}>Restaurar esta versão</Button></div>
                </li>;
              })}
            </ul>}
          </div>
        </DrawerContent>
      </Drawer>
      <AlertDialog open={Boolean(versaoRestaurar)} onOpenChange={open => { if (!open && !restaurarVersao.isPending) setVersaoRestaurar(null); }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Restaurar esta versão?</AlertDialogTitle><AlertDialogDescription>
          {versaoRestaurar && versoesRelatorio ? <>Total atual {formatCurrency(versoesRelatorio.total_geral)} → total da versão {formatCurrency(Number(versaoRestaurar.dados["total_geral"] ?? 0))}.<br /><br />A versão atual será guardada automaticamente antes da restauração.{versoesRelatorio.status_relatorio === "concluido" || versoesRelatorio.valor_recebido > 0 ? <><br /><br /><strong>Atenção: este relatório está concluído ou já possui pagamento. Confira os valores e recebimentos antes de confirmar.</strong></> : null}</> : null}
        </AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={restaurarVersao.isPending}>Cancelar</AlertDialogCancel><AlertDialogAction disabled={restaurarVersao.isPending} onClick={event => { event.preventDefault(); if (versaoRestaurar) restaurarVersao.mutate(versaoRestaurar); }}>{restaurarVersao.isPending ? "Restaurando..." : "Restaurar"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      {anexoAberto ? <ArquivoComprovante refValue={anexoAberto} onClose={() => setAnexoAberto(null)} /> : null}
    </PageShell>
  );
}