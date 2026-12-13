import { useEffect, useRef, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PageShell, Section } from '@/components/PageShell';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { contarArquivosLegados, migrarArquivosLegados, type ProgressoMigracao } from '@/lib/migracao-arquivos';

export const Route = createFileRoute('/_authenticated/otimizar-arquivos')({
  head: () => ({ meta: [
    { title: 'Otimizar fotos e comprovantes — CP TECHNIC Horas' },
    { name: 'description', content: 'Otimização manual de fotos e comprovantes, com cópia de segurança e conferência.' },
    { property: 'og:title', content: 'Otimizar fotos e comprovantes — CP TECHNIC Horas' },
    { property: 'og:description', content: 'Otimize arquivos antigos com segurança.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: OtimizarArquivos,
});

function OtimizarArquivos() {
  const queryClient = useQueryClient();
  const controller = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<ProgressoMigracao | null>(null);
  const ultimo = useRef<ProgressoMigracao | null>(null);
  const [parando, setParando] = useState(false);
  const inventario = useQuery({ queryKey: ['arquivos-legados'], queryFn: contarArquivosLegados, networkMode: 'always', retry: false, staleTime: 0 });
  useEffect(() => () => controller.current?.abort(), []);
  const otimizar = useMutation({
    mutationFn: async () => {
      controller.current = new AbortController();
      setParando(false);
      setProgress(null);
      ultimo.current = null;
      return migrarArquivosLegados((value) => { ultimo.current = value; setProgress(value); }, { signal: controller.current.signal });
    },
    onSuccess: (result) => { setProgress(result); },
    onError: () => toast.error('A otimização foi interrompida. Os arquivos originais foram preservados; você pode continuar depois.'),
    onSettled: async () => {
      // Invalidate lists and details even after an interruption or a partial success.
      for (const key of new Set([...(ultimo.current?.areas ?? []), 'arquivos-legados'])) {
        await queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
  return <PageShell title="Otimizar fotos e comprovantes" subtitle="Cópia de segurança dos arquivos antigos" backTo="/mais">
    <Section title="Arquivos antigos">
      <p className="text-sm text-muted-foreground">Mantenha o app aberto e com internet. Cada arquivo ganha uma cópia de segurança permanente e é conferido antes da troca. Nada é apagado.</p>
      {inventario.data ? <p className="mt-4 font-semibold">{inventario.data.total} itens · {(inventario.data.bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} MB</p> : <p className="mt-4 text-sm">{inventario.isError ? 'Conecte-se à internet para conferir os arquivos.' : 'Conferindo arquivos antigos…'}</p>}
      <p className="mt-2 text-xs text-muted-foreground">Itens com alterações pendentes de sincronização são ignorados. Você pode interromper e continuar depois; arquivos já otimizados não são repetidos.</p>
      <Button className="mt-4 h-14 w-full" disabled={otimizar.isPending || !inventario.data?.total} onClick={() => otimizar.mutate()}>Otimizar agora</Button>
      {inventario.isError && !otimizar.isPending ? <Button variant="outline" className="mt-2 w-full" onClick={() => void inventario.refetch()}>Conferir novamente</Button> : null}
    </Section>
    {progress ? <Section title={otimizar.isPending ? 'Otimizando' : progress.interrompido ? 'Interrompido — pode continuar depois' : 'Resultado'}>
      <Progress value={progress.total ? 100 * progress.processados / progress.total : 0} aria-label="Progresso da otimização" />
      <p className="mt-2 text-sm">{progress.processados} / {progress.total} itens</p>
      <p className="mt-3 text-sm">Migrados: {progress.migrados} · Ignorados: {progress.ignorados} · Falhas: {progress.falhas}</p>
      {progress.avisosCache ? <p className="mt-2 text-sm">Alguns registros precisam ser reabertos com internet para renovar o cache local.</p> : null}
    </Section> : null}
    {otimizar.isPending ? <Button variant="outline" disabled={parando} onClick={() => { setParando(true); controller.current?.abort(); }}>{parando ? 'Interrompendo com segurança…' : 'Interromper'}</Button> : null}
  </PageShell>;
}
