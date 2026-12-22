import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { analisarBackup, BACKUP_TABLES, buscarTabelasBackup, exportarBackup, parseBackup, restaurarBackup, type AnaliseBackup, type BackupData } from "@/lib/backup";
import { getOfflineQueueStatus } from "@/lib/offline.queue";
import { shareOrDownloadBlob } from "@/lib/pdf-report.utils";

const nomes: Record<string, string> = {
  clientes: "Clientes", valores_vigencia: "Valores", pecas: "Peças", apontamentos: "Apontamentos",
  apontamento_pecas: "Peças dos apontamentos", orcamentos: "Orçamentos", orcamento_itens: "Itens dos orçamentos",
  relatorios_salvos: "Relatórios salvos", recebimentos_avulsos: "Recebimentos avulsos", agendamentos: "Agenda",
  lembretes: "Lembretes", dados_empresa: "Dados da empresa",
};

export const Route = createFileRoute("/_authenticated/backup")({
  head: () => ({ meta: [
    { title: "Backup dos dados — CP TECHNIC Horas" },
    { name: "description", content: "Exporte todos os dados e restaure somente registros ausentes." },
    { property: "og:title", content: "Backup dos dados — CP TECHNIC Horas" },
    { property: "og:description", content: "Cópia privada completa com restauração segura." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Backup,
});

function Backup() {
  const queryClient = useQueryClient();
  const [incluirArquivos, setIncluirArquivos] = useState(false);
  const [carregandoArquivo, setCarregandoArquivo] = useState(false);
  const [selecionado, setSelecionado] = useState<{ backup: BackupData; analise: AnaliseBackup; nome: string } | null>(null);
  const exportar = useMutation({
    mutationFn: async () => {
      const pendencias = await getOfflineQueueStatus();
      if (pendencias.pending > 0) toast.warning(`${pendencias.pending} item(ns) ainda não sincronizado(s): sincronize antes para um backup completo.`);
      const resultado = await exportarBackup(incluirArquivos);
      const blob = new Blob([JSON.stringify(resultado.backup)], { type: "application/json" });
      await shareOrDownloadBlob(blob, `cp-technic-backup-${new Date().toISOString().slice(0, 10)}.json`, "Backup CP TECHNIC");
      return resultado.falhasArquivos;
    },
    onSuccess: falhas => toast.success(falhas ? `Backup exportado; ${falhas} arquivo(s) não puderam ser incluídos.` : "Backup exportado"),
    onError: error => toast.error(error instanceof Error ? error.message : "Não foi possível exportar o backup"),
  });
  const restaurar = useMutation({
    mutationFn: restaurarBackup,
    onSuccess: async quantidade => {
      await queryClient.invalidateQueries();
      setSelecionado(null);
      toast.success(`${quantidade} registro(s) restaurado(s). Nenhum existente foi alterado.`);
    },
    onError: error => toast.error(`${error instanceof Error ? error.message : "Não foi possível restaurar"}. Registros já restaurados continuam salvos; você pode tentar novamente.`),
  });
  const carregarArquivo = async (file?: File) => {
    if (!file) return;
    setCarregandoArquivo(true);
    try {
      const backup = parseBackup(JSON.parse(await file.text()));
      const analise = analisarBackup(backup, await buscarTabelasBackup());
      setSelecionado({ backup, analise, nome: file.name });
    } catch (error) {
      setSelecionado(null);
      toast.error(error instanceof Error ? error.message : "Arquivo inválido");
    } finally { setCarregandoArquivo(false); }
  };
  return <PageShell title="Backup dos dados" subtitle="Exporte tudo e restaure sem sobrescrever" backTo="/mais">
    <Section title="Exportar tudo" hint="Requer internet">
      <p className="text-sm text-muted-foreground">Inclui cadastros, apontamentos, relatórios, orçamentos, agenda e lembretes. Se houver alterações ainda não sincronizadas, você será avisado.</p>
      <label className="mt-5 flex min-h-12 items-center justify-between gap-4"><span className="text-sm font-medium">Incluir fotos e comprovantes</span><Switch checked={incluirArquivos} onCheckedChange={setIncluirArquivos} aria-label="Incluir fotos e comprovantes" /></label>
      <Button className="mt-4 h-12 w-full" disabled={exportar.isPending} onClick={() => exportar.mutate()}><Download className="mr-2 h-4 w-4" />{exportar.isPending ? "Preparando backup..." : "Exportar tudo"}</Button>
    </Section>
    <Section title="Restaurar de um arquivo">
      <p className="text-sm text-muted-foreground">Somente registros que não existem mais serão adicionados. Registros atuais, mesmo diferentes, nunca serão substituídos.</p>
      <Button asChild variant="outline" className="mt-4 h-12 w-full" disabled={carregandoArquivo}><label><Upload className="mr-2 h-4 w-4" />{carregandoArquivo ? "Conferindo arquivo..." : "Escolher arquivo JSON"}<input type="file" accept="application/json,.json" className="sr-only" disabled={carregandoArquivo} onChange={event => { void carregarArquivo(event.target.files?.[0]); event.target.value = ""; }} /></label></Button>
      {selecionado ? <div className="mt-5"><p className="truncate text-sm font-semibold">{selecionado.nome}</p><ul className="mt-3 divide-y divide-border rounded-xl border border-border px-3">
        {BACKUP_TABLES.filter(tabela => { const r = selecionado.analise[tabela]; return r.novos + r.iguais + r.diferentes > 0; }).map(tabela => { const r = selecionado.analise[tabela]; return <li key={tabela} className="py-3 text-sm"><p className="font-medium">{nomes[tabela]}</p><p className="mt-1 text-xs text-muted-foreground">{r.novos} novo(s) · {r.iguais} igual(is) · {r.diferentes} diferente(s)</p></li>; })}
      </ul>
      <AlertDialog><AlertDialogTrigger asChild><Button className="mt-4 h-12 w-full" disabled={restaurar.isPending}>Restaurar somente ausentes</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Restaurar registros ausentes?</AlertDialogTitle><AlertDialogDescription>Os novos registros serão adicionados à sua conta. Nada que já existe será alterado ou apagado.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => restaurar.mutate(selecionado.backup)}>Restaurar</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      {restaurar.isPending ? <p className="mt-3 text-center text-sm text-muted-foreground">Restaurando... mantenha o app aberto.</p> : null}</div> : null}
    </Section>
  </PageShell>;
}
