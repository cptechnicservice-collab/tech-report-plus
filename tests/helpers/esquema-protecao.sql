-- Test-only copy of the tables covered by trash, versions and backup.
CREATE FUNCTION public.set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$
;
CREATE TABLE agendamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, cliente_id uuid NOT NULL, data date NOT NULL, maquina_servico text, concluido boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), data_fim date);
CREATE TABLE apontamento_pecas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, apontamento_id uuid NOT NULL, peca_id uuid, descricao text NOT NULL, codigo text, unidade text DEFAULT 'unidade', valor_unitario numeric DEFAULT 0, quantidade numeric DEFAULT 1, foto_data_url text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE apontamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), data date NOT NULL, cliente_id uuid NOT NULL, maquina_servico text, trabalho_inicio time, trabalho_fim time, sync_status text DEFAULT 'pending', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), diaria_tipo text DEFAULT 'nenhuma', user_id uuid, usar_valores_cliente boolean DEFAULT false, diaria_moeda text DEFAULT 'BRL', despesas_moeda text DEFAULT 'BRL', alertas_confirmados jsonb DEFAULT '[]'::jsonb);
CREATE TABLE clientes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nome text NOT NULL, ativo boolean DEFAULT true, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), user_id uuid);
CREATE TABLE dados_empresa(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, nome_fantasia text NOT NULL, cnpj text NOT NULL, email text NOT NULL, contato text NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE lembretes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, titulo text NOT NULL, data_prevista date, concluido boolean DEFAULT false, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE orcamento_itens(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, orcamento_id uuid NOT NULL, peca_id uuid, tipo text DEFAULT 'produto', nome text NOT NULL, codigo text, quantidade numeric DEFAULT 1, unidade text DEFAULT 'un', valor_unitario numeric DEFAULT 0, foto_data_url text, ordem integer DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE orcamentos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, numero text NOT NULL, cliente_id uuid, cliente_snapshot jsonb NOT NULL, data date NOT NULL, validade_dias integer DEFAULT 15, desconto_tipo text DEFAULT 'valor', desconto_valor numeric DEFAULT 0, formas_pagamento jsonb DEFAULT '[]'::jsonb, status text DEFAULT 'rascunho', total_produtos numeric DEFAULT 0, total_servicos numeric DEFAULT 0, subtotal numeric DEFAULT 0, total numeric DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE pecas(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, descricao text NOT NULL, codigo text, unidade text DEFAULT 'unidade', preco numeric DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), foto_data_url text);
CREATE TABLE recebimentos_avulsos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, cliente_id uuid NOT NULL, valor numeric NOT NULL, data_recebimento date DEFAULT CURRENT_DATE, forma_pagamento text, observacao text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE relatorios_salvos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL, cliente_id uuid, cliente_nome text NOT NULL, inicio date NOT NULL, fim date NOT NULL, total_servicos numeric DEFAULT 0, total_pecas numeric DEFAULT 0, total_geral numeric DEFAULT 0, cliente_snapshot jsonb NOT NULL, apontamentos_snapshot jsonb DEFAULT '[]'::jsonb, valores_snapshot jsonb DEFAULT '[]'::jsonb, pecas_snapshot jsonb DEFAULT '[]'::jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), financeiro_snapshot jsonb DEFAULT '{}'::jsonb, pagamento_status text DEFAULT 'pendente', valor_recebido numeric DEFAULT 0, data_recebimento date, forma_pagamento text, observacao_relatorio text DEFAULT '', despesas_snapshot jsonb DEFAULT '[]'::jsonb, total_despesas numeric DEFAULT 0, numero_relatorio text, desconto numeric DEFAULT 0, status_relatorio text DEFAULT 'pendente', source_orcamento_id uuid, parcelas jsonb DEFAULT '[]'::jsonb, data_pagamento_prevista date, cotacao_usd numeric, cotacao_data date, alertas_confirmados jsonb DEFAULT '[]'::jsonb);
CREATE TABLE valores_vigencia(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vigencia date NOT NULL, valor_hora_trabalhada numeric DEFAULT 0, valor_hora_viagem numeric DEFAULT 0, valor_km numeric DEFAULT 0, valor_diaria_inteira numeric DEFAULT 0, valor_meia_diaria numeric DEFAULT 0, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), user_id uuid, cliente_id uuid);
ALTER TABLE relatorios_salvos ADD CONSTRAINT relatorios_salvos_recebimento_consistente_check CHECK ((((valor_recebido = (0)::numeric) AND (pagamento_status = 'pendente')) OR ((valor_recebido > (0)::numeric) AND (data_recebimento IS NOT NULL) AND (forma_pagamento IS NOT NULL) AND (pagamento_status = ANY (ARRAY['parcial', 'pago'])))));
ALTER TABLE dados_empresa ADD UNIQUE (user_id);
ALTER TABLE orcamentos ADD UNIQUE (user_id, numero);
CREATE UNIQUE INDEX relatorios_salvos_numero_relatorio_unique_idx ON relatorios_salvos (numero_relatorio) WHERE (numero_relatorio IS NOT NULL);
CREATE UNIQUE INDEX relatorios_salvos_user_source_orcamento_unique_idx ON relatorios_salvos (user_id, source_orcamento_id) WHERE (source_orcamento_id IS NOT NULL);
ALTER TABLE apontamentos ADD FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT;
ALTER TABLE valores_vigencia ADD FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE;
ALTER TABLE orcamento_itens ADD FOREIGN KEY (orcamento_id) REFERENCES orcamentos(id) ON DELETE CASCADE;
ALTER TABLE orcamento_itens ADD FOREIGN KEY (peca_id) REFERENCES pecas(id) ON DELETE SET NULL;
ALTER TABLE orcamentos ADD FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL;
ALTER TABLE relatorios_salvos ADD FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL;
ALTER TABLE apontamento_pecas ADD FOREIGN KEY (apontamento_id) REFERENCES apontamentos(id) ON DELETE CASCADE;
ALTER TABLE apontamento_pecas ADD FOREIGN KEY (peca_id) REFERENCES pecas(id) ON DELETE SET NULL;
ALTER TABLE recebimentos_avulsos ADD FOREIGN KEY (cliente_id) REFERENCES clientes(id);
ALTER TABLE relatorios_salvos ADD FOREIGN KEY (source_orcamento_id) REFERENCES orcamentos(id) ON DELETE SET NULL;
ALTER TABLE agendamentos ADD FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT;
