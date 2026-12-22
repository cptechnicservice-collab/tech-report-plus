/**
 * Password-protected backup file. AES-256-GCM keeps the content secret and detects any change;
 * the key comes from the password (PBKDF2-SHA-256). The password is never stored or sent.
 * Layout: magic(5) flags(1) iterations(4) salt(16) iv(12) content. The header is authenticated too.
 */
const MAGICA = new TextEncoder().encode("CPBK2");
const CABECALHO = 38;
const ITERACOES = 600_000;
export const SENHA_MINIMA = 8;

export class SenhaNecessaria extends Error {
  constructor(message = "Este backup é protegido. Digite a senha usada ao criá-lo.") { super(message); this.name = "SenhaNecessaria"; }
}

async function transformar(dados: Uint8Array<ArrayBuffer>, fluxo: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(fluxo)).arrayBuffer());
}

async function derivar(senha: string, sal: Uint8Array<ArrayBuffer>, iteracoes: number, uso: "encrypt" | "decrypt") {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(senha.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteracoes }, base, { name: "AES-GCM", length: 256 }, false, [uso]);
}

export async function fechar(conteudo: string, senha: string): Promise<Uint8Array<ArrayBuffer>> {
  if (senha.length < SENHA_MINIMA) throw new Error(`Use uma senha com pelo menos ${SENHA_MINIMA} caracteres.`);
  const comprimir = typeof CompressionStream !== "undefined";
  const texto = new TextEncoder().encode(conteudo);
  const claro = comprimir ? await transformar(texto, new CompressionStream("gzip")) : texto;
  const cabecalho = new Uint8Array(CABECALHO);
  cabecalho.set(MAGICA);
  cabecalho[5] = comprimir ? 1 : 0;
  new DataView(cabecalho.buffer).setUint32(6, ITERACOES);
  crypto.getRandomValues(cabecalho.subarray(10));
  const chave = await derivar(senha, cabecalho.slice(10, 26), ITERACOES, "encrypt");
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: cabecalho.slice(26), additionalData: cabecalho }, chave, claro));
  const arquivo = new Uint8Array(CABECALHO + cifrado.length);
  arquivo.set(cabecalho);
  arquivo.set(cifrado, CABECALHO);
  return arquivo;
}

export const protegido = (arquivo: Uint8Array) => arquivo.length > CABECALHO && MAGICA.every((byte, indice) => arquivo[indice] === byte);

export async function abrir(arquivo: Uint8Array<ArrayBuffer>, senha: string): Promise<string> {
  const cabecalho = arquivo.slice(0, CABECALHO);
  const iteracoes = new DataView(cabecalho.buffer).getUint32(6);
  if (iteracoes < 100_000 || iteracoes > 5_000_000) throw new Error("Este arquivo de backup está danificado.");
  const chave = await derivar(senha, cabecalho.slice(10, 26), iteracoes, "decrypt");
  let claro: Uint8Array<ArrayBuffer>;
  try { claro = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: cabecalho.slice(26), additionalData: cabecalho }, chave, arquivo.slice(CABECALHO))); }
  catch { throw new SenhaNecessaria("Senha incorreta ou arquivo danificado."); }
  if (cabecalho[5] === 1) claro = await transformar(claro, new DecompressionStream("gzip"));
  return new TextDecoder().decode(claro);
}
