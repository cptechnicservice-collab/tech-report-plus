ALTER TABLE public.apontamentos
  ADD COLUMN cliente_final text,
  ADD COLUMN diaria_moeda text NOT NULL DEFAULT 'BRL',
  ADD COLUMN diaria_valor_usd numeric;

ALTER TABLE public.relatorios_salvos
  ADD COLUMN cotacao_usd numeric,
  ADD COLUMN cotacao_data date;