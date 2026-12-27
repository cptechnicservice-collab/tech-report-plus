import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileText, Image as ImageIcon, Search, Wrench } from "lucide-react";
import { ArquivoComprovante, ArquivoImagem } from "@/components/ArquivoImagem";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchApontamentoPecas } from "@/lib/apontamento-pecas";
import { calcularTotais, fetchApontamentos, formatDateBR, normalizeTime } from "@/lib/apontamentos";
import { formatDuracao } from "@/lib/duracao-format";
import { agruparMaquinas, filtrarMaquinas, locaisDaMaquina, pecasDaMaquina, type MaquinaGrupo } from "@/lib/maquinas";
import { apontamentosEmRelatorios, fetchRelatorioSalvo, fetchRelatoriosComApontamentos, type AnexoDespesa, type RelatorioSalvo } from "@/lib/relatorios";

export const Route = createFileRoute("/_authenticated/maquinas")({
  validateSearch: (search: Record<string, unknown>): { q?: string; cliente?: string; maquina?: string } => ({
    ...(typeof search["q"] === "string" && search["q"] ? { q: search["q"] } : {}),
    ...(typeof search["cliente"] === "string" && search["cliente"] ? { cliente: search["cliente"] } : {}),
    ...(typeof search["maquina"] === "string" && search["maquina"] ? { maquina: search["maquina"] } : {}),
  }),
  head: () => ({ meta: [
    { title: "Histórico de máquinas — CP TECHNIC Horas" },
    { name: "description", content: "Consulta técnica por máquina, série, cliente pagador e local de atendimento." },
    { property: "og:title", content: "Histórico de máquinas — CP TECHNIC Horas" },
    { property: "og:description", content: "Histórico técnico privado derivado dos apontamentos já registrados." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Maquinas,
});

function horario(inicio: string | null, fim: string | null) {
  return inicio && fim ? `${normalizeTime(inicio)}–${normalizeTime(fim)}` : "Horário não informado";
}

function FichaMaquina({ grupo, pecas, vinculos }: { grupo: MaquinaGrupo; pecas: Parameters<typeof pecasDaMaquina>[1]; vinculos: ReturnType<typeof apontamentosEmRelatorios> }) {
  const [arquivosAbertos, setArquivosAbertos] = useState(false);
  const [comprovante, setComprovante] = useState<string | null>(null);
  const pecasDoGrupo = pecasDaMaquina(grupo, pecas);
  const relacionados = [...new Map(grupo.apontamentos.map((item) => vinculos.get(item.id)).filter((item): item is { relatorioId: string; numero_relatorio: string } => Boolean(item)).map((item) => [item.relatorioId, item])).values()];
  const detalhesQuery = useQuery({
    queryKey: ["maquina-comprovantes", grupo.chave, relacionados.map((item) => item.relatorioId).join(",")],
    enabled: arquivosAbertos && relacionados.length > 0,
    networkMode: "always",
    queryFn: async () => Promise.all(relacionados.map(async (item) => {
      try { return await fetchRelatorioSalvo(item.relatorioId); } catch { return null; }
    })),
  });
  const completos = (detalhesQuery.data ?? []).filter((item): item is RelatorioSalvo => Boolean(item));
  const anexos = completos.flatMap((relatorio) => relatorio.despesas_snapshot.flatMap((despesa) => (despesa.anexos ?? []).map((anexo: AnexoDespesa, index) => ({
    chave: `${relatorio.id}-${despesa.id}-${index}`,
    ref: typeof anexo === "string" ? anexo : anexo.conteudo,
    tipo: typeof anexo === "string" ? "imagem" : anexo.tipo,
    nome: typeof anexo === "string" ? despesa.descricao : anexo.nome,
  }))));
  const locais = locaisDaMaquina(grupo);

  return <>
    <section className="ios-group space-y-2 p-4" aria-label="Identificação da máquina">
      <p className="flex items-center gap-2 text-sm font-semibold"><Wrench className="h-5 w-5 text-primary" />{grupo.identificacao}</p>
      <p className="text-sm text-muted-foreground">{grupo.serie ? `Nº de série ${grupo.serie}` : "Sem número de série · registros mantidos separados"}</p>
      <p className="text-xs leading-snug text-muted-foreground">Pagador: {[...new Set(grupo.apontamentos.map((item) => item.clientes?.nome ?? "Cliente não informado"))].join(" · ")}</p>
      <p className="text-xs leading-snug text-muted-foreground">Local de atendimento: {locais.length ? locais.join(" · ") : "Não informado no apontamento"}</p>
    </section>

    <Section title="Atendimentos" hint={`${grupo.apontamentos.length} registro(s)`}>
      <ol className="divide-y divide-border">{grupo.apontamentos.map((item) => {
        const relatorio = vinculos.get(item.id);
        const pecasDoDia = pecasDoGrupo.filter((peca) => peca.apontamento_id === item.id);
        const totais = calcularTotais(item);
        return <li key={item.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold">{formatDateBR(item.data)}</p><p className="mt-1 text-xs text-muted-foreground">Pagador: {item.clientes?.nome ?? "Não informado"}</p>{item.cliente_final ? <p className="text-xs text-muted-foreground">Local: {item.cliente_final}</p> : null}</div><Link to="/apontamento/$id" params={{ id: item.id }} className="press inline-flex min-h-11 shrink-0 items-center rounded-xl border border-border px-3 text-xs font-semibold text-primary">Abrir</Link></div>
          <div className="grid grid-cols-2 gap-2 text-xs"><p className="rounded-xl bg-muted p-2"><span className="block text-muted-foreground">Trabalho</span><span className="mt-1 block font-medium">{horario(item.trabalho_inicio, item.trabalho_fim)}</span><span className="mt-1 block text-muted-foreground">{formatDuracao(totais.trabalho)}</span></p><p className="rounded-xl bg-muted p-2"><span className="block text-muted-foreground">Viagem</span><span className="mt-1 block font-medium">{horario(item.viagem_ida_saida, item.viagem_ida_chegada)}</span></p></div>
          {item.maquina_servico ? <p className="text-sm leading-snug"><span className="text-muted-foreground">Serviço / máquina: </span>{item.maquina_servico}</p> : null}
          {pecasDoDia.length ? <div><p className="text-xs font-semibold text-muted-foreground">Peças</p><ul className="mt-1 space-y-1 text-sm">{pecasDoDia.map((peca) => <li key={peca.id} className="flex items-center gap-2">{peca.foto_data_url ? <ArquivoImagem refValue={peca.foto_data_url} alt={`Foto de ${peca.descricao}`} className="h-10 w-10 shrink-0 rounded-lg object-cover" /> : null}<span className="min-w-0 flex-1 break-words">{peca.descricao}</span><span className="shrink-0 text-xs text-muted-foreground">{peca.quantidade} {peca.unidade}</span></li>)}</ul></div> : null}
          {relatorio ? <Link to="/relatorio" search={{ relatorio: relatorio.relatorioId }} className="press flex min-h-11 items-center gap-2 rounded-xl bg-secondary px-3 text-xs font-semibold text-primary"><FileText className="h-4 w-4" />{relatorio.numero_relatorio}<ChevronRight className="ml-auto h-4 w-4" /></Link> : null}
        </li>;
      })}</ol>
    </Section>

    <Section title="Comprovantes dos relatórios relacionados" hint="carregados só ao abrir">
      <p className="text-xs text-muted-foreground">Estes anexos pertencem aos relatórios relacionados, não são evidência exclusiva desta máquina.</p>
      <Button type="button" variant="outline" className="h-12 w-full rounded-xl" aria-expanded={arquivosAbertos} onClick={() => setArquivosAbertos((aberto) => !aberto)}><ImageIcon className="mr-2 h-5 w-5" />{arquivosAbertos ? "Ocultar arquivos" : "Mostrar fotos e comprovantes"}</Button>
      {arquivosAbertos ? <div className="space-y-3">
        {detalhesQuery.isLoading ? <p className="text-sm text-muted-foreground">Carregando comprovantes do cache…</p> : null}
        {anexos.length === 0 && !detalhesQuery.isLoading ? <p className="text-sm text-muted-foreground">Nenhum comprovante disponível nos relatórios relacionados.</p> : null}
        <div className="grid grid-cols-3 gap-2">{anexos.map((anexo) => <button key={anexo.chave} type="button" className="press flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-border p-1 text-center text-xs" onClick={() => setComprovante(anexo.ref)} aria-label={`Abrir comprovante ${anexo.nome}`}>
          {anexo.tipo === "pdf" ? <FileText className="h-8 w-8 text-primary" /> : <ArquivoImagem refValue={anexo.ref} alt={anexo.nome} className="h-16 w-full rounded-lg object-cover" />}<span className="line-clamp-2 break-words">{anexo.nome}</span>
        </button>)}</div>
      </div> : null}
    </Section>
    {comprovante ? <ArquivoComprovante refValue={comprovante} onClose={() => setComprovante(null)} /> : null}
  </>;
}

function Maquinas() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const apontamentosQuery = useQuery({ queryKey: ["apontamentos"], queryFn: fetchApontamentos, networkMode: "always" });
  const pecasQuery = useQuery({ queryKey: ["apontamento-pecas"], queryFn: fetchApontamentoPecas, networkMode: "always", enabled: Boolean(search.maquina) });
  const relatoriosQuery = useQuery({ queryKey: ["relatorios-apontamentos"], queryFn: fetchRelatoriosComApontamentos, networkMode: "always" });
  const grupos = useMemo(() => agruparMaquinas(apontamentosQuery.data ?? []), [apontamentosQuery.data]);
  const filtrados = useMemo(() => filtrarMaquinas(grupos, search.q ?? "", search.cliente ?? ""), [grupos, search.q, search.cliente]);
  const grupo = grupos.find((item) => item.chave === search.maquina);
  const vinculos = useMemo(() => apontamentosEmRelatorios(relatoriosQuery.data ?? []), [relatoriosQuery.data]);
  const atualizar = (patch: Partial<{ q: string; cliente: string; maquina: string }>) => void navigate({ to: "/maquinas", search: { ...search, ...patch }, replace: true });

  if (grupo) return <PageShell title={grupo.identificacao} subtitle={grupo.serie ? `Nº de série ${grupo.serie}` : "Sem número de série"} onBack={() => atualizar({ maquina: "" })}>
    <FichaMaquina grupo={grupo} pecas={pecasQuery.data ?? []} vinculos={vinculos} />
    <p className="px-1 text-xs leading-snug text-muted-foreground">Sem conexão, a ficha pode mostrar cópias guardadas no aparelho, possivelmente desatualizadas.</p>
  </PageShell>;

  return <PageShell title="Máquinas" subtitle={`${filtrados.length} ficha(s) · consulta somente leitura`} backTo="/mais">
    <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input value={search.q ?? ""} onChange={(event) => atualizar({ q: event.target.value, maquina: "" })} placeholder="Cliente, local, máquina ou série" className="h-12 rounded-xl bg-card pl-9" aria-label="Pesquisar máquinas" /></div>
    {search.cliente ? <div className="flex items-center justify-between gap-2 rounded-xl bg-secondary px-3 py-2 text-xs"><span className="min-w-0 break-words">Filtrando pelo cliente selecionado</span><Button type="button" variant="ghost" size="sm" className="h-9 shrink-0" onClick={() => atualizar({ cliente: "" })}>Limpar</Button></div> : null}
    {apontamentosQuery.isLoading ? <p className="ios-group p-4 text-sm text-muted-foreground">Carregando apontamentos guardados…</p> : apontamentosQuery.isError ? <p className="ios-group p-4 text-sm text-muted-foreground">Não foi possível consultar os apontamentos nem encontrar uma cópia local. Abra o Histórico com conexão para atualizar os dados.</p> : apontamentosQuery.data?.length === 0 ? <p className="ios-group p-4 text-sm text-muted-foreground">Nenhum apontamento disponível neste aparelho. A consulta não cria registros; abra o Histórico com conexão para carregar os dados.</p> : filtrados.length === 0 ? <p className="ios-group p-4 text-sm text-muted-foreground">Nenhuma máquina encontrada com estes filtros. Registros sem série ficam separados e não são agrupados por semelhança.</p> : <ul className="ios-group divide-y divide-border">{filtrados.map((item) => <li key={item.chave}><Link to="/maquinas" search={{ maquina: item.chave }} className="press flex min-h-16 items-center gap-3 px-4 py-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-icon-bg text-primary"><Wrench className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{item.identificacao}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.serie ? `Nº de série ${item.serie}` : "Sem número de série · registro separado"}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.apontamentos.length} atendimento(s) · {item.apontamentos[0]?.clientes?.nome ?? "Cliente não informado"}</span></span><ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" /></Link></li>)}</ul>}
    <p className="px-1 text-xs leading-snug text-muted-foreground">Mesma série com pagadores ou locais diferentes permanece separada até existir cadastro explícito de máquinas; mudanças não são associadas automaticamente.</p>
    <p className="px-1 text-xs leading-snug text-muted-foreground">Sem conexão, a lista pode mostrar cópias guardadas no aparelho, possivelmente desatualizadas.</p>
  </PageShell>;
}
