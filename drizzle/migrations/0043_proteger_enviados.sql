ALTER TABLE public.relatorios_enviados ADD COLUMN IF NOT EXISTS origem text NOT NULL DEFAULT 'compartilhado' CHECK (origem IN ('compartilhado', 'anexado'));
-- Originals sent to customers can be added and read, never replaced or removed.
CREATE POLICY enviados_sem_troca ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (bucket_id <> 'arquivos' OR (storage.foldername(name))[2] IS DISTINCT FROM 'relatorios-enviados')
  WITH CHECK (bucket_id <> 'arquivos' OR (storage.foldername(name))[2] IS DISTINCT FROM 'relatorios-enviados');
CREATE POLICY enviados_sem_exclusao ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
  USING (bucket_id <> 'arquivos' OR (storage.foldername(name))[2] IS DISTINCT FROM 'relatorios-enviados');
REVOKE ALL ON public.agendamentos, public.apontamento_pecas, public.app_access, public.app_owner, public.dados_empresa, public.lembretes, public.orcamento_itens, public.orcamentos, public.pecas, public.profiles, public.recebimentos_avulsos, public.relatorios_salvos, public.user_roles FROM anon;