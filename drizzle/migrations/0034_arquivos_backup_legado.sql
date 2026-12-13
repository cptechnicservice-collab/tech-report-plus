CREATE TABLE public.arquivos_backup_legado (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL DEFAULT auth.uid(),
 tabela text NOT NULL, registro_id uuid NOT NULL, caminho text NOT NULL,
 data_url text NOT NULL, storage_ref text, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (user_id, tabela, registro_id, caminho, storage_ref)
);
REVOKE ALL ON public.arquivos_backup_legado FROM anon, authenticated;
GRANT SELECT, INSERT ON public.arquivos_backup_legado TO authenticated;
GRANT ALL ON public.arquivos_backup_legado TO service_role;
CREATE INDEX arquivos_backup_legado_user_created ON public.arquivos_backup_legado (user_id, created_at DESC);
ALTER TABLE public.arquivos_backup_legado ENABLE ROW LEVEL SECURITY;
CREATE POLICY arquivos_backup_select_own ON public.arquivos_backup_legado FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY arquivos_backup_insert_own ON public.arquivos_backup_legado FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY arquivos_backup_access ON public.arquivos_backup_legado AS RESTRICTIVE FOR ALL TO authenticated USING ((select public.has_app_access())) WITH CHECK ((select public.has_app_access()));
CREATE FUNCTION public.substituir_arquivo_legado(p_tabela text, p_id uuid, p_campo text, p_path text[], p_original text, p_ref text, p_caminho text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE alterados integer;
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_app_access() THEN RAISE EXCEPTION 'Acesso não autorizado'; END IF;
 IF p_ref NOT LIKE 'storage:arquivos/' || auth.uid()::text || '/legado/%' THEN RAISE EXCEPTION 'Referência inválida'; END IF;
 IF NOT ((p_tabela IN ('pecas','apontamento_pecas','orcamento_itens') AND p_campo = 'foto_data_url' AND cardinality(p_path)=0)
  OR (p_tabela='dados_empresa' AND p_campo='logo_data_url' AND cardinality(p_path)=0)
  OR (p_tabela='relatorios_salvos' AND p_campo='pecas_snapshot' AND cardinality(p_path)=2 AND p_path[1] ~ '^[0-9]+$' AND p_path[2]='foto_data_url')
  OR (p_tabela='relatorios_salvos' AND p_campo='despesas_snapshot' AND cardinality(p_path) IN (3,4) AND p_path[1] ~ '^[0-9]+$' AND p_path[2]='anexos' AND p_path[3] ~ '^[0-9]+$' AND (cardinality(p_path)=3 OR p_path[4]='conteudo'))) THEN
  RAISE EXCEPTION 'Campo inválido';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.arquivos_backup_legado WHERE user_id=auth.uid() AND tabela=p_tabela AND registro_id=p_id AND caminho=p_caminho AND data_url=p_original AND storage_ref=p_ref) THEN RAISE EXCEPTION 'Backup obrigatório'; END IF;
 IF cardinality(p_path)=0 THEN
  EXECUTE pg_catalog.format('UPDATE public.%I SET %I=$1 WHERE id=$2 AND user_id=$3 AND %I=$4', p_tabela,p_campo,p_campo) USING p_ref,p_id,auth.uid(),p_original;
 ELSE
  EXECUTE pg_catalog.format('UPDATE public.%I SET %I=pg_catalog.jsonb_set(%I,$1,pg_catalog.to_jsonb($2::text),false) WHERE id=$3 AND user_id=$4 AND %I #>> $1=$5',p_tabela,p_campo,p_campo,p_campo) USING p_path,p_ref,p_id,auth.uid(),p_original;
 END IF;
 GET DIAGNOSTICS alterados = ROW_COUNT;
 RETURN alterados=1;
END;
$$;
REVOKE ALL ON FUNCTION public.substituir_arquivo_legado(text,uuid,text,text[],text,text,text) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.substituir_arquivo_legado(text,uuid,text,text[],text,text,text) TO authenticated;