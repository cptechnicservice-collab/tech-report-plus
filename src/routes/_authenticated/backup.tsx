import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileUp } from "lucide-react";
import { toast } from "sonner";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { conferirBackup, gerarBackup, lerBackup, restaurarBackup, salvarArquivoBackup, type ResultadoRestauracao } from "@/lib/backup";
import type { Entity } from "@/lib/offline.types";
import { PAI, ROTULO_TABELA } from "@/lib/registros";

export const Route = createFileRoute("/_authenticated/backup")({
  head: () => ({ meta: [
    { title: "Backup — CP TECHNIC Horas" },
    { name: "description", content: "Guarde uma cópia dos seus dados e restaure o que faltar." },
  ] }),
  component: BackupPage,
});

const erro = (error: unknown) => toast.error(error instanceof Error ? error.message : "Não foi possível concluir. Tente novamente com internet.");
const tamanho = (bytes: number) => bytes < 1_048_576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_048_576).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;

function BackupPage() {
  const queryClient = useQueryClient();
  const [comArquivos, setComArquivos] = useState(true);
  const [andamento, setAndamento] = useState("");
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<Entity>>(new Set());
  const gerar = useMutation({ networkMode: "always", mutationFn: () => gerarBackup(comArquivos, setAndamento), onError: erro, onSettled: () => setAndamento("") });
  const abrir = useMutation({
    networkMode: "always",
    mutationFn: async (file: File) => { const backup = lerBackup(await file.text()); return { backup, conferencia: await conferirBackup(backup) }; },
    onSuccess: ({ conferencia }) => setEscolhidas(new Set(conferencia.filter((item) => item.ausentes.length > 0 && !PAI[item.tabela]).map((item) => item.tabela))),
    onError: erro,
  });
  const restaurar = useMutation({
    networkMode: "always",
    mutationFn: async (): Promise<ResultadoRestauracao> => { if (!abrir.data) throw new Error("Escolha o arquivo de backup."); return restaurarBackup(abrir.data.backup, escolhidas, setAndamento); },
    onSuccess: () => { abrir.reset(); void queryClient.invalidateQueries(); },
    onError: erro,
    onSettled: () => setAndamento(""),
  });
  const faltando = (abrir.data?.conferencia ?? []).filter((item) => item.ausentes.length > 0);
  const diferentes = (abrir.data?.conferencia ?? []).reduce((total, item) => total + item.diferentes, 0);
  const ocupado = gerar.isPending || abrir.isPending || restaurar.isPending;
  const alternar = (tabela: Entity) => setEscolhidas((atuais) => { const novas = new Set(atuais); if (!novas.delete(tabela)) novas.add(tabela); return novas; });
  return <PageShell title="Backup" subtitle="Cópia dos seus dados" backTo="/mais">
    <Section title="Fazer backup">
      <p className="text-sm text-muted-foreground">Gera um arquivo com clientes, apontamentos, relatórios, recebimentos, orçamentos, peças, valores e agenda. Guarde no iCloud, no Drive ou no e-mail. Ele tem dados de clientes: não compartilhe com outras pessoas.</p>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><Checkbox className="h-5 !min-h-0 w-5" checked={comArquivos} disabled={ocupado} onCheckedChange={(value) => { setComArquivos(value === true); gerar.reset(); }} />Incluir fotos e comprovantes</label>
      {gerar.data ? <>
        <p role="status" className="text-sm font-semibold">Pronto: {gerar.data.registros} registros, {gerar.data.arquivos} fotos e comprovantes, {tamanho(gerar.data.arquivo.size)}.</p>
        {gerar.data.ausentes > 0 ? <p className="text-sm text-warning-foreground">{gerar.data.ausentes} arquivo(s) não puderam ser lidos e ficaram fora do backup.</p> : null}
        <Button className="h-12 w-full rounded-2xl" onClick={() => void salvarArquivoBackup(gerar.data.arquivo)}><Download className="mr-2 h-5 w-5" />Salvar arquivo</Button>
      </> : <Button className="h-12 w-full rounded-2xl" disabled={ocupado} onClick={() => gerar.mutate()}>{gerar.isPending ? andamento || "Preparando…" : "Preparar backup"}</Button>}
    </Section>
    <Section title="Restaurar">
      <p className="text-sm text-muted-foreground">Traz de volta só o que não existe mais no app. O que já existe nunca é alterado. Antes de restaurar, você vê a lista.</p>
      <Button asChild variant="outline" className="h-12 w-full rounded-2xl"><label className={ocupado ? "pointer-events-none opacity-50" : ""}><FileUp className="mr-2 h-5 w-5" />{abrir.isPending ? "Conferindo…" : "Escolher arquivo de backup"}<input type="file" accept="application/json,.json" className="sr-only" disabled={ocupado} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) { restaurar.reset(); abrir.mutate(file); } }} /></label></Button>
      {abrir.data ? <div role="status" className="space-y-3">
        <p className="text-sm">{abrir.data.backup.geradoEm ? `Backup de ${new Date(abrir.data.backup.geradoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. ` : ""}{faltando.length === 0 ? "Não falta nada: todos os registros do backup continuam no app." : "Faltam no app:"}</p>
        {faltando.map((item) => PAI[item.tabela] ? <p key={item.tabela} className="text-xs text-muted-foreground">{ROTULO_TABELA[item.tabela]}: {item.ausentes.length} (voltam junto)</p>
          : <label key={item.tabela} className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm"><Checkbox className="mt-0.5 h-5 !min-h-0 w-5" checked={escolhidas.has(item.tabela)} onCheckedChange={() => alternar(item.tabela)} /><span className="min-w-0"><span className="block font-semibold">{ROTULO_TABELA[item.tabela]}: {item.ausentes.length}</span><span className="mt-1 block break-words text-xs text-muted-foreground">{item.nomes.slice(0, 5).join("; ")}{item.nomes.length > 5 ? `; e mais ${item.nomes.length - 5}` : ""}</span></span></label>)}
        {diferentes > 0 ? <p className="text-xs text-muted-foreground">{diferentes} registro(s) mudaram depois do backup e ficam como estão no app.</p> : null}
        {faltando.length > 0 ? <Button className="h-12 w-full rounded-2xl" disabled={ocupado || escolhidas.size === 0} onClick={() => restaurar.mutate()}>{restaurar.isPending ? andamento || "Restaurando…" : "Restaurar o que falta"}</Button> : null}
      </div> : null}
      {restaurar.data ? <div role="status" className="space-y-1 text-sm">
        <p className="font-semibold">{restaurar.data.restaurados} registro(s) e {restaurar.data.arquivos} arquivo(s) restaurados.</p>
        {restaurar.data.falhas.map((falha, index) => <p key={index} className="break-words text-destructive">{falha}</p>)}
      </div> : null}
    </Section>
  </PageShell>;
}
