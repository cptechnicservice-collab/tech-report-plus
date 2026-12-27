import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Calendar, Car, Check, ChevronRight, Coffee, Copy, Gauge, Package, Receipt, StickyNote, Wrench, type LucideIcon } from "lucide-react";
import { formatDuracao } from "@/lib/duracao-format";
import { toast } from "sonner";

import { ClienteSelect } from "@/components/ClienteSelect";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { FloatingInput, FloatingTextarea } from "@/components/FloatingField";
import { PartPicker, type SelectedPart } from "@/components/PartPicker";
import { TimeWheelField } from "@/components/TimeWheelField";
import { ParecidoSheet, type ParecidoOpcoes } from "@/components/ParecidoSheet";
import {
  calcularTotais,
  diffMinutes,
  fetchApontamentos,
  fetchClientes,
  fetchValores,
  formatMinutes,
  normalizeTime,
  todayISO,
  validarApontamento,
  type Apontamento,
} from "@/lib/apontamentos";
import { calcularValoresPeriodo, formatCurrency, formatUsd, valorDiariaUsdInicial, valorVigente } from "@/lib/financeiro";
import { fetchPecas } from "@/lib/pecas";
import { fetchApontamentoPecas } from "@/lib/apontamento-pecas";
import { deleteApontamentoOffline, saveAgendamentoOffline, saveApontamentoOffline, saveApontamentoPecasOffline } from "@/lib/offline";
import { fetchAgendamento } from "@/lib/agenda";
import { fetchOrcamento } from "@/lib/orcamentos";
import { useFormDraft } from "@/hooks/use-form-draft";
import { dataDoRascunho } from "@/lib/rascunhos";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { apontamentoValidationSchema, assertApontamentoValid } from "@/lib/apontamento-validation";
import { isDecimalBRInput, parseDecimalBR } from "@/lib/decimal-br";
import { selecionarDiaria, selecionarRefeicao, type DiariaTipo } from "@/lib/refeicoes";

import { detectarSobreposicoes, conflitosNaoConfirmados } from "@/lib/sobreposicao";
import { confirmarAlerta } from "@/lib/alertas";
import { nomeCurto } from "@/lib/pendencias";
import { barraDoDia, outroDoDia, semanaDe, usdDoApontamento } from "@/lib/apontamento-resumo";

type FormState = {
  alertas_confirmados: string[];
  data: string;
  cliente_id: string | null;
  cliente_final: string;
  usar_valores_cliente: boolean;
  maquina_servico: string;
  numero_serie: string;
  viagem_ida_saida: string;
  viagem_ida_chegada: string;
  trabalho_inicio: string;
  trabalho_fim: string;
  intervalo_inicio: string;
  intervalo_fim: string;
  viagem_volta_saida: string;
  viagem_volta_chegada: string;
  km_ida: string;
  km_volta: string;
  observacoes: string;
  diaria_tipo: DiariaTipo;
  diaria_moeda: "BRL" | "USD";
  diaria_valor_usd: string;
  despesas_moeda: "BRL" | "USD";
  pedagio: string;
  outras_despesas: string;
  outras_despesas_descricao: string;
};

type ApontamentoDraft = {
  data?: string | undefined;
  clienteId?: string | undefined;
  servico?: string | undefined;
  agendaId?: string | undefined;
  orcamentoId?: string | undefined;
  parecidoId?: string | undefined;
};

function initialState(a?: Apontamento, draft?: ApontamentoDraft): FormState {
  return {
    alertas_confirmados: a?.alertas_confirmados ?? [],
    data: a?.data ?? draft?.data ?? todayISO(),
    cliente_id: a?.cliente_id ?? draft?.clienteId ?? null,
    cliente_final: a?.cliente_final ?? "",
    usar_valores_cliente: a?.usar_valores_cliente ?? false,
    maquina_servico: a?.maquina_servico ?? draft?.servico ?? "",
    numero_serie: a?.numero_serie ?? "",
    viagem_ida_saida: normalizeTime(a?.viagem_ida_saida),
    viagem_ida_chegada: normalizeTime(a?.viagem_ida_chegada),
    trabalho_inicio: normalizeTime(a?.trabalho_inicio),
    trabalho_fim: normalizeTime(a?.trabalho_fim),
    intervalo_inicio: normalizeTime(a?.intervalo_inicio),
    intervalo_fim: normalizeTime(a?.intervalo_fim),
    viagem_volta_saida: normalizeTime(a?.viagem_volta_saida),
    viagem_volta_chegada: normalizeTime(a?.viagem_volta_chegada),
    km_ida: a?.km_ida != null
      ? String(a.km_ida)
      : a?.km_total != null
        ? String(a.km_total)
        : a?.km_inicial != null && a?.km_final != null && a.km_final >= a.km_inicial
          ? String(a.km_final - a.km_inicial)
          : "",
    km_volta: a?.km_volta != null ? String(a.km_volta) : "",
    observacoes: a?.observacoes ?? "",
    diaria_tipo: (a?.diaria_tipo as FormState["diaria_tipo"] | undefined) ?? "nenhuma",
    diaria_moeda: a?.diaria_moeda === "USD" ? "USD" : "BRL",
    diaria_valor_usd: a?.diaria_valor_usd != null ? String(a.diaria_valor_usd) : "",
    despesas_moeda: a?.despesas_moeda === "USD" ? "USD" : "BRL",
    pedagio: a?.pedagio != null ? String(a.pedagio) : "",
    outras_despesas: a?.outras_despesas != null ? String(a.outras_despesas) : "",
    outras_despesas_descricao: a?.outras_despesas_descricao ?? "",
  };
}

const ULTIMA_DIARIA_USD_KEY = "cp-technic:ultima-diaria-usd";

function ultimoValorDiariaUsd(): number | null {
  try {
    const valor = window.localStorage.getItem(ULTIMA_DIARIA_USD_KEY);
    const numero = valor ? parseDecimalBR(valor) : null;
    return numero != null && Number.isFinite(numero) && numero > 0 ? numero : null;
  } catch {
    return null;
  }
}

function lembrarValorDiariaUsd(valor: string) {
  try { window.localStorage.setItem(ULTIMA_DIARIA_USD_KEY, valor); } catch { /* O apontamento não depende do armazenamento local. */ }
}

function FilledBadge() {
  return <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-medium text-primary"><Check className="h-3 w-3" /> Preenchido</span>;
}

export { apontamentoAlterado } from "@/lib/apontamento-alterado";

export function destinoAposSalvarApontamento(retorno?: string) {
  return retorno
    ? { to: "/relatorio" as const, search: { relatorio: retorno, atualizar: 1 } }
    : { to: "/historico" as const };
}

function IconCircle({ icon: Icon, tone = "muted" }: { icon: LucideIcon; tone?: "muted" | "primary" }) {
  return (
    <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${tone === "primary" ? "bg-tint text-primary" : "bg-icon-bg text-muted-foreground"}`}>
      <Icon className="h-5 w-5" />
    </span>
  );
}

function CartaoHorario({ id, icon: Icon, title, minutos, viagem = false, children }: { id: string; icon: LucideIcon; title: string; minutos: number; viagem?: boolean; children: ReactNode }) {
  return (
    <div id={id} className="ios-group min-w-0 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold"><Icon className={`h-[1.1rem] w-[1.1rem] shrink-0 ${viagem ? "text-warning" : "text-primary"}`} /><span className="min-w-0 flex-1 truncate">{title}</span>{minutos > 0 ? <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{formatDuracao(minutos).replace(/ (\d+)min$/, "$1")}</span> : null}</p>
      <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">{children}</div>
    </div>
  );
}

function SectionTitle({ title, filled, hint, icon }: { title: string; filled?: boolean; hint?: string; icon?: LucideIcon }) {
  const Icon = icon;
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
      <h2 className="flex items-center gap-2.5 text-base font-bold">{Icon ? <span className="grid h-9 w-9 place-items-center rounded-full bg-icon-bg text-muted-foreground"><Icon className="h-4 w-4" /></span> : null}{title}</h2>
      {filled ? <FilledBadge /> : hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

function ResumoDoDia({ horarios, trabalho, viagem, valor, usd }: { horarios: Parameters<typeof barraDoDia>[0]; trabalho: number; viagem: number; valor: number; usd: number }) {
  const barra = barraDoDia(horarios);
  const curta = (minutos: number) => formatDuracao(minutos).replace(/ (\d+)min$/, "$1");
  return (
    <section className="ios-group p-4" aria-label="Resumo do dia">
      <div className="flex items-start justify-between gap-3">
        <div><p className="text-[0.8rem] text-muted-foreground">Trabalho</p><p className="font-display text-2xl font-bold tabular-nums">{curta(trabalho)}</p></div>
        <div><p className="text-[0.8rem] text-muted-foreground">Viagem</p><p className="font-display text-2xl font-bold tabular-nums text-warning">{curta(viagem)}</p></div>
        <div className="min-w-0 text-right"><p className="text-[0.8rem] text-muted-foreground">Valor do dia</p><p className="font-display whitespace-nowrap text-lg font-bold leading-8 tabular-nums">{formatCurrency(valor)}</p>{usd > 0 ? <p className="text-xs font-semibold text-success tabular-nums">+ {formatUsd(usd)}</p> : null}</div>
      </div>
      <div aria-hidden className="relative mt-3 h-6 overflow-hidden rounded-lg bg-muted">{barra?.segmentos.map((item, indice) => <span key={indice} className={`absolute inset-y-0 rounded-md ${item.tipo === "trabalho" ? "bg-primary" : "bg-warning"}`} style={{ left: `${((item.de - barra.inicio) / (barra.fim - barra.inicio)) * 100}%`, width: `${((item.ate - item.de) / (barra.fim - barra.inicio)) * 100}%` }} />)}</div>
      {barra ? <div aria-hidden className="mt-1.5 flex justify-between text-xs text-muted-foreground tabular-nums">{barra.marcas.map((marca, indice) => <span key={indice}>{marca}</span>)}</div> : <p className="mt-1.5 text-xs text-muted-foreground">Preencha os horários para ver o dia.</p>}
    </section>
  );
}

function dataChipLabel(iso: string) {
  if (!iso) return "Escolher data";
  const d = new Date(`${iso}T12:00:00`);
  const curta = d.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "").replace(" de ", " ");
  if (iso === todayISO()) return `Hoje, ${curta}`;
  const semana = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return `${semana.charAt(0).toUpperCase()}${semana.slice(1)}, ${curta}`;
}

type StepError = { anchor: string; message: string };

function pairErrors(form: FormState): StepError[] {
  const pairs: [keyof FormState, keyof FormState, string, string, string][] = [
    ["viagem_ida_saida", "viagem_ida_chegada", "sec-ida", "Informe a saída da viagem de ida", "Informe a chegada da viagem de ida"],
    ["trabalho_inicio", "trabalho_fim", "sec-trabalho", "Informe o início do trabalho", "Informe o fim do trabalho"],
    ["intervalo_inicio", "intervalo_fim", "sec-intervalo", "Informe o início do intervalo", "Informe o fim do intervalo"],
    ["viagem_volta_saida", "viagem_volta_chegada", "sec-volta", "Informe a saída da viagem de retorno", "Informe a chegada da viagem de retorno"],
  ];
  const errors: StepError[] = [];
  for (const [start, end, anchor, startMsg, endMsg] of pairs) {
    if (form[end] && !form[start]) errors.push({ anchor, message: startMsg });
    else if (form[start] && !form[end]) errors.push({ anchor, message: endMsg });
  }
  return errors;
}

function Warning({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-xs font-medium text-destructive">{children}</p>;
}

function errorReason(error: unknown) {
  if (error instanceof Error && error.message) return `: ${error.message}`;
  if (error && typeof error === "object" && "message" in error) return `: ${String(error.message)}`;
  return "";
}

export function escolhaValoresCliente(salvo: boolean | undefined, temTabela: boolean, escolhaManual?: boolean): boolean {
  return salvo ?? escolhaManual ?? temTabela;
}

export function ApontamentoForm({ apontamento, draft, retorno, step = 1, onStepChange }: { apontamento?: Apontamento; draft?: ApontamentoDraft; retorno?: string | undefined; step?: 1 | 2; onStepChange?: (step: 1 | 2) => void }) {
  const [parecidoOpen, setParecidoOpen] = useState(false);
  const [parecidoInitial, setParecidoInitial] = useState<string | undefined>(undefined);
  const [showErrors, setShowErrors] = useState(false);
  const [editandoMaquina, setEditandoMaquina] = useState(false);
  const [form, setForm] = useState<FormState>(() => initialState(apontamento, draft));
  const escolhaManual = useRef<boolean | undefined>(undefined);
  const [pecaId, setPecaId] = useState("");
  const [pecasSelecionadas, setPecasSelecionadas] = useState<SelectedPart[]>([]);
  const [partsInitialized, setPartsInitialized] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const { data: apontamentos = [] } = useQuery({
    queryKey: ["apontamentos"],
    queryFn: fetchApontamentos,
  });
  const { data: valores = [] } = useQuery({ queryKey: ["valores"], queryFn: fetchValores, staleTime: 0, refetchOnMount: "always" });
  const temTabela = (id: string | null) => Boolean(id && valores.some((valor) => valor.cliente_id === id));
  const temTabelaCliente = temTabela(form.cliente_id);
  useEffect(() => {
    if (apontamento) return;
    setForm((prev) => ({ ...prev, usar_valores_cliente: escolhaValoresCliente(undefined, temTabelaCliente, escolhaManual.current) }));
  }, [apontamento, form.cliente_id, temTabelaCliente]);
  const { data: pecas = [] } = useQuery({ queryKey: ["pecas"], queryFn: fetchPecas });
  const { data: apontamentoPecas = [], isSuccess: partsFetched } = useQuery({ queryKey: ["apontamento-pecas"], queryFn: fetchApontamentoPecas });
  const { data: sourceAgenda } = useQuery({ queryKey: ["agendamento", draft?.agendaId], queryFn: () => fetchAgendamento(draft?.agendaId ?? ""), enabled: Boolean(draft?.agendaId) });
  const { data: sourceQuote, isFetched: sourceQuoteFetched } = useQuery({ queryKey: ["orcamento", draft?.orcamentoId], queryFn: () => fetchOrcamento(draft?.orcamentoId ?? ""), enabled: Boolean(draft?.orcamentoId) });
  const draftReady = apontamento ? partsFetched && partsInitialized : draft?.orcamentoId ? sourceQuoteFetched && partsInitialized : true;
  const draftState = useMemo(() => ({ versao: 2, form, pecasSelecionadas }), [form, pecasSelecionadas]);
  const { clearDraft, isDirty, revisao } = useFormDraft({ key: `apontamento:${apontamento?.id ?? draft?.agendaId ?? draft?.orcamentoId ?? (draft?.data ? `novo:${draft.data}` : "novo")}`, value: draftState, restore: (saved) => {
    // Existing records always retain the database choice, even with an older draft.
    if (!apontamento) escolhaManual.current = saved.form.usar_valores_cliente;
    // Only a draft made before 27/12/2026 may carry a date changed by accident.
    setForm({ ...initialState(apontamento, draft), ...saved.form, data: dataDoRascunho(saved.versao, saved.form.data, apontamento?.data), usar_valores_cliente: escolhaValoresCliente(apontamento ? apontamento.usar_valores_cliente ?? false : undefined, false, saved.form.usar_valores_cliente) });
    setPecasSelecionadas(saved.pecasSelecionadas);
  }, enabled: draftReady, revisao: apontamento?.updated_at });
  useUnsavedChanges(isDirty);

  useEffect(() => {
    if (!apontamento || !partsFetched || partsInitialized) return;
    setPecasSelecionadas(apontamentoPecas.filter((item) => item.apontamento_id === apontamento.id).map((item) => ({
      id: item.id, peca_id: item.peca_id, descricao: item.descricao, codigo: item.codigo, unidade: item.unidade,
      preco: item.valor_unitario, foto_data_url: item.foto_data_url, quantidade: item.quantidade,
    })));
    setPartsInitialized(true);
  }, [apontamento, apontamentoPecas, partsFetched, partsInitialized]);

  useEffect(() => {
    if (!sourceQuote || apontamento || partsInitialized) return;
    setPecasSelecionadas(sourceQuote.itens.filter((item) => item.tipo === "produto").map((item) => ({ id: crypto.randomUUID(), peca_id: item.peca_id, descricao: item.nome, codigo: item.codigo, unidade: item.unidade, preco: item.valor_unitario, foto_data_url: item.foto_data_url, quantidade: item.quantidade })));
    setPartsInitialized(true);
  }, [apontamento, partsInitialized, sourceQuote]);

  const [parecidoHandled, setParecidoHandled] = useState(false);
  useEffect(() => {
    if (parecidoHandled || !draft?.parecidoId || !apontamentos.some((a) => a.id === draft.parecidoId)) return;
    setParecidoHandled(true);
    setParecidoInitial(draft.parecidoId);
    setParecidoOpen(true);
  }, [apontamentos, draft?.parecidoId, parecidoHandled]);

  const aplicarParecido = (origem: (typeof apontamentos)[number], opcoes: ParecidoOpcoes) => {
    const base = initialState(origem);
    if (origem.cliente_id !== form.cliente_id) escolhaManual.current = undefined;
    setForm((prev) => ({
      ...prev,
      cliente_id: origem.cliente_id,
      cliente_final: origem.cliente_final ?? "",
      usar_valores_cliente: escolhaValoresCliente(apontamento ? apontamento.usar_valores_cliente ?? false : undefined, temTabela(origem.cliente_id), escolhaManual.current),
      maquina_servico: origem.maquina_servico ?? "",
      numero_serie: origem.numero_serie ?? "",
      ...(opcoes.km ? { km_ida: base.km_ida, km_volta: base.km_volta } : {}),
      ...(opcoes.despesas ? { diaria_tipo: base.diaria_tipo, diaria_moeda: base.diaria_moeda, diaria_valor_usd: base.diaria_valor_usd, despesas_moeda: base.despesas_moeda, pedagio: base.pedagio, outras_despesas: base.outras_despesas, outras_despesas_descricao: base.outras_despesas_descricao } : {}),
      ...(opcoes.observacoes ? { observacoes: base.observacoes } : {}),
    }));
    toast.success("Dados do atendimento aplicados");
  };

  const recentIds = useMemo(() => {
    const ids: string[] = [];
    for (const a of apontamentos) {
      if (!ids.includes(a.cliente_id)) ids.push(a.cliente_id);
    }
    return ids.slice(0, 5);
  }, [apontamentos]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const payload = useMemo(() => {
    const t = (v: string) => (v ? v : null);
    const n = parseDecimalBR;
    return {
      data: form.data,
      cliente_id: form.cliente_id as string,
      cliente_final: form.cliente_final.trim() || null,
      usar_valores_cliente: form.usar_valores_cliente ?? false,
      maquina_servico: form.maquina_servico.trim() || null,
      numero_serie: (form.numero_serie ?? "").trim() || null,
      viagem_ida_saida: t(form.viagem_ida_saida),
      viagem_ida_chegada: t(form.viagem_ida_chegada),
      trabalho_inicio: t(form.trabalho_inicio),
      trabalho_fim: t(form.trabalho_fim),
      intervalo_inicio: t(form.intervalo_inicio),
      intervalo_fim: t(form.intervalo_fim),
      viagem_volta_saida: t(form.viagem_volta_saida),
      viagem_volta_chegada: t(form.viagem_volta_chegada),
      km_inicial: apontamento?.km_inicial ?? null,
      km_final: apontamento?.km_final ?? null,
      km_total: null,
      km_ida: n(form.km_ida),
      km_volta: n(form.km_volta),
      observacoes: form.observacoes.trim() || null,
      diaria_tipo: form.diaria_tipo,
      diaria_moeda: form.diaria_tipo !== "nenhuma" ? form.diaria_moeda : "BRL",
      diaria_valor_usd: form.diaria_tipo !== "nenhuma" && form.diaria_moeda === "USD" ? n(form.diaria_valor_usd) : null,
      despesas_moeda: form.despesas_moeda,
      pedagio: n(form.pedagio),
      outras_despesas: n(form.outras_despesas),
      outras_despesas_descricao: form.outras_despesas_descricao.trim() || null,
    };
  }, [form, apontamento?.km_inicial, apontamento?.km_final]);

  // One id for the whole form: saving again after a failure updates the same entry instead of creating another.
  const novoId = useRef(crypto.randomUUID());
  const conflitos = useMemo(() => {
    const id = apontamento?.id ?? novoId.current;
    const cliente = clientes.find(c => c.id === form.cliente_id) ?? null;
    return conflitosNaoConfirmados(detectarSobreposicoes([
      ...apontamentos.filter(a => a.id !== id),
      { ...payload, id, clientes: cliente, alertas_confirmados: form.alertas_confirmados },
    ]), id, form.alertas_confirmados);
  }, [payload, apontamento?.id, apontamentos, clientes, form.cliente_id, form.alertas_confirmados]);
  const totais = useMemo(() => calcularTotais(payload), [payload]);
  const validacoes = useMemo(() => validarApontamento(payload), [payload]);
  const validation = useMemo(() => apontamentoValidationSchema.safeParse(payload), [payload]);
  const tabelaEspecial = valorVigente(form.data, valores.filter((valor) => valor.cliente_id === form.cliente_id), form.cliente_id);
  const valorAtual = useMemo(() => valorVigente(form.data, valores, form.usar_valores_cliente ? form.cliente_id : null), [form.data, form.cliente_id, form.usar_valores_cliente, valores]);
  const financeiro = useMemo(() => calcularValoresPeriodo([payload], valores), [payload, valores]);
  const totalPecas = pecasSelecionadas.reduce((total, peca) => total + peca.preco * Number(peca.quantidade || 0), 0);
  const retornoKm = totais.km * (valorAtual?.valor_km ?? 0);

  const salvar = useMutation({
    mutationFn: async () => {
      assertApontamentoValid(payload);
      if (payload.diaria_moeda === "USD" && payload.diaria_valor_usd != null) lembrarValorDiariaUsd(form.diaria_valor_usd);
      const id = apontamento?.id ?? novoId.current;
      const saved = await saveApontamentoOffline({
        ...payload,
        alertas_confirmados: form.alertas_confirmados,
        id,
        sync_status: "pending",
        synced_at: null,
        external_row_id: apontamento?.external_row_id ?? null,
        user_id: apontamento?.user_id ?? null,
        ...(revisao ? { updated_at: revisao } : {}),
      });
      const parts = await saveApontamentoPecasOffline(id, pecasSelecionadas.map((part) => ({
        id: part.id,
        apontamento_id: id,
        peca_id: part.peca_id,
        descricao: part.descricao,
        codigo: part.codigo,
        unidade: part.unidade,
        valor_unitario: part.preco,
        quantidade: Number(part.quantidade),
        foto_data_url: part.foto_data_url,
      })));
      return { ...saved, queued: saved.queued || parts.queued };
    },
    onSuccess: async (result) => {
      clearDraft();
      queryClient.invalidateQueries({ queryKey: ["apontamentos"] });
      queryClient.invalidateQueries({ queryKey: ["apontamento"] });
      queryClient.invalidateQueries({ queryKey: ["apontamento-pecas"] });
      toast.success(
        result.queued
          ? "Salvo no aparelho — será enviado quando houver conexão"
          : apontamento
            ? "Apontamento atualizado"
            : "Apontamento salvo",
      );
      if (sourceAgenda && !sourceAgenda.concluido && window.confirm("Apontamento salvo. Marcar este agendamento como concluído?")) {
        await saveAgendamentoOffline({ id: sourceAgenda.id, cliente_id: sourceAgenda.cliente_id, data: sourceAgenda.data, data_fim: sourceAgenda.data_fim, horario: sourceAgenda.horario, maquina_servico: sourceAgenda.maquina_servico, observacoes: sourceAgenda.observacoes, concluido: true, updated_at: sourceAgenda.updated_at });
        await queryClient.invalidateQueries({ queryKey: ["agendamentos"] });
      }
      await navigate(destinoAposSalvarApontamento(retorno));
    },
    onError: (error) => toast.error(`Não foi possível salvar${errorReason(error)}`),
  });

  const excluir = useMutation({
    mutationFn: async () => {
      if (!apontamento) return;
      return deleteApontamentoOffline(apontamento.id, revisao);
    },
    onSuccess: (result) => {
      clearDraft();
      queryClient.invalidateQueries({ queryKey: ["apontamentos"] });
      toast.success(result?.queued ? "Exclusão salva no aparelho — será enviada quando houver conexão" : "Apontamento excluído");
      navigate({ to: "/historico" });
    },
    onError: (error) => toast.error(`Não foi possível excluir${errorReason(error)}`),
  });

  // Without the saved parts loaded, saving would erase them.
  const podeSalvar = Boolean(
    draftReady &&
    form.cliente_id &&
      form.data &&
      !validacoes.trabalhoIncompleto &&
      validation.success &&
      pecasSelecionadas.every((part) => typeof part.quantidade === "number" && part.quantidade > 0),
  );

  const step1Errors = useMemo<StepError[]>(() => {
    const errors: StepError[] = [];
    if (!form.data) errors.push({ anchor: "sec-cliente", message: "Informe a data" });
    if (!form.cliente_id) errors.push({ anchor: "sec-cliente", message: "Selecione o cliente" });
    errors.push(...pairErrors(form));
    if (validacoes.trabalhoHorariosIguais) errors.push({ anchor: "sec-trabalho", message: "O fim do trabalho deve ser diferente do início" });
    return errors;
  }, [form, validacoes.trabalhoHorariosIguais]);
  const errorFor = (anchor: string) => (showErrors ? step1Errors.filter((e) => e.anchor === anchor) : []);

  const continuar = () => {
    if (step1Errors.length) {
      setShowErrors(true);
      document.getElementById(step1Errors[0]!.anchor)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    onStepChange?.(2);
    window.scrollTo({ top: 0 });
  };

  const despesasPreenchidas = form.diaria_tipo !== "nenhuma" || Boolean(form.pedagio || form.outras_despesas || form.outras_despesas_descricao);
  const usd = usdDoApontamento(payload);
  const valorDoDia = financeiro.totalGeral + totalPecas;
  const diasComApontamento = new Set(apontamentos.map((item) => item.data));
  const doDia = apontamentos.filter((item) => item.data === form.data);
  // Editing: a day opens its own entry. Only "mudar a data" moves the open one.
  const irParaDia = (dia: string) => {
    if (!apontamento) { set("data", dia); return; }
    const outro = outroDoDia(apontamentos, dia, apontamento.id);
    if (outro) void navigate({ to: "/apontamento/$id", params: { id: outro.id }, search: retorno ? { retorno } : {} });
    else if (dia !== apontamento.data) void navigate({ to: "/novo", search: { data: dia, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined } });
  };
  const footerClass = "rodape-formulario sticky bottom-0 z-30 -mx-4 space-y-2 border-t border-border bg-card px-4 pt-3";

  return (
    <div className="space-y-5">
      {step === 1 ? <div className="-mx-4 -mt-[1.1rem] bg-header px-4 pb-4 text-header-foreground">
        <label className="press relative inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
          <Calendar className="h-4 w-4 text-header-muted" />{dataChipLabel(form.data)}<span className="font-normal text-header-muted">· {apontamento ? "mudar a data deste" : "escolher outra data"}</span>
          <input aria-label="Data" type="date" value={form.data} onChange={(e) => set("data", e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
        <div className="mt-1 grid grid-cols-7 gap-1.5" role="group" aria-label="Dias da semana">
          {semanaDe(form.data).map((dia) => {
            const data = new Date(`${dia}T12:00:00`);
            const escolhido = dia === form.data;
            return <button key={dia} type="button" aria-pressed={escolhido} aria-label={`${data.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" })}${diasComApontamento.has(dia) ? ", já tem apontamento" : ""}`} onClick={() => irParaDia(dia)} className={`flex min-h-[3.4rem] flex-col items-center justify-center rounded-xl ${escolhido ? "bg-header-foreground text-header" : "bg-header-foreground/15"}`}>
              <span className="text-xs">{data.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "")}</span><span className="font-display text-lg font-bold leading-tight">{data.getDate()}</span><span className={`mt-0.5 size-1 rounded-full ${diasComApontamento.has(dia) ? (escolhido ? "bg-success" : "bg-header-ok") : "bg-transparent"}`} />
            </button>;
          })}
        </div>
        {!apontamento && doDia[0] ? <button type="button" className="press mt-2 flex min-h-11 w-full items-center gap-2 rounded-xl bg-header-foreground/15 px-3 text-left text-sm" onClick={() => void navigate({ to: "/apontamento/$id", params: { id: doDia[0]!.id }, search: {} })}><span className="min-w-0 flex-1 truncate">Este dia já tem: {nomeCurto(doDia[0].clientes?.nome ?? "apontamento")}</span><span className="font-semibold">Abrir</span><ChevronRight className="h-4 w-4" /></button> : null}
        {apontamento && form.data === apontamento.data && doDia.length > 1 ? <p className="mt-2 text-xs text-header-muted">{doDia.length} apontamentos neste dia. Toque no dia de novo para ver o próximo.</p> : null}
        {apontamento && form.data !== apontamento.data ? <p role="status" className="mt-2 text-xs font-semibold">Ao salvar, este apontamento passa de {dataChipLabel(apontamento.data)} para {dataChipLabel(form.data)}.</p> : null}
      </div> : null}
      {step === 1 ? <ResumoDoDia horarios={payload} trabalho={totais.trabalho} viagem={totais.viagem} valor={valorDoDia} usd={usd} /> : null}

      {conflitos.length > 0 ? <div role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
        <p className="font-medium">Horário sobreposto — confira, mas você pode salvar.</p>
        {conflitos.map(c => { const outro = c.a.apontamentoId === (apontamento?.id ?? novoId.current) ? c.b : c.a; return <div key={`${c.assinatura}:${outro.tipo}`} className="mt-2">
          <p>{outro.cliente} · {outro.data.split("-").reverse().join("/")} · {outro.tipo} {outro.horario} · {c.minutos} minutos</p>
          <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => setForm(f => ({ ...f, alertas_confirmados: confirmarAlerta(f.alertas_confirmados, c.assinatura) }))}>Está certo, manter</Button>
        </div>; })}
      </div> : null}
      {step === 1 ? (
        <>
          <section id="sec-cliente" className="space-y-3">
            <ClienteSelect variant="card" clientes={clientes} value={form.cliente_id} onChange={(id) => {
              if (id !== form.cliente_id) escolhaManual.current = undefined;
              setForm((prev) => ({ ...prev, cliente_id: id, usar_valores_cliente: escolhaValoresCliente(apontamento ? apontamento.usar_valores_cliente ?? false : undefined, temTabela(id), escolhaManual.current) }));
            }} recentIds={recentIds} />
            <FloatingInput id="cliente-final" label="Cliente final (opcional)" value={form.cliente_final} onChange={(event) => set("cliente_final", event.target.value)} />
            {temTabelaCliente ? <div className="ios-group flex items-center justify-between gap-3 p-4"><Label htmlFor="usar-valores-cliente" className="leading-5"><span className="block">Valores especiais deste cliente</span>{tabelaEspecial ? <span className="block text-xs font-normal text-muted-foreground">Ex.: {formatCurrency(tabelaEspecial.valor_hora_trabalhada)}/h trabalho</span> : null}</Label><Switch id="usar-valores-cliente" checked={form.usar_valores_cliente ?? false} onCheckedChange={(checked) => { escolhaManual.current = checked; set("usar_valores_cliente", checked); }} /></div> : null}
            {editandoMaquina ? (
              <div className="ios-group space-y-3 p-3" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setEditandoMaquina(false); }}>
                <FloatingInput id="maquina" autoFocus label="Máquina / Serviço (opcional)" value={form.maquina_servico} onChange={(e) => set("maquina_servico", e.target.value)} />
                <FloatingInput id="numero-serie" label="Número de série (opcional)" maxLength={80} autoCapitalize="characters" value={form.numero_serie ?? ""} onChange={(e) => set("numero_serie", e.target.value)} />
              </div>
            ) : (
              <button type="button" onClick={() => setEditandoMaquina(true)} className="press ios-group flex min-h-[4.5rem] w-full items-center gap-3 p-4 text-left">
                <IconCircle icon={Wrench} />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-muted-foreground">Máquina / serviço</span>
                  <span className={`block truncate text-base font-bold ${form.maquina_servico ? "" : "font-medium text-muted-foreground"}`}>{form.maquina_servico || "Adicionar (opcional)"}</span>
                  {form.numero_serie ? <span className="block truncate text-sm text-muted-foreground">Nº de série {form.numero_serie}</span> : null}
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
              </button>
            )}
            {!apontamento && apontamentos.length ? (
              <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-sm font-semibold text-primary" onClick={() => { setParecidoInitial(undefined); setParecidoOpen(true); }}>
                <Copy className="h-4 w-4" /> Usar atendimento parecido
              </button>
            ) : null}
            {errorFor("sec-cliente").map((e) => <Warning key={e.message}>{e.message}</Warning>)}
          </section>

          <section className="space-y-2.5">
            <h2 className="px-1 text-sm font-semibold">Horários</h2>
            <div className="grid grid-cols-2 gap-2.5">
              {([
                { id: "sec-ida", icon: Car, title: "Ida", viagem: true, de: "viagem_ida_saida", ate: "viagem_ida_chegada", rotulos: ["Saída da ida", "Chegada da ida"], minutos: diffMinutes(payload.viagem_ida_saida, payload.viagem_ida_chegada) },
                { id: "sec-trabalho", icon: Wrench, title: "Trabalho", viagem: false, de: "trabalho_inicio", ate: "trabalho_fim", rotulos: ["Início do trabalho", "Fim do trabalho"], minutos: totais.trabalho },
                { id: "sec-intervalo", icon: Coffee, title: "Intervalo", viagem: false, de: "intervalo_inicio", ate: "intervalo_fim", rotulos: ["Início do intervalo", "Fim do intervalo"], minutos: diffMinutes(payload.intervalo_inicio, payload.intervalo_fim) },
                { id: "sec-volta", icon: Car, title: "Volta", viagem: true, de: "viagem_volta_saida", ate: "viagem_volta_chegada", rotulos: ["Saída da volta", "Chegada da volta"], minutos: diffMinutes(payload.viagem_volta_saida, payload.viagem_volta_chegada) },
              ] as const).map(({ id, icon, title, viagem, de, ate, rotulos, minutos }) => <CartaoHorario key={id} id={id} icon={icon} title={title} viagem={viagem} minutos={minutos ?? 0}>
                <TimeWheelField compact label={rotulos[0]} value={form[de]} onChange={(v) => set(de, v)} /><span aria-hidden className="text-muted-foreground">–</span><TimeWheelField compact label={rotulos[1]} value={form[ate]} onChange={(v) => set(ate, v)} />
              </CartaoHorario>)}
            </div>
            {["sec-ida", "sec-trabalho", "sec-intervalo", "sec-volta"].flatMap(errorFor).map((e) => <Warning key={e.message}>{e.message}</Warning>)}
            {validacoes.viagemIdaDiaSeguinte ? <Warning>A ida termina no dia seguinte? Total: {formatMinutes(diffMinutes(payload.viagem_ida_saida, payload.viagem_ida_chegada))}</Warning> : null}
            {validacoes.trabalhoDiaSeguinte ? <Warning>O trabalho termina no dia seguinte? Total: {formatMinutes(totais.trabalho)}</Warning> : null}
            {validacoes.jornadaLonga ? <Warning>Jornada acima de 16h. Confira os horários.</Warning> : null}
            {validacoes.intervaloInvalido ? <Warning>Intervalo fora da jornada ou maior que o trabalho. Não será descontado.</Warning> : null}
            {validacoes.viagemVoltaDiaSeguinte ? <Warning>A volta termina no dia seguinte? Total: {formatMinutes(diffMinutes(payload.viagem_volta_saida, payload.viagem_volta_chegada))}</Warning> : null}
          </section>

          <div className={footerClass}>
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
              <Button type="button" variant="outline" className="h-14 rounded-2xl text-base font-semibold" disabled={salvar.isPending || (!step1Errors.length && !podeSalvar)} onClick={() => { if (step1Errors.length) continuar(); else salvar.mutate(); }}>Salvar já</Button>
              <Button type="button" className="h-14 rounded-2xl text-base font-semibold" onClick={continuar}>Continuar <ChevronRight className="h-5 w-5" /></Button>
            </div>
          </div>
        </>
      ) : (
        <>
          <section>
            <SectionTitle icon={Gauge} title="Quilometragem" filled={Boolean(form.km_ida || form.km_volta)} hint="opcional" />
            <div className="ios-group grid grid-cols-2 gap-3 p-4">
              <FloatingInput id="km-ida" label="KM total ida" inputMode="decimal" value={form.km_ida} onChange={(event) => { if (isDecimalBRInput(event.target.value)) set("km_ida", event.target.value); }} />
              <FloatingInput id="km-volta" label="KM total volta" inputMode="decimal" value={form.km_volta} onChange={(event) => { if (isDecimalBRInput(event.target.value)) set("km_volta", event.target.value); }} />
            </div>
          </section>

          <section>
            <SectionTitle icon={Receipt} title="Despesas" filled={despesasPreenchidas} hint="opcional" />
            <div className="ios-group space-y-4 p-4">
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Alimentação</p>
                <div className="grid grid-cols-3 gap-2">
                  {(["almoco", "janta"] as const).map((refeicao) => (
                    <Label key={refeicao} htmlFor={`refeicao-${refeicao}`} className="ios-field flex min-h-12 min-w-0 cursor-pointer items-center justify-center gap-2 border px-2 text-xs min-[390px]:text-sm">
                      <Checkbox
                        id={`refeicao-${refeicao}`}
                        checked={form.diaria_tipo === "inteira" || form.diaria_tipo === (refeicao === "almoco" ? "meia" : "janta")}
                        onCheckedChange={(checked) => set("diaria_tipo", selecionarRefeicao(form.diaria_tipo, refeicao, checked === true))}
                        className="h-5 w-5 shrink-0"
                      />
                      {refeicao === "almoco" ? "Almoço" : "Janta"}
                    </Label>
                  ))}
                  <Label htmlFor="refeicao-diaria" className="ios-field flex min-h-12 min-w-0 cursor-pointer items-center justify-center gap-2 border px-2 text-xs min-[390px]:text-sm">
                    <Checkbox id="refeicao-diaria" checked={form.diaria_tipo === "diaria"} onCheckedChange={(checked) => set("diaria_tipo", selecionarDiaria(checked === true))} className="h-5 w-5 shrink-0" />
                    Diária
                  </Label>
                </div>
              </div>
              {form.diaria_tipo !== "nenhuma" ? <div className="space-y-3">
                <div className="flex min-h-11 items-center justify-between gap-3">
                  <span className="text-sm font-medium">Moeda da diária</span>
                  <div className="grid grid-cols-2 rounded-xl bg-secondary p-1" role="group" aria-label="Moeda da diária">
                    {(["BRL", "USD"] as const).map((moeda) => <Button key={moeda} type="button" variant={form.diaria_moeda === moeda ? "default" : "ghost"} size="sm" className="h-9 rounded-lg px-4" aria-pressed={form.diaria_moeda === moeda} onClick={() => setForm((prev) => ({
                      ...prev,
                      diaria_moeda: moeda,
                      diaria_valor_usd: moeda === "USD" ? prev.diaria_valor_usd || String(valorDiariaUsdInicial({
                        data: prev.data,
                        valores,
                        clienteId: prev.cliente_id,
                        usarValoresCliente: prev.usar_valores_cliente,
                        ultimoValor: ultimoValorDiariaUsd(),
                      })) : prev.diaria_valor_usd,
                    }))}>{moeda === "BRL" ? "R$" : "US$"}</Button>)}
                  </div>
                </div>
                {form.diaria_moeda === "USD" ? <>
                  <FloatingInput id="diaria-valor-usd" label="Valor da diária US$" inputMode="decimal" value={form.diaria_valor_usd} onChange={(event) => { if (isDecimalBRInput(event.target.value)) set("diaria_valor_usd", event.target.value); }} />
                  <p className="text-xs text-muted-foreground">A conversão para R$ será feita no relatório.</p>
                </> : null}
              </div> : null}
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-medium">Moeda das despesas</span>
                <div className="grid grid-cols-2 rounded-xl bg-secondary p-1" role="group" aria-label="Moeda das despesas">
                  {(["BRL", "USD"] as const).map((moeda) => <Button key={moeda} type="button" variant={form.despesas_moeda === moeda ? "default" : "ghost"} size="sm" className="h-9 rounded-lg px-4" aria-pressed={form.despesas_moeda === moeda} onClick={() => set("despesas_moeda", moeda)}>{moeda === "BRL" ? "R$" : "US$"}</Button>)}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <FloatingInput id="pedagio" label={`Pedágio (${form.despesas_moeda === "USD" ? "US$" : "R$"})`} inputMode="decimal" value={form.pedagio} onChange={(event) => { if (isDecimalBRInput(event.target.value)) set("pedagio", event.target.value); }} />
                <FloatingInput id="outras-despesas" label={`Outras despesas (${form.despesas_moeda === "USD" ? "US$" : "R$"})`} inputMode="decimal" value={form.outras_despesas} onChange={(event) => { if (isDecimalBRInput(event.target.value)) set("outras_despesas", event.target.value); }} />
              </div>
              {form.despesas_moeda === "USD" ? <p className="text-xs text-muted-foreground">A conversão para R$ será feita no relatório.</p> : null}
              <FloatingInput id="outras-despesas-descricao" label="Descrição (opcional)" value={form.outras_despesas_descricao} onChange={(event) => set("outras_despesas_descricao", event.target.value)} />
            </div>
          </section>

          <section>
            <SectionTitle icon={Package} title="Peças utilizadas" filled={pecasSelecionadas.length > 0} hint="opcional" />
            <div className="ios-group space-y-4 p-4">
              <PartPicker catalog={pecas} selectedId={pecaId} onSelectedIdChange={setPecaId} items={pecasSelecionadas} onItemsChange={setPecasSelecionadas} emptyText="Nenhuma peça vinculada a este apontamento." />
            </div>
          </section>

          <section>
            <SectionTitle icon={StickyNote} title="Observações" filled={Boolean(form.observacoes.trim())} hint="opcional" />
            <div className="ios-group p-4">
              <FloatingTextarea label="Observações" value={form.observacoes} onChange={(e) => set("observacoes", e.target.value)} rows={10} className="min-h-56 leading-relaxed" placeholder=" " />
            </div>
          </section>

          <ResumoDoDia horarios={payload} trabalho={totais.trabalho} viagem={totais.viagem} valor={valorDoDia} usd={usd} />
          {totais.km > 0 ? <p className="flex justify-between px-1 text-sm"><span className="text-muted-foreground">{totais.km} km rodados</span><span className="font-semibold tabular-nums">{formatCurrency(retornoKm)}</span></p> : null}
          <p className="text-xs text-muted-foreground">Tabela: {form.usar_valores_cliente && temTabelaCliente ? "Especial do cliente" : "Padrão"}</p>

          {apontamento ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="h-12 w-full rounded-2xl text-destructive" disabled={excluir.isPending}>
                  Excluir apontamento
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="mx-4 w-[calc(100%-2rem)] max-w-sm rounded-2xl">
                <AlertDialogHeader>
                  <AlertDialogTitle>Excluir este apontamento?</AlertDialogTitle>
                  <AlertDialogDescription>Você pode recuperar em Mais → Lixeira.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={() => excluir.mutate()}>
                    Excluir
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}

          <div className={footerClass}>
            <div className="flex items-baseline justify-between gap-3"><span className="text-sm text-muted-foreground">Total do dia{usd > 0 ? <span className="block text-xs">US$ convertido no relatório</span> : null}</span><span className="text-right"><span className="font-display text-xl font-bold tabular-nums">{formatCurrency(valorDoDia)}</span>{usd > 0 ? <span className="block text-sm font-semibold text-success tabular-nums">+ {formatUsd(usd)}</span> : null}</span></div>
            {!validation.success ? <Warning>{validation.error.issues[0]?.message}</Warning> : null}
            {!podeSalvar && validation.success ? <p className="text-center text-xs text-muted-foreground">{draftReady ? "Confira o atendimento na etapa 1 e as quantidades das peças." : "Carregando as peças deste apontamento…"}</p> : null}
            <Button className="h-14 w-full rounded-2xl text-base font-semibold" disabled={!podeSalvar || salvar.isPending} onClick={() => salvar.mutate()}>
              {apontamento ? "Salvar alterações" : "Salvar apontamento"}
            </Button>
          </div>
        </>
      )}

      <ParecidoSheet open={parecidoOpen} onOpenChange={setParecidoOpen} apontamentos={apontamentos} initialId={parecidoInitial} onApply={aplicarParecido} />
    </div>
  );
}
