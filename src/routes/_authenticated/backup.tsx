import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, FileUp } from "lucide-react";
import { toast } from "sonner";
import { PageShell, Section } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { abrirArquivoBackup, arquivosFaltando, conferirBackup, gerarBackup, restaurarBackup, salvarArquivoBackup, type ResultadoRestauracao } from "@/lib/backup";
import { SENHA_MINIMA, SenhaNecessaria } from "@/lib/backup-cofre";
import type { Entity } from "@/lib/offline.types";
import { PAI, ROTULO_TABELA } from "@/lib/registros";

export const Route = createFileRoute("/_authenticated/backup")({
  head: () => ({ meta: [
    { title: "Backup — CP TECHNIC Horas" },
    { name: "description", content: "Guarde uma cópia protegida dos seus dados e restaure o que faltar." },
  ] }),
  component: BackupPage,
});

const erro = (error: unknown) => toast.error(error instanceof Error ? error.message : "Não foi possível concluir. Tente novamente com internet.");
const tamanho = (bytes: number) => bytes < 1_048_576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_048_576).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
const opcao = "flex min-h-11 items-center gap-3 text-sm font-medium";
const caixa = "h-5 !min-h-0 w-5";

function BackupPage() {
  const queryClient = useQueryClient();
  const [comArquivos, setComArquivos] = useState(true);
  const [comSenha, setComSenha] = useState(true);
  const [senha, setSenha] = useState("");
  const [repetida, setRepetida] = useState("");
  const [senhaAbrir, setSenhaAbrir] = useState("");
  const [protegido, setProtegido] = useState<File | null>(null);
  const [andamento, setAndamento] = useState("");
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<Entity>>(new Set());
  const [itensAvulsos, setItensAvulsos] = useState(false);
  const gerar = useMutation({ networkMode: "always", mutationFn: () => gerarBackup(comArquivos, setAndamento, comSenha ? senha : ""), onError: erro, onSettled: () => setAndamento("") });
  const abrir = useMutation({
    networkMode: "always",
    mutationFn: async ({ file, chave }: { file: File; chave: string }) => {
      const backup = await abrirArquivoBackup(file, chave);
      const conferencia = await conferirBackup(backup);
      return { backup, conferencia, arquivos: (await arquivosFaltando(backup)).length };
    },
    onSuccess: ({ conferencia }) => {
      setProtegido(null); setSenhaAbrir(""); setItensAvulsos(false);
      setEscolhidas(new Set(conferencia.filter((item) => item.ausentes.length > 0 && !PAI[item.tabela]).map((item) => item.tabela)));
    },
    onError: (error, { file, chave }) => { if (error instanceof SenhaNecessaria) { setProtegido(file); if (chave) erro(error); } else erro(error); },
  });
  const restaurar = useMutation({
    networkMode: "always",
    mutationFn: async (): Promise<ResultadoRestauracao> => { if (!abrir.data) throw new Error("Escolha o arquivo de backup."); return restaurarBackup(abrir.data.backup, escolhidas, setAndamento, { itensAvulsos }); },
    onSuccess: () => { abrir.reset(); void queryClient.invalidateQueries(); },
    onError: erro,
    onSettled: () => setAndamento(""),
  });
  const conferencia = abrir.data?.conferencia ?? [];
  const faltando = conferencia.filter((item) => item.ausentes.length > 0);
  const avulsos = conferencia.flatMap((item) => item.nomesAvulsos);
  const arquivos = abrir.data?.arquivos ?? 0;
  const diferentes = conferencia.reduce((total, item) => total + item.diferentes, 0);
  const ocupado = gerar.isPending || abrir.isPending || restaurar.isPending;
  const problemaSenha = !comSenha ? "" : senha.length < SENHA_MINIMA ? `Use pelo menos ${SENHA_MINIMA} caracteres.` : senha !== repetida ? "As duas senhas precisam ser iguais." : "";
  const alternar = (tabela: Entity) => setEscolhidas((atuais) => { const novas = new Set(atuais); if (!novas.delete(tabela)) novas.add(tabela); return novas; });
  return <PageShell title="Backup" subtitle="Cópia completa dos seus dados" backTo="/mais">
    <Section title="Fazer backup">
      <p className="text-sm text-muted-foreground">Reúne tudo em um arquivo: cadastros, apontamentos, relatórios, recebimentos, orçamentos, agenda e o histórico de versões. Guarde no iCloud ou no Drive.</p>
      <label className={opcao}><Checkbox className={caixa} checked={comArquivos} disabled={ocupado} onCheckedChange={(value) => { setComArquivos(value === true); gerar.reset(); }} />Incluir fotos e comprovantes</label>
      <label className={opcao}><Checkbox className={caixa} checked={comSenha} disabled={ocupado} onCheckedChange={(value) => { setComSenha(value === true); gerar.reset(); }} />Proteger com senha</label>
      {comSenha ? <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
        <div className="space-y-1.5"><Label htmlFor="b-senha">Senha do backup</Label><Input id="b-senha" type="password" autoComplete="new-password" className="h-12 rounded-xl" value={senha} onChange={(event) => { setSenha(event.target.value); gerar.reset(); }} /></div>
        <div className="space-y-1.5"><Label htmlFor="b-repetir">Repita a senha</Label><Input id="b-repetir" type="password" autoComplete="new-password" className="h-12 rounded-xl" value={repetida} onChange={(event) => { setRepetida(event.target.value); gerar.reset(); }} /></div>
        <p className="text-sm text-muted-foreground">{senha && problemaSenha ? problemaSenha : "Anote a senha: sem ela, ninguém consegue abrir o arquivo, nem você."}</p>
      </form> : <p className="text-sm text-warning-foreground">Sem senha, quem tiver o arquivo vê os dados dos seus clientes.</p>}
      {gerar.data ? <>
        <p role="status" className="text-sm font-semibold">Pronto e conferido: {gerar.data.registros} registros, {gerar.data.historico} versões antigas, {gerar.data.arquivos} fotos e comprovantes, {tamanho(gerar.data.arquivo.size)}.</p>
        {gerar.data.ausentes > 0 ? <p className="text-sm text-warning-foreground">{gerar.data.ausentes} arquivo(s) não puderam ser lidos e ficaram fora do backup.</p> : null}
        {gerar.data.pdfsPendentes > 0 ? <p className="text-sm font-semibold text-destructive">Atenção: {gerar.data.pdfsPendentes} PDF(s) enviados a clientes ainda estão só neste aparelho e ficaram fora do backup. Sincronize e prepare o backup de novo.</p> : null}
        <Button className="h-12 w-full rounded-2xl" onClick={() => void salvarArquivoBackup(gerar.data.arquivo)}><Download className="mr-2 h-5 w-5" />Salvar arquivo</Button>
      </> : <Button className="h-12 w-full rounded-2xl" disabled={ocupado || Boolean(problemaSenha)} onClick={() => gerar.mutate()}>{gerar.isPending ? andamento || "Preparando…" : "Preparar backup"}</Button>}
    </Section>
    <Section title="Restaurar">
      <p className="text-sm text-muted-foreground">Traz de volta só o que não existe mais no app. O que já existe nunca é alterado. Antes de restaurar, você vê a lista.</p>
      <Button asChild variant="outline" className="h-12 w-full rounded-2xl"><label className={ocupado ? "pointer-events-none opacity-50" : ""}><FileUp className="mr-2 h-5 w-5" />{abrir.isPending ? "Conferindo…" : "Escolher arquivo de backup"}<input type="file" className="sr-only" disabled={ocupado} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) { restaurar.reset(); setProtegido(null); abrir.mutate({ file, chave: "" }); } }} /></label></Button>
      {protegido ? <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); if (senhaAbrir) abrir.mutate({ file: protegido, chave: senhaAbrir }); }}>
        <div className="space-y-1.5"><Label htmlFor="b-abrir">Senha deste backup</Label><Input id="b-abrir" type="password" autoComplete="off" className="h-12 rounded-xl" value={senhaAbrir} onChange={(event) => setSenhaAbrir(event.target.value)} /></div>
        <Button type="submit" className="h-12 w-full rounded-2xl" disabled={ocupado || !senhaAbrir}>{abrir.isPending ? "Abrindo…" : "Abrir backup"}</Button>
      </form> : null}
      {abrir.data ? <div role="status" className="space-y-3">
        <p className="text-sm">{abrir.data.backup.geradoEm ? `Backup de ${new Date(abrir.data.backup.geradoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. ` : ""}{faltando.length + arquivos + avulsos.length === 0 ? "Não falta nada: tudo o que está no backup continua no app." : "Faltam no app:"}</p>
        {abrir.data.backup.pdfsPendentes > 0 ? <p className="text-sm text-warning-foreground">Quando este backup foi feito, {abrir.data.backup.pdfsPendentes} PDF(s) enviados ainda não estavam nele.</p> : null}
        {faltando.map((item) => PAI[item.tabela] ? <p key={item.tabela} className="text-xs text-muted-foreground">{ROTULO_TABELA[item.tabela]}: {item.ausentes.length} (voltam junto)</p>
          : <label key={item.tabela} className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm"><Checkbox className={`mt-0.5 ${caixa}`} checked={escolhidas.has(item.tabela)} onCheckedChange={() => alternar(item.tabela)} /><span className="min-w-0"><span className="block font-semibold">{ROTULO_TABELA[item.tabela]}: {item.ausentes.length}</span><span className="mt-1 block break-words text-xs text-muted-foreground">{item.nomes.slice(0, 5).join("; ")}{item.nomes.length > 5 ? `; e mais ${item.nomes.length - 5}` : ""}</span></span></label>)}
        {arquivos > 0 ? <p className="rounded-xl border border-border p-3 text-sm font-semibold">Fotos e comprovantes: {arquivos}</p> : null}
        {avulsos.length > 0 ? <label className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm"><Checkbox className={`mt-0.5 ${caixa}`} checked={itensAvulsos} onCheckedChange={(value) => setItensAvulsos(value === true)} /><span className="min-w-0"><span className="block font-semibold">Itens de registros que ainda existem: {avulsos.length}</span><span className="mt-1 block break-words text-xs text-muted-foreground">{avulsos.slice(0, 5).join("; ")}{avulsos.length > 5 ? `; e mais ${avulsos.length - 5}` : ""}. Marque só se eles sumiram por falha: também aparecem aqui os que você mesmo retirou.</span></span></label> : null}
        {diferentes > 0 ? <p className="text-xs text-muted-foreground">{diferentes} registro(s) mudaram depois do backup e ficam como estão no app.</p> : null}
        {abrir.data.backup.historico.length > 0 ? <p className="text-xs text-muted-foreground">O arquivo também guarda {abrir.data.backup.historico.length} versões antigas. Elas são só para consulta e não são regravadas.</p> : null}
        {faltando.length + arquivos + avulsos.length > 0 ? <Button className="h-12 w-full rounded-2xl" disabled={ocupado || (escolhidas.size === 0 && arquivos === 0 && !itensAvulsos)} onClick={() => restaurar.mutate()}>{restaurar.isPending ? andamento || "Restaurando…" : "Restaurar o que falta"}</Button> : null}
      </div> : null}
      {restaurar.data ? <div role="status" className="space-y-1 text-sm">
        <p className="font-semibold">{restaurar.data.restaurados} registro(s) e {restaurar.data.arquivos} arquivo(s) restaurados.</p>
        {restaurar.data.falhas.map((falha, index) => <p key={index} className="break-words text-destructive">{falha}</p>)}
      </div> : null}
    </Section>
  </PageShell>;
}
