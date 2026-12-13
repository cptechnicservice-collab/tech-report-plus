import { beforeEach, expect, test, vi } from 'vitest';
import { salvarArquivo, obterArquivoDataUrl, obterArquivoUrl, salvarArquivoLegado, hashArquivo } from '@/lib/arquivos';

const mocks = vi.hoisted(() => ({ upload: vi.fn(), download: vi.fn(), uid: vi.fn(), resize: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { storage: { from: vi.fn(() => ({ upload: mocks.upload, download: mocks.download })) } } }));
vi.mock('@/lib/auth-session', () => ({ activeAppUserId: mocks.uid, isTransientAuthError: (e: unknown) => e instanceof TypeError }));
vi.mock('@/lib/image-resize', () => ({ resizeImage: mocks.resize }));
let cache: Map<string, Response>;
beforeEach(() => {
  vi.clearAllMocks();
  cache = new Map();
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('caches', { open: vi.fn(async (scope: string) => ({
    put: async (key: string, response: Response) => { cache.set(scope + key, response); },
    match: async (key: string) => cache.get(scope + key)?.clone(),
  })) });
  vi.stubGlobal('FileReader', class {
    result = ''; onload?: () => void;
    readAsDataURL(blob: Blob) { void blob.arrayBuffer().then((bytes) => { this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`; this.onload?.(); }); }
  });
  mocks.uid.mockResolvedValue('user-a');
  mocks.upload.mockResolvedValue({ error: null });
  mocks.download.mockResolvedValue({ data: new Blob(['pdf'], { type: 'application/pdf' }), error: null });
  mocks.resize.mockResolvedValue('data:image/jpeg;base64,YQ==');
});

test('online uploads to the user folder and caches the Blob', async () => {
  const ref = await salvarArquivo(new Blob(['pdf'], { type: 'application/pdf' }), 'comprovantes');
  expect(ref).toMatch(/^storage:arquivos\/user-a\/comprovantes\/.+\.pdf$/);
  expect(mocks.upload.mock.calls[0]?.[0]).toMatch(/^user-a\/comprovantes\//);
  expect(await obterArquivoDataUrl(ref)).toBe('data:application/pdf;base64,cGRm');
  expect(mocks.download).not.toHaveBeenCalled();
});
test('resizes images before upload', async () => {
  await salvarArquivo(new Blob(['original'], { type: 'image/png' }), 'pecas');
  expect(mocks.resize).toHaveBeenCalledOnce();
  expect((mocks.upload.mock.calls[0]?.[1] as Blob).type).toBe('image/jpeg');
});
test('offline saves legacy data URL without upload', async () => {
  vi.stubGlobal('navigator', { onLine: false });
  expect(await salvarArquivo(new Blob(['pdf'], { type: 'application/pdf' }), 'comprovantes')).toBe('data:application/pdf;base64,cGRm');
  expect(mocks.upload).not.toHaveBeenCalled();
});
test('network failure falls back but permission rejection does not', async () => {
  mocks.upload.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  expect(await salvarArquivo('data:application/pdf;base64,cGRm', 'comprovantes')).toBe('data:application/pdf;base64,cGRm');
  mocks.upload.mockResolvedValueOnce({ error: new Error('Forbidden') });
  await expect(salvarArquivo(new Blob(['pdf']), 'comprovantes')).rejects.toThrow('Forbidden');
});
test('legacy data URL returns unchanged', async () => {
  expect(await obterArquivoDataUrl('data:image/png;base64,YQ==')).toBe('data:image/png;base64,YQ==');
  expect(await obterArquivoUrl('data:image/png;base64,YQ==')).toBe('data:image/png;base64,YQ==');
});
test('downloads a storage reference then reuses cache offline', async () => {
  const ref = 'storage:arquivos/user-a/comprovantes/a.pdf';
  expect(await obterArquivoDataUrl(ref)).toBe('data:application/pdf;base64,cGRm');
  vi.stubGlobal('navigator', { onLine: false });
  expect(await obterArquivoDataUrl(ref)).toBe('data:application/pdf;base64,cGRm');
  expect(mocks.download).toHaveBeenCalledOnce();
});
test('offline without cache returns null', async () => {
  vi.stubGlobal('navigator', { onLine: false });
  expect(await obterArquivoDataUrl('storage:arquivos/user-a/pecas/a.jpg')).toBeNull();
  expect(mocks.download).not.toHaveBeenCalled();
});
test('another account cannot read a cached file', async () => {
  const ref = 'storage:arquivos/user-a/pecas/a.jpg';
  await obterArquivoDataUrl(ref);
  mocks.uid.mockResolvedValue('user-b');
  expect(await obterArquivoDataUrl(ref)).toBeNull();
  expect(mocks.download).toHaveBeenCalledOnce();
});
test('download failure returns null without breaking', async () => {
  mocks.download.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  expect(await obterArquivoDataUrl('storage:arquivos/user-a/pecas/a.jpg')).toBeNull();
});


test('legacy migration verifies a fresh download and preserves original bytes without resizing', async () => {
  const blob = new Blob(['pdf'], { type: 'application/pdf' });
  const hash = await hashArquivo(blob);
  const ref = await salvarArquivoLegado(blob, hash);
  expect(ref).toContain(`/legado/${hash}.pdf`);
  expect(mocks.download).toHaveBeenCalledOnce();
  expect(mocks.resize).not.toHaveBeenCalled();
  expect((mocks.upload.mock.calls[0]?.[1] as Blob).size).toBe(blob.size);
});
test('legacy migration rejects a download with a different byte size', async () => {
  const blob = new Blob(['pdf'], { type: 'application/pdf' });
  mocks.download.mockResolvedValueOnce({ data: new Blob(['truncated']), error: null });
  await expect(salvarArquivoLegado(blob, await hashArquivo(blob))).rejects.toThrow('conferência');
});
test('legacy migration rejects different bytes even when size matches', async () => {
  const blob = new Blob(['pdf'], { type: 'application/pdf' });
  mocks.download.mockResolvedValueOnce({ data: new Blob(['bad']), error: null });
  await expect(salvarArquivoLegado(blob, await hashArquivo(blob))).rejects.toThrow('conferência');
});
test('legacy migration resumes an existing upload by downloading and checking it', async () => {
  const blob = new Blob(['pdf'], { type: 'application/pdf' });
  mocks.upload.mockResolvedValueOnce({ error: { statusCode: '409' } });
  await expect(salvarArquivoLegado(blob, await hashArquivo(blob))).resolves.toContain('storage:arquivos/');
  expect(mocks.download).toHaveBeenCalledOnce();
});
