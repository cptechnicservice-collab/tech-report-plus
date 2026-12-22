const IGNORADOS = new Set(["created_at", "updated_at", "sync_status", "synced_at"]);

/** Same value in the shapes the app and PostgreSQL use: 08:00 = 08:00:00, "10.50" = 10.5, missing = null. */
function normalizar(valor: unknown): unknown {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor === "string") {
    if (/^\d{2}:\d{2}:\d{2}$/.test(valor)) return valor.slice(0, 5);
    return /^-?\d+(\.\d+)?$/.test(valor) ? Number(valor) : valor;
  }
  if (Array.isArray(valor)) return valor.map(normalizar);
  if (typeof valor === "object") return Object.fromEntries(Object.entries(valor).filter(([, item]) => item !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([chave, item]) => [chave, normalizar(item)]));
  return valor;
}

/** True when the server already has everything this change would write. */
export function mesmoConteudo(payload: Record<string, unknown>, servidor: Record<string, unknown>): boolean {
  return Object.keys(payload).filter((chave) => !IGNORADOS.has(chave))
    .every((chave) => JSON.stringify(normalizar(payload[chave])) === JSON.stringify(normalizar(servidor[chave])));
}
