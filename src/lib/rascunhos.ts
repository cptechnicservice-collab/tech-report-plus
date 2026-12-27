const PREFIXO = "cp-technic-draft:";
const COM_REGISTRO = /:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Drafts belong to one account: another person using this device never sees them. */
export const chaveRascunho = (uid: string | null, chave: string) => `${PREFIXO}${uid ?? "sem-conta"}:${chave}`;

/**
 * Older drafts had no owner. One that names an existing record is moved to the account able to open that record;
 * a draft of a new entry has unknown owner and stays untouched on the device.
 */
export function adotarRascunhoAntigo(guarda: Pick<Storage, "getItem" | "setItem" | "removeItem">, uid: string | null, chave: string) {
  if (!uid || !COM_REGISTRO.test(chave)) return;
  const antigo = guarda.getItem(`${PREFIXO}${chave}`);
  if (antigo === null) return;
  const atual = chaveRascunho(uid, chave);
  if (guarda.getItem(atual) === null) guarda.setItem(atual, antigo);
  guarda.removeItem(`${PREFIXO}${chave}`);
}

/** Drafts before 27/12/2026 could carry a date changed only by moving in the week strip; newer ones carry the date the user chose. */
export const dataDoRascunho = (versao: number | undefined, rascunho: string, registro?: string) => registro && (versao ?? 1) < 2 ? registro : rascunho;
