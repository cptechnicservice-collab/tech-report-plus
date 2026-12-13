import { supabase } from '@/integrations/supabase/client';
import { activeAppUserId, isTransientAuthError } from './auth-session';
import { resizeImage } from './image-resize';

const BUCKET = 'arquivos';
const offline = () => typeof navigator !== 'undefined' && !navigator.onLine;

export function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(blob);
  });
}

async function cacheArquivo(uid: string, path: string, blob?: Blob): Promise<Blob | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const cache = await caches.open(`cp-arquivos-v1-${uid}`);
    const key = `https://arquivos.invalid/${encodeURIComponent(path)}`;
    if (blob) { await cache.put(key, new Response(blob)); return blob; }
    return await (await cache.match(key))?.blob() ?? null;
  } catch { return null; }
}

/** Keeps legacy references and never uploads copies between records. */
export async function salvarArquivo(input: File | Blob | string, pasta: string): Promise<string> {
  if (!/^[a-z0-9-]+$/.test(pasta)) throw new Error('Pasta de arquivo inválida.');
  if (typeof input === "string" && !input.startsWith("data:")) throw new Error("Conteúdo de arquivo inválido.");
  let blob = typeof input === 'string' ? await (await fetch(input)).blob() : input;
  if (blob.type.startsWith('image/')) {
    const resized = await resizeImage(new File([blob], 'foto', { type: blob.type }));
    blob = await (await fetch(resized)).blob();
  }
  if (blob.size > 10 * 1024 * 1024) throw new Error('O arquivo pode ter no máximo 10 MB.');
  const fallback = () => blobDataUrl(blob);
  if (offline()) return fallback();
  const uid = await activeAppUserId();
  if (!uid) return fallback();
  const ext = blob.type === 'application/pdf' ? 'pdf' : blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `${uid}/${pasta}/${crypto.randomUUID()}.${ext}`;
  try {
    const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) throw error;
    await cacheArquivo(uid, path, blob);
    return `storage:${BUCKET}/${path}`;
  } catch (error) {
    if (offline() || isTransientAuthError(error)) return fallback();
    throw error;
  }
}

async function obterBlob(ref: string): Promise<Blob | null> {
  const prefix = `storage:${BUCKET}/`;
  if (!ref.startsWith(prefix)) return null;
  const uid = await activeAppUserId();
  const path = ref.slice(prefix.length);
  if (!uid || !path.startsWith(`${uid}/`) || path.includes('..')) return null;
  const cached = await cacheArquivo(uid, path);
  if (cached || offline()) return cached;
  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(path);
    if (error || !data || await activeAppUserId() !== uid) return null;
    await cacheArquivo(uid, path, data);
    return data;
  } catch { return null; }
}

export async function obterArquivoDataUrl(ref?: string | null): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith('data:')) return ref;
  const blob = await obterBlob(ref);
  return blob ? blobDataUrl(blob) : null;
}

/** Caller owns and revokes returned blob URLs. */
export async function obterArquivoUrl(ref?: string | null): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith('data:') || ref.startsWith('/')) return ref;
  const blob = await obterBlob(ref);
  return blob ? URL.createObjectURL(blob) : null;
}

export async function hashArquivo(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function referenciaArquivoLegado(uid: string, hash: string, mime: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Hash inválido.');
  const ext = mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  return `storage:${BUCKET}/${uid}/legado/${hash}.${ext}`;
}

/** Preserve original bytes; verify a real download, never the local cache. */
export async function salvarArquivoLegado(blob: Blob, hash: string): Promise<string> {
  if (offline()) throw new Error('Mantenha a conexão com a internet.');
  const uid = await activeAppUserId();
  if (!uid) throw new Error('Entre na sua conta.');
  if (blob.size > 10 * 1024 * 1024) throw new Error('Arquivo acima de 10 MB.');
  const ref = referenciaArquivoLegado(uid, hash, blob.type);
  const path = ref.slice(`storage:${BUCKET}/`.length);
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
  // A deterministic name makes restarts reuse a previously uploaded file.
  // Even a duplicate/failed upload may point to an existing verified file from a prior run.
  const { data, error: downloadError } = await supabase.storage.from(BUCKET).download(path);
  if (downloadError || !data) throw error ?? downloadError ?? new Error('A conferência do arquivo falhou.');
  if (data.size !== blob.size || await hashArquivo(data) !== hash) throw new Error('A conferência do arquivo falhou.');
  if (await activeAppUserId() !== uid || offline()) throw new Error('A conta ou conexão mudou.');
  if (!await cacheArquivo(uid, path, data)) throw new Error('Não foi possível guardar o arquivo para uso offline.');
  return ref;
}
