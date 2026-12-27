const IGNORADOS = new Set(["created_at", "updated_at", "sync_status", "synced_at"]);
/** The only columns of type time: the form sends 08:00 and PostgreSQL returns 08:00:00. */
const HORARIOS = new Set(["horario", "viagem_ida_saida", "viagem_ida_chegada", "trabalho_inicio", "trabalho_fim", "intervalo_inicio", "intervalo_fim", "viagem_volta_saida", "viagem_volta_chegada"]);

function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map((item) => canonico(item ?? null)).join(",")}]`;
  if (valor && typeof valor === "object") return `{${Object.entries(valor).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([chave, item]) => `${JSON.stringify(chave)}:${canonico(item)}`).join(",")}}`;
  return JSON.stringify(valor) ?? "null";
}

/** Text is compared exactly ("00123" is not "123"); only time and numeric columns accept another spelling. */
function mesmoValor(chave: string, daqui: unknown, servidor: unknown): boolean {
  const [a, b] = [daqui === "" ? null : daqui ?? null, servidor === "" ? null : servidor ?? null];
  if (a === null || b === null) return a === b;
  if (HORARIOS.has(chave)) return String(a).slice(0, 5) === String(b).slice(0, 5);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return canonico(a) === canonico(b);
}

/** True when the server already has everything this change would write. */
export function mesmoConteudo(payload: Record<string, unknown>, servidor: Record<string, unknown>): boolean {
  return Object.keys(payload).filter((chave) => !IGNORADOS.has(chave) && payload[chave] !== undefined).every((chave) => mesmoValor(chave, payload[chave], servidor[chave]));
}
