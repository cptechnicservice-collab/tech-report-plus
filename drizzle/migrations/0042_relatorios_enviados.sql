ALTER TABLE public.apontamentos ADD COLUMN IF NOT EXISTS numero_serie text;
CREATE TABLE public.relatorios_enviados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  relatorio_id uuid NOT NULL,
  numero_relatorio text,
  arquivo text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  total_geral numeric NOT NULL,
  enviado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, relatorio_id, sha256),
  CHECK (arquivo LIKE 'storage:arquivos/' || user_id::text || '/%')
);
REVOKE ALL ON public.relatorios_enviados FROM anon, authenticated;
GRANT SELECT, INSERT ON public.relatorios_enviados TO authenticated;
GRANT ALL ON public.relatorios_enviados TO service_role;
ALTER TABLE public.relatorios_enviados ENABLE ROW LEVEL SECURITY;
CREATE POLICY enviados_ler ON public.relatorios_enviados FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY enviados_guardar ON public.relatorios_enviados FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY enviados_acesso ON public.relatorios_enviados AS RESTRICTIVE FOR ALL TO authenticated USING ((select public.has_app_access())) WITH CHECK ((select public.has_app_access()));