import { supabase } from "@/integrations/supabase/client";
import { activeAppUserId } from "@/lib/auth-session";
import { hashArquivo, salvarArquivo } from "@/lib/arquivos";
import { lerPdfsPendentes, mudarPdfsPendentes, type PdfPendente } from "@/lib/offline.pdfs";
import { LAST_SYNC_KEY } from "@/lib/offline.storage";
import { errorMessage, isNetworkError, isOffline, timeoutSignal } from "@/lib/offline.utils";

export type PdfEnviado = { id: string; relatorio_id: string; numero_relatorio: string | null; arquivo: string; sha256: string; total_geral: number; enviado_em: string; origem: string };
let vez: Promise<unknown> = Promise.resolve();
/** One upload at a time, also between open windows. */
const emOrdem = <T,>(tarefa: () => Promise<T>): Promise<T> => {
  if (typeof navigator !== "undefined" && navigator.locks?.request) return navigator.locks.request("cp-technic-pdfs", tarefa) as Promise<T>;
  const resultado = vez.then(tarefa, tarefa); vez = resultado.catch(() => undefined); return resultado;
};
/** A connection that never answers must not hold the next tries. */
const comPrazo = <T,>(tarefa: Promise<T>) => Promise.race([tarefa, new Promise<never>((_, recusar) => setTimeout(() => recusar(new DOMException("O envio demorou demais.", "TimeoutError")), 90_000))]);
const mudar = (uid: string, id: string, campos: Partial<PdfPendente>) => mudarPdfsPendentes(uid, (lista) => lista.map((item) => item.id === id ? { ...item, ...campos } : item));

/** Uploads what is waiting. A file leaves the device only after the server confirms it. */
export const enviarPdfsPendentes = (forcar = false) => emOrdem(async () => {
  const uid = await activeAppUserId();
  if (!uid || isOffline()) return;
  for (const item of await lerPdfsPendentes(uid)) {
    if (!forcar && item.proximaEm && item.proximaEm > Date.now()) continue;
    try {
      const blob = new Blob([item.conteudo], { type: "application/pdf" });
      const sha256 = await hashArquivo(blob);
      const { data: igual, error: erroBusca } = await supabase.from("relatorios_enviados").select("id").eq("relatorio_id", item.relatorioId).eq("sha256", sha256).limit(1).abortSignal(timeoutSignal());
      if (erroBusca) throw erroBusca;
      if (igual.length === 0) {
        const arquivo = item.arquivo ?? await comPrazo(salvarArquivo(blob, "relatorios-enviados"));
        if (!arquivo.startsWith(`storage:arquivos/${uid}/`)) throw new Error("Sem conexão para enviar o arquivo.");
        if (!item.arquivo) await mudar(uid, item.id, { arquivo });
        const { error } = await supabase.from("relatorios_enviados").insert({ id: item.id, user_id: uid, relatorio_id: item.relatorioId, numero_relatorio: item.numero, arquivo, sha256, total_geral: item.total, enviado_em: item.enviadoEm, origem: item.origem ?? "compartilhado" }).abortSignal(timeoutSignal());
        if (error && error.code !== "23505") throw error;
      }
      await mudarPdfsPendentes(uid, (lista) => lista.filter((outro) => outro.id !== item.id));
      if (typeof localStorage !== "undefined") localStorage.setItem(`${LAST_SYNC_KEY}:${uid}`, new Date().toISOString());
    } catch (error) {
      if (await activeAppUserId() !== uid) return;
      const tentativas = (item.tentativas ?? 0) + 1;
      await mudar(uid, item.id, { tentativas, erro: errorMessage(error), proximaEm: Date.now() + Math.min(900_000, 15_000 * 4 ** (tentativas - 1)) });
      if (isNetworkError(error)) return;
    }
  }
});

/** Keeps the exact file the customer received. It is on the device before this returns; the upload may finish later. */
export async function guardarPdfEnviado(arquivo: Blob, relatorio: { id: string; numero_relatorio?: string | null; total_geral: number }, origem: "compartilhado" | "anexado" = "compartilhado") {
  if (arquivo.size > 10 * 1024 * 1024) throw new Error("O PDF passa de 10 MB e não pode ser guardado como enviado.");
  const uid = await activeAppUserId();
  if (!uid) throw new Error("Entre novamente para guardar o PDF.");
  const conteudo = await arquivo.arrayBuffer();
  if (new TextDecoder().decode(conteudo.slice(0, 5)) !== "%PDF-") throw new Error("Este arquivo não é um PDF.");
  await mudarPdfsPendentes(uid, (lista) => [...lista, { id: crypto.randomUUID(), relatorioId: relatorio.id, numero: relatorio.numero_relatorio ?? null, total: relatorio.total_geral, enviadoEm: new Date().toISOString(), conteudo, origem }]);
  await enviarPdfsPendentes();
}

export async function listarPdfsEnviados(relatorioId: string): Promise<PdfEnviado[]> {
  if (isOffline()) throw new Error("Conecte-se à internet para ver os PDFs guardados.");
  const { data, error } = await supabase.from("relatorios_enviados").select("*").eq("relatorio_id", relatorioId).order("enviado_em", { ascending: false });
  if (error) throw error;
  return data;
}
