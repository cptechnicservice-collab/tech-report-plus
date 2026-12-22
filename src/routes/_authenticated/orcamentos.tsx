import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Clock3, Copy, FileText, Plus, Search, Send, Trash2, Wrench } from "lucide-react";
import { toast } from "sonner";

import { PageShell, Section } from "@/components/PageShell";
import { TechnicalQuoteButton } from "@/components/TechnicalQuoteButton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateBR, normalizeSearchText } from "@/lib/apontamentos";
import { formatCurrency } from "@/lib/financeiro";
import { deleteOrcamentoOffline, saveOrcamentoOffline, saveRelatorioOffline } from "@/lib/offline";
import { corrigirFinanceiroDoOrcamento, financeiroDoOrcamento, fetchOrcamentos, fetchOrcamento, proximoNumeroOrcamento, type OrcamentoStatus } from "@/lib/orcamentos";
import { nomeCurto } from "@/lib/pendencias";
import { generateQuotePdf } from "@/lib/pdf-report";
import { fetchPecas, fetchPeca } from "@/lib/pecas";
import { buscarClienteDoRelatorio, fetchRelatorioSalvo, fetchRelatoriosSalvos, numeroRelatorio } from "@/lib/relatorios";

export const Route = createFileRoute("/_authenticated/orcamentos")({
  head: () => ({ meta: [
    { title: "Orçamentos — CP TECHNIC Horas" },
    { name: "description", content: "Crie, acompanhe e compartilhe orçamentos de produtos e serviços." },
    { property: "og:title", content: "Orçamentos — CP TECHNIC Horas" },
    { property: "og:description", content: "Orçamentos privados de produtos e serviços." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: OrcamentosPage,
});

const statusInfo: Record<OrcamentoStatus, { label: string; className: string }> = {
  rascunho: { label: "Rascunho", className: "bg-muted text-muted-foreground" },
  enviado: { label: "Enviado", className: "bg-info/15 text-info" },
  aprovado: { label: "Aprovado", className: "bg-success/15 text-success" },
  recusado: { label: "Recusado", className: "bg-destructive/10 text-destructive" },
  aguardando_confirmacao: { label: "Aguardando confirmação", className: "bg-highlight text-highlight-foreground" },
  concluido: { label: "Concluído", className: "bg-success/15 text-success" },
};

function OrcamentosPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: orcamentos = [], isLoading } = useQuery({ queryKey: ["orcamentos"], queryFn: fetchOrcamentos });
  const { data: pecas = [] } = useQuery({ queryKey: ["pecas"], queryFn: fetchPecas });
  const { data: relatorios = [] } = useQuery({ queryKey: ["relatorios-salvos"], queryFn: fetchRelatoriosSalvos });
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState<string | null>(null);
  const [status, setStatus] = useState<"todos" | OrcamentoStatus>("todos");
  const list = useMemo(() => orcamentos.filter((item) => (status === "todos" || item.status === status) && normalizeSearchText(item.cliente_snapshot.nome).includes(normalizeSearchText(busca))), [busca, orcamentos, status]);
  const remove = useMutation({ mutationFn: deleteOrcamentoOffline, onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["orcamentos"] }); toast.success("Orçamento excluído"); } });
  const withCatalogPhotos = async (summary: (typeof orcamentos)[number]) => {
    const item = await fetchOrcamento(summary.id);
    return { ...item, itens: await Promise.all(item.itens.map(async (entry) => {
      if (entry.foto_data_url) return entry;
      const part = pecas.find((peca) => peca.id === entry.peca_id || (entry.codigo && peca.codigo === entry.codigo));
      if (!part) return entry;
      try { return { ...entry, foto_data_url: (await fetchPeca(part.id)).foto_data_url }; }
      catch { return entry; }
    })) };
  };
  const duplicate = useMutation({
    mutationFn: async (id: string) => {
      const original = orcamentos.find((item) => item.id === id);
      const source = original ? await withCatalogPhotos(original) : undefined;
      if (!source) throw new Error("Orçamento não encontrado");
      const newId = crypto.randomUUID();
      const { created_at: _created, updated_at: _updated, user_id: _user, itens: sourceItems, ...copy } = source;
      return saveOrcamentoOffline({ ...copy, id: newId, numero: proximoNumeroOrcamento(orcamentos), status: "rascunho", itens: sourceItems.map(({ created_at: _ic, updated_at: _iu, user_id: _ii, ...item }) => ({ ...item, id: crypto.randomUUID(), orcamento_id: newId })) });
    },
    onSuccess: (result) => { void queryClient.invalidateQueries({ queryKey: ["orcamentos"] }); void navigate({ to: "/orcamento", search: { id: result.record.id } }); toast.success("Orçamento duplicado"); },
  });
  const sendToReports = useMutation({
    mutationFn: async (item: (typeof orcamentos)[number]) => {
      const existing = relatorios.find((report) => report.source_orcamento_id === item.id);
      if (existing) {
        const complete = await fetchRelatorioSalvo(existing.id);
        const atual = complete.financeiro_snapshot;
        if (atual.horasTrabalhadas === 0 && atual.horasViagem === 0 && atual.km === 0) {
          const source = await withCatalogPhotos(item);
          const result = await saveRelatorioOffline(corrigirFinanceiroDoOrcamento(complete, source.itens));
          return { existing: true, result };
        }
        return { existing: true, result: { record: complete, queued: false } };
      }
      const source = await withCatalogPhotos(item);
      const financeiro = financeiroDoOrcamento(source.itens);
      const cliente = await buscarClienteDoRelatorio(source.cliente_snapshot);
      const reportId = crypto.randomUUID();
      const products = source.itens.filter((entry) => entry.tipo === "produto").map((entry) => ({
        id: entry.peca_id ?? entry.id,
        descricao: entry.nome,
        codigo: entry.codigo,
        unidade: entry.unidade,
        preco: entry.valor_unitario,
        foto_data_url: entry.foto_data_url,
        quantidade: entry.quantidade,
      }));
      const result = await saveRelatorioOffline({
        id: reportId,
        numero_relatorio: numeroRelatorio(reportId),
        cliente_id: item.cliente_id,
        cliente_nome: cliente.nome,
        inicio: item.data,
        fim: item.data,
        total_servicos: financeiro.totalGeral,
        total_pecas: source.total_produtos,
        total_geral: source.total,
        cliente_snapshot: structuredClone(cliente),
        apontamentos_snapshot: [],
        valores_snapshot: [],
        pecas_snapshot: products,
        financeiro_snapshot: financeiro,
        observacao_relatorio: item.observacoes ?? `Criado a partir do orçamento nº ${item.numero}.`,
        despesas_snapshot: [],
        total_despesas: 0,
        desconto: source.subtotal - source.total,
        status_relatorio: "pendente",
        pagamento_status: "pendente",
        valor_recebido: 0,
        data_recebimento: null,
        forma_pagamento: null,
        source_orcamento_id: item.id,
      });
      return { existing: false, result };
    },
    onSuccess: ({ existing, result }) => {
      void queryClient.invalidateQueries({ queryKey: ["relatorios-salvos"] });
      toast.success(existing ? "Este orçamento já está nos relatórios salvos" : result.queued ? "Relatório salvo no aparelho" : "Enviado para Relatórios salvos");
      void navigate({ to: "/relatorios-salvos" });
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível enviar para Relatórios salvos"),
  });
  return (
    <PageShell title="Orçamentos" subtitle={`${orcamentos.length} documento(s)`} backTo="/mais" action={<Button asChild className="rounded-full px-4"><Link to="/orcamento" search={{ id: undefined }}><Plus className="mr-1 h-5 w-5" />Novo</Link></Button>}>
      <TechnicalQuoteButton />
      <Button asChild variant="outline" className="h-12 w-full rounded-xl"><Link to="/orcamento-horas"><Clock3 className="mr-2 h-5 w-5" />Orçamento Horas</Link></Button>
      <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" /><Input value={busca} onChange={(event) => setBusca(event.target.value)} placeholder="Buscar cliente" className="h-14 rounded-xl bg-card pl-12 shadow-card" /></div>
      <div className="flex gap-2 overflow-x-auto pb-1">{(["todos", "rascunho", "enviado", "aprovado", "recusado", "aguardando_confirmacao", "concluido"] as const).map((value) => <Button key={value} size="sm" variant={status === value ? "default" : "outline"} className="shrink-0 rounded-full" onClick={() => setStatus(value)}>{value === "todos" ? "Todos" : statusInfo[value].label}</Button>)}</div>
      {isLoading ? <p className="text-sm text-muted-foreground">Carregando...</p> : list.length === 0 ? <div className="ios-group px-5 py-10 text-center"><FileText className="mx-auto h-9 w-9 text-muted-foreground" /><p className="mt-3 font-semibold">Nenhum orçamento</p></div> : <Section title="Documentos"><ul className="-my-3 divide-y divide-border">{list.map((item) => <li key={item.id} className="py-3">
        <div className="flex items-center gap-1"><Link to="/orcamento" search={{ id: item.id }} className="press flex min-w-0 flex-1 items-center justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{nomeCurto(item.cliente_snapshot.nome)}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">Nº {item.numero} · {formatDateBR(item.data)}</p><span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${statusInfo[item.status].className}`}>{statusInfo[item.status].label}</span></div><p className="shrink-0 font-bold tabular-nums">{formatCurrency(item.total)}</p></Link>
          <Button type="button" variant="ghost" size="icon" className="-mr-2 h-11 w-11 shrink-0" aria-expanded={aberto === item.id} aria-label={`Ações do orçamento ${item.numero}`} onClick={() => setAberto(aberto === item.id ? null : item.id)}><ChevronDown className={`h-5 w-5 transition-transform ${aberto === item.id ? "rotate-180" : ""}`} /></Button></div>
      {aberto === item.id ? <div className="mt-3 grid grid-cols-2 gap-2"><Button variant="outline" className="h-11 rounded-xl" onClick={() => void withCatalogPhotos(item).then(generateQuotePdf).catch(() => toast.error("Não foi possível gerar o PDF"))}><FileText className="mr-2 h-4 w-4" />PDF</Button><Button variant="outline" className="h-11 rounded-xl" onClick={() => duplicate.mutate(item.id)}><Copy className="mr-2 h-4 w-4" />Duplicar</Button><Button variant="outline" className="col-span-2 h-11 rounded-xl" disabled={sendToReports.isPending} onClick={() => sendToReports.mutate(item)}>{relatorios.some((report) => report.source_orcamento_id === item.id) ? <Check className="mr-2 h-4 w-4" /> : <Send className="mr-2 h-4 w-4" />}{relatorios.some((report) => report.source_orcamento_id === item.id) ? "Abrir em Relatórios salvos" : "Enviar para Relatórios salvos"}</Button>{item.status === "aprovado" ? <Button asChild variant="outline" className="col-span-2 h-11 rounded-xl"><Link to="/novo" search={{ data: undefined, cliente: item.cliente_id ?? undefined, servico: item.itens.map((entry) => entry.nome).join(", "), agenda: undefined, orcamento: item.id }}><Wrench className="mr-2 h-4 w-4" />Gerar apontamento</Link></Button> : null}<AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" className="col-span-2 h-11 rounded-xl text-destructive"><Trash2 className="mr-2 h-4 w-4" />Excluir</Button></AlertDialogTrigger><AlertDialogContent className="max-w-[calc(100%-2rem)] rounded-2xl"><AlertDialogHeader><AlertDialogTitle>Excluir orçamento?</AlertDialogTitle><AlertDialogDescription>O orçamento {item.numero} será removido.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction className="bg-destructive text-destructive-foreground" onClick={() => remove.mutate(item.id)}>Excluir</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></div> : null}
      </li>)}</ul></Section>}
    </PageShell>
  );
}
