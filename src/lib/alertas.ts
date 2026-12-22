/** Stable, compact content signature; no identity or private content is exposed. */
export function assinaturaAlerta(valor: unknown): string {
  const texto = JSON.stringify(valor);
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < texto.length; i++) {
    a = Math.imul(a ^ texto.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ texto.charCodeAt(i);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}
export function confirmarAlerta(confirmados: string[] | undefined, assinatura: string): string[] {
  return [...new Set([...(confirmados ?? []), assinatura])];
}
