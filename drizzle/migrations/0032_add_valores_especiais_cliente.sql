ALTER TABLE public.valores_vigencia ADD COLUMN cliente_id uuid NULL REFERENCES public.clientes(id) ON DELETE CASCADE;
CREATE INDEX valores_vigencia_user_cliente_vigencia_idx ON public.valores_vigencia (user_id, cliente_id, vigencia);
ALTER TABLE public.apontamentos ADD COLUMN usar_valores_cliente boolean NOT NULL DEFAULT false;