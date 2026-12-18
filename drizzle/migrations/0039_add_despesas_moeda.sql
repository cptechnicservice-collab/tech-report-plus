ALTER TABLE public.apontamentos
  ADD COLUMN despesas_moeda text NOT NULL DEFAULT 'BRL';

ALTER TABLE public.apontamentos
  ADD CONSTRAINT apontamentos_despesas_moeda_check
  CHECK (despesas_moeda IN ('BRL', 'USD'));