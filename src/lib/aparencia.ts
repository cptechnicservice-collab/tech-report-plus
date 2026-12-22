/** Per-device appearance. "automatico" follows the phone and is the default. */
export type Aparencia = "claro" | "escuro" | "automatico";
const CHAVE = "cp-aparencia";
const COR_BARRA = { claro: "#1747D1", escuro: "#111A33" } as const;

/** Runs in <head> before the first paint, so the screen never flashes in the wrong theme. */
export const SCRIPT_APARENCIA = `(function(){var a;try{a=localStorage.getItem("${CHAVE}")}catch(e){}var d=a==="escuro"||(a!=="claro"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)})()`;

export function lerAparencia(): Aparencia {
  try {
    const salva = window.localStorage.getItem(CHAVE);
    return salva === "claro" || salva === "escuro" ? salva : "automatico";
  } catch { return "automatico"; }
}

export function ficaEscuro(aparencia: Aparencia, telefoneEscuro: boolean) {
  return aparencia === "escuro" || (aparencia === "automatico" && telefoneEscuro);
}

export function aplicarAparencia() {
  const escuro = ficaEscuro(lerAparencia(), window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", escuro);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", escuro ? COR_BARRA.escuro : COR_BARRA.claro);
}

export function salvarAparencia(aparencia: Aparencia) {
  try { window.localStorage.setItem(CHAVE, aparencia); } catch { /* Keeps only for this visit. */ }
  aplicarAparencia();
}

export function acompanharAparencia() {
  aplicarAparencia();
  const telefone = window.matchMedia("(prefers-color-scheme: dark)");
  telefone.addEventListener("change", aplicarAparencia);
  return () => telefone.removeEventListener("change", aplicarAparencia);
}
