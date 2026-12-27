import { activeUserId, database, emitChange } from "./offline.storage";

export type PdfPendente = {
  id: string; relatorioId: string; numero: string | null; total: number; enviadoEm: string; conteudo: ArrayBuffer;
  origem?: "compartilhado" | "anexado"; tentativas?: number; erro?: string; proximaEm?: number;
  /** Already in the private storage: a new try only registers it, without another copy. */
  arquivo?: string;
};
export const CHAVE_PDFS = "pdfs-enviados-pendentes";

/** Originals of the PDFs sent to customers that are still only on this device. */
export async function lerPdfsPendentes(conta?: string): Promise<PdfPendente[]> {
  const uid = conta ?? await activeUserId();
  if (!uid || typeof indexedDB === "undefined") return [];
  return (await (await database()).get("cache", `${uid}:${CHAVE_PDFS}`) ?? []) as PdfPendente[];
}

/** Reads and writes in one transaction, so two screens or windows never lose each other's PDF. The account is the one that started the work. */
export async function mudarPdfsPendentes(uid: string, mudar: (lista: PdfPendente[]) => PdfPendente[]) {
  const tx = (await database()).transaction("cache", "readwrite");
  const chave = `${uid}:${CHAVE_PDFS}`;
  const lista = mudar((await tx.store.get(chave) ?? []) as PdfPendente[]);
  if (lista.length > 0) await tx.store.put(lista, chave); else await tx.store.delete(chave);
  await tx.done;
  emitChange();
}
