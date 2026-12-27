const IGNORADOS = new Set(["created_at", "updated_at", "sync_status", "synced_at"]);
/** The only columns of type time: the form sends 08:00 and PostgreSQL returns 08:00:00. */
const HORARIOS = new Set(["horario", "viagem_ida_saida", "viagem_ida_chegada", "trabalho_inicio", "trabalho_fim", "intervalo_inicio", "intervalo_fim", "viagem_volta_saida", "viagem_volta_chegada"]);

/** Marks a local copy that is not a known server version. It never matches the server, so saving from it always asks. */
export const SEM_REVISAO = "1970-01-01T00:00:00+00:00";

function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map((item) => canonico(item ?? null)).join(",")}]`;
  if (valor && typeof valor === "object") return `{${Object.entries(valor).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([chave, item]) => `${JSON.stringify(chave)}:${canonico(item)}`).join(",")}}`;
  return JSON.stringify(valor) ?? "null";
}

const LONGO = 400;
/** Compact fingerprint (two 32-bit hashes and the length) of a long value such as a photo or a report snapshot. */
function impressao(texto: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < texto.length; i += 1) {
    const letra = texto.charCodeAt(i);
    a = Math.imul(a ^ letra, 2654435761); b = Math.imul(b ^ letra, 1597334677);
  }
  return `#impressao:${texto.length}:${(a >>> 0).toString(36)}:${(b >>> 0).toString(36)}`;
}
const resumido = (valor: unknown): valor is string => typeof valor === "string" && valor.startsWith("#impressao:");

/** What is enough to recognize this content later, without keeping another copy of its photos. */
export function resumirConteudo(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(payload).filter(([, valor]) => valor !== undefined).map(([chave, valor]) => {
    if (resumido(valor)) return [chave, valor];
    const texto = canonico(valor);
    return [chave, texto.length > LONGO ? impressao(texto) : valor];
  }));
}

/** Text is compared exactly ("00123" is not "123"); only time and numeric columns accept another spelling. */
function mesmoValor(chave: string, daqui: unknown, servidor: unknown): boolean {
  const [a, b] = [daqui === "" ? null : daqui ?? null, servidor === "" ? null : servidor ?? null];
  if (a === null || b === null) return a === b;
  if (HORARIOS.has(chave)) return String(a).slice(0, 5) === String(b).slice(0, 5);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  if (resumido(a) || resumido(b)) return (resumido(a) ? a : impressao(canonico(a))) === (resumido(b) ? b : impressao(canonico(b)));
  return canonico(a) === canonico(b);
}

/** True when the server already has everything this change would write. */
export function mesmoConteudo(payload: Record<string, unknown>, servidor: Record<string, unknown>): boolean {
  return Object.keys(payload).filter((chave) => !IGNORADOS.has(chave) && payload[chave] !== undefined).every((chave) => mesmoValor(chave, payload[chave], servidor[chave]));
}
