import { useEffect, useState } from 'react';
import { obterArquivoUrl } from '@/lib/arquivos';

export function ArquivoImagem({ refValue, className, alt }: { refValue?: string | null; className?: string; alt: string }) {
  const [resolved, setResolved] = useState<{ ref: string; url: string } | null>(null);
  useEffect(() => {
    let active = true;
    let url: string | null = null;
    void obterArquivoUrl(refValue).then((value) => {
      url = value;
      if (active && value && refValue) setResolved({ ref: refValue, url: value });
      else if (value?.startsWith('blob:')) URL.revokeObjectURL(value);
    }).catch(() => {});
    return () => { active = false; if (url?.startsWith('blob:')) URL.revokeObjectURL(url); };
  }, [refValue]);
  const url = resolved && resolved.ref === refValue ? resolved.url : null;
  return url ? <img src={url} alt={alt} className={className} loading="lazy" onError={() => setResolved(null)} />
    : <span role="img" aria-label={alt || 'Imagem indisponível'} className={`inline-grid place-items-center bg-muted text-muted-foreground ${className ?? ''}`}>—</span>;
}

export function ArquivoComprovante({ refValue, onClose }: { refValue: string; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    void obterArquivoDataUrlForPreview().catch(() => {});
    async function obterArquivoDataUrlForPreview() {
      const { obterArquivoDataUrl } = await import('@/lib/arquivos');
      const data = await obterArquivoDataUrl(refValue);
      if (!active) return;
      if (data?.startsWith('data:application/pdf')) {
        objectUrl = URL.createObjectURL(await (await fetch(data)).blob());
        setUrl(objectUrl);
      } else setUrl(data);
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [refValue]);
  return <div role="dialog" aria-modal="true" aria-label="Comprovante" className="fixed inset-0 z-[70] grid h-[100dvh] w-screen place-items-center bg-foreground p-3 text-background">
    {url?.startsWith('blob:') ? <iframe src={url} title="Comprovante PDF" className="h-full w-full rounded-lg bg-card" /> : <ArquivoImagem refValue={refValue} alt="Comprovante ampliado" className="max-h-full max-w-full object-contain" />}
    <button type="button" onClick={onClose} aria-label="Fechar comprovante" className="absolute right-4 top-[max(env(safe-area-inset-top),1rem)] h-10 w-10 rounded-full bg-secondary text-secondary-foreground">×</button>
  </div>;
}
