CREATE TABLE public.registros_versoes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, tabela text NOT NULL, registro_id uuid NOT NULL, operacao text NOT NULL CHECK (operacao IN ('update','delete')), dados jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX registros_versoes_busca ON public.registros_versoes(user_id,tabela,registro_id,created_at DESC);
REVOKE ALL ON public.registros_versoes FROM anon, authenticated;
GRANT SELECT ON public.registros_versoes TO authenticated;
GRANT ALL ON public.registros_versoes TO service_role;
ALTER TABLE public.registros_versoes ENABLE ROW LEVEL SECURITY;
CREATE POLICY versoes_dono ON public.registros_versoes FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY versoes_acesso ON public.registros_versoes AS RESTRICTIVE FOR SELECT TO authenticated USING ((select public.has_app_access()));
CREATE FUNCTION public.guardar_versao() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE anterior jsonb := to_jsonb(OLD); filhos jsonb;
BEGIN
 IF OLD.user_id IS NULL THEN RETURN OLD; END IF;
 IF TG_OP = 'UPDATE' THEN
  IF anterior - ARRAY['updated_at','sync_status','synced_at','alertas_confirmados'] = to_jsonb(NEW) - ARRAY['updated_at','sync_status','synced_at','alertas_confirmados'] THEN RETURN NEW; END IF;
 ELSIF TG_TABLE_NAME = 'apontamentos' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.id),'[]'::jsonb) INTO filhos FROM public.apontamento_pecas p WHERE p.apontamento_id = OLD.id;
  anterior := anterior || jsonb_build_object('_pecas',filhos);
 ELSIF TG_TABLE_NAME = 'orcamentos' THEN
  SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY i.id),'[]'::jsonb) INTO filhos FROM public.orcamento_itens i WHERE i.orcamento_id = OLD.id;
  anterior := anterior || jsonb_build_object('_itens',filhos);
 END IF;
 INSERT INTO public.registros_versoes(user_id,tabela,registro_id,operacao,dados) VALUES (OLD.user_id,TG_TABLE_NAME,OLD.id,lower(TG_OP),anterior);
 IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guardar_versao() FROM public, anon, authenticated;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['relatorios_salvos','apontamentos','clientes','valores_vigencia','recebimentos_avulsos','orcamentos','pecas'] LOOP
 EXECUTE format('CREATE TRIGGER guardar_versao_delete BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guardar_versao()',t);
 EXECUTE format('CREATE TRIGGER guardar_versao_update AFTER UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guardar_versao()',t);
END LOOP; END $$;