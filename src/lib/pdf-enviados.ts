import { supabase } from "@/integrations/supabase/client";
import { activeAppUserId } from "@/lib/auth-session";
import { hashArquivo, salvarArquivo } from "@/lib/arquivos";
import { readCached, writeCached } from "@/lib/offline.cache";

export type PdfEnviado = { id: string; relatorio_id: string; numero_relatorio: string | null; arquivo: string; sha256: string; total_geral: number; enviado_em: string };
type Pendente = { id: string; relatorioId: string; numero: string | null; total: number; enviadoEm: string; conteudo: ArrayBuffer };
const FILA = "pdfs-enviados-pendentes";
let vez: Promise<unknown> = Promise.resolve();
const emOrdem = <T,>(tarefa: () => Promise<T>): Promise<T> => { const resultado = vez.then(tarefa, tarefa); vez = resultado.catch(() => undefined); return resultado; };

/** Uploads what is waiting. Anything that fails stays on the device for the next try. */
export const enviarPdfsPendentes = () => emOrdem(async () => {
  const uid = await activeAppUserId();
  if (!uid || (typeof navigator !== "undefined" && !navigator.onLine)) return;
  for (const item of await readCached<Pendente[]>(FILA) ?? []) {
    try {
      const blob = new Blob([item.conteudo], { type: "application/pdf" });
      const sha256 = await hashArquivo(blob);
      const { data: igual, error: erroBusca } = await supabase.from("relatorios_enviados").select("id").eq("relatorio_id", item.relatorioId).eq("sha256", sha256).limit(1);
      if (erroBusca) throw erroBusca;
      if (igual.length === 0) {
        const arquivo = await salvarArquivo(blob, "relatorios-enviados");
        if (!arquivo.startsWith("storage:")) return;
        const { error } = await supabase.from("relatorios_enviados").insert({ id: item.id, user_id: uid, relatorio_id: item.relatorioId, numero_relatorio: item.numero, arquivo, sha256, total_geral: item.total, enviado_em: item.enviadoEm });
        if (error && error.code !== "23505") throw error;
      }
      await writeCached(FILA, (await readCached<Pendente[]>(FILA) ?? []).filter((outro) => outro.id !== item.id));
    } catch { /* Kept in the queue. */ }
  }
});

/** Keeps the exact file the customer received. It is stored on the device first, so it also works offline. */
export async function guardarPdfEnviado(arquivo: Blob, relatorio: { id: string; numero_relatorio?: string | null; total_geral: number }) {
  if (arquivo.size > 10 * 1024 * 1024) throw new Error("O PDF passa de 10 MB e não pode ser guardado como enviado.");
  const conteudo = await arquivo.arrayBuffer();
  await emOrdem(async () => writeCached(FILA, [...await readCached<Pendente[]>(FILA) ?? [], { id: crypto.randomUUID(), relatorioId: relatorio.id, numero: relatorio.numero_relatorio ?? null, total: relatorio.total_geral, enviadoEm: new Date().toISOString(), conteudo }]));
  await enviarPdfsPendentes();
}

export async function listarPdfsEnviados(relatorioId: string): Promise<PdfEnviado[]> {
  const { data, error } = await supabase.from("relatorios_enviados").select("*").eq("relatorio_id", relatorioId).order("enviado_em", { ascending: false });
  if (error) throw error;
  return data;
}
