import {expect,test,vi} from 'vitest';
import type {Cliente} from '@/lib/apontamentos';
import {generateClientReport} from '@/lib/pdf-report.report';
import {calcularValoresPeriodo} from '@/lib/financeiro';
const {share,logo,toastErro}=vi.hoisted(()=>({share:vi.fn(),logo:vi.fn(),toastErro:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}));
vi.mock('@/lib/empresa',()=>({ensureEmpresa:async()=>({})}));
vi.mock('@/lib/arquivos',()=>({obterArquivoDataUrl:async()=>null}));
vi.mock('sonner',()=>({toast:{warning:toastErro,error:toastErro}}));
vi.mock('@/lib/pdf-report.utils',async(original)=>({...await original<typeof import('@/lib/pdf-report.utils')>(),imageUrlToDataUrl:logo,fallbackLogo:async()=>'',shareOrDownloadPdf:share,shareOrDownloadBlob:share}));
test('PDF continua quando logo falha offline',async()=>{
 logo.mockRejectedValue(new Error('offline'));share.mockClear();
 await generateClientReport({id:'c',nome:'TESTE'} as Cliente,[],[],[],'2026-12-01','2026-12-01');
 expect(share).toHaveBeenCalledOnce();
});
test('PDF pagina 200 linhas e identifica comprovantes ausentes com USD misto',async()=>{
 logo.mockResolvedValue('');share.mockClear();toastErro.mockClear();
 const f=calcularValoresPeriodo([{data:'2026-12-01',diaria_tipo:'inteira',diaria_moeda:'USD',diaria_valor_usd:45,despesas_moeda:'USD',outras_despesas:8.3}],[],{cotacaoUsd:5.4321});
 await generateClientReport({id:'c',nome:'TESTE'} as Cliente,[],[],[],'2026-12-01','2026-12-01',f,Array.from({length:200},(_,i)=>`LINHA ${i+1}`).join('\n'),[{id:'d',descricao:'Taxi',valor:5,anexos:[{tipo:'imagem',nome:'taxi.jpg',conteudo:'inexistente'}]}]);
 const doc=share.mock.calls[0]?.[0] as import('jspdf').jsPDF;
 expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(4);
 for (let i=1;i<=200;i++) expect(doc.output()).toContain(`LINHA ${i}`);
 expect(doc.output()).toContain('taxi.jpg');
 if (process.env['ETAPA1_PDF_QA']) { const { writeFile } = await import('node:fs/promises'); await writeFile('/tmp/etapa1-robusto.pdf',new Uint8Array(doc.output('arraybuffer'))); }
 expect(toastErro).toHaveBeenCalledWith('1 comprovante(s) não puderam ser incluídos');
 expect(doc.output()).toContain('289,53');
});

test('PDF ausente ganha página identificada e aviso, sem omissão silenciosa',async()=>{
 logo.mockResolvedValue('');share.mockClear();toastErro.mockClear();
 await generateClientReport({id:'c',nome:'TESTE'} as Cliente,[],[],[],'2026-12-01','2026-12-01',undefined,'',[{id:'d',descricao:'Hotel',valor:5,anexos:[{tipo:'pdf',nome:'hotel.pdf',conteudo:'inexistente'}]}]);
 const blob=share.mock.calls[0]?.[0] as Blob;
 const {PDFDocument}=await import('pdf-lib');const pdf=await PDFDocument.load(await blob.arrayBuffer());
 expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
 expect(toastErro).toHaveBeenCalledWith('1 comprovante(s) não puderam ser incluídos');
 const bytes=new TextDecoder('latin1').decode(await blob.arrayBuffer());
 // jsPDF's missing-file page is retained before merge; verify decoded stream text.
 const {inflateSync}=await import('node:zlib');
 const {PDFRawStream,PDFName}=await import('pdf-lib');
 const page=pdf.getPages().at(-1)!;
 const content=page.node.Contents();
 const streams=content instanceof PDFRawStream ? [content] : (content && 'asArray' in content ? content.asArray().map(ref=>pdf.context.lookup(ref)) : []);
 const texto=streams.map(stream=>stream instanceof PDFRawStream ? new TextDecoder('latin1').decode(stream.dict.get(PDFName.of('Filter')) ? inflateSync(stream.getContents()) : stream.getContents()) : '').join('');
 expect(texto || bytes).toContain('hotel.pdf');
});
