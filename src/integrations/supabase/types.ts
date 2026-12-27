export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      agendamentos: {
        Row: {
          cliente_id: string
          concluido: boolean
          created_at: string
          data: string
          data_fim: string | null
          horario: string | null
          id: string
          maquina_servico: string | null
          observacoes: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          concluido?: boolean
          created_at?: string
          data: string
          data_fim?: string | null
          horario?: string | null
          id?: string
          maquina_servico?: string | null
          observacoes?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cliente_id?: string
          concluido?: boolean
          created_at?: string
          data?: string
          data_fim?: string | null
          horario?: string | null
          id?: string
          maquina_servico?: string | null
          observacoes?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "agendamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      apontamento_pecas: {
        Row: {
          apontamento_id: string
          codigo: string | null
          created_at: string
          descricao: string
          foto_data_url: string | null
          id: string
          peca_id: string | null
          quantidade: number
          unidade: string
          updated_at: string
          user_id: string
          valor_unitario: number
        }
        ComputedFields: never
        Insert: {
          apontamento_id: string
          codigo?: string | null
          created_at?: string
          descricao: string
          foto_data_url?: string | null
          id?: string
          peca_id?: string | null
          quantidade?: number
          unidade?: string
          updated_at?: string
          user_id: string
          valor_unitario?: number
        }
        Update: {
          apontamento_id?: string
          codigo?: string | null
          created_at?: string
          descricao?: string
          foto_data_url?: string | null
          id?: string
          peca_id?: string | null
          quantidade?: number
          unidade?: string
          updated_at?: string
          user_id?: string
          valor_unitario?: number
        }
        Relationships: [
          {
            foreignKeyName: "apontamento_pecas_apontamento_id_fkey"
            columns: ["apontamento_id"]
            isOneToOne: false
            referencedRelation: "apontamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "apontamento_pecas_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
        ]
      }
      apontamentos: {
        Row: {
          alertas_confirmados: NonNullable<Json>
          cliente_final: string | null
          cliente_id: string
          created_at: string
          data: string
          despesas_moeda: string
          diaria_moeda: string
          diaria_tipo: string
          diaria_valor_usd: number | null
          external_row_id: string | null
          id: string
          intervalo_fim: string | null
          intervalo_inicio: string | null
          km_final: number | null
          km_ida: number | null
          km_inicial: number | null
          km_total: number | null
          km_volta: number | null
          maquina_servico: string | null
          numero_serie: string | null
          observacoes: string | null
          outras_despesas: number | null
          outras_despesas_descricao: string | null
          pedagio: number | null
          sync_status: string
          synced_at: string | null
          trabalho_fim: string | null
          trabalho_inicio: string | null
          updated_at: string
          usar_valores_cliente: boolean
          user_id: string | null
          viagem_ida_chegada: string | null
          viagem_ida_saida: string | null
          viagem_volta_chegada: string | null
          viagem_volta_saida: string | null
        }
        ComputedFields: never
        Insert: {
          alertas_confirmados?: NonNullable<Json>
          cliente_final?: string | null
          cliente_id: string
          created_at?: string
          data: string
          despesas_moeda?: string
          diaria_moeda?: string
          diaria_tipo?: string
          diaria_valor_usd?: number | null
          external_row_id?: string | null
          id?: string
          intervalo_fim?: string | null
          intervalo_inicio?: string | null
          km_final?: number | null
          km_ida?: number | null
          km_inicial?: number | null
          km_total?: number | null
          km_volta?: number | null
          maquina_servico?: string | null
          numero_serie?: string | null
          observacoes?: string | null
          outras_despesas?: number | null
          outras_despesas_descricao?: string | null
          pedagio?: number | null
          sync_status?: string
          synced_at?: string | null
          trabalho_fim?: string | null
          trabalho_inicio?: string | null
          updated_at?: string
          usar_valores_cliente?: boolean
          user_id?: string | null
          viagem_ida_chegada?: string | null
          viagem_ida_saida?: string | null
          viagem_volta_chegada?: string | null
          viagem_volta_saida?: string | null
        }
        Update: {
          alertas_confirmados?: NonNullable<Json>
          cliente_final?: string | null
          cliente_id?: string
          created_at?: string
          data?: string
          despesas_moeda?: string
          diaria_moeda?: string
          diaria_tipo?: string
          diaria_valor_usd?: number | null
          external_row_id?: string | null
          id?: string
          intervalo_fim?: string | null
          intervalo_inicio?: string | null
          km_final?: number | null
          km_ida?: number | null
          km_inicial?: number | null
          km_total?: number | null
          km_volta?: number | null
          maquina_servico?: string | null
          numero_serie?: string | null
          observacoes?: string | null
          outras_despesas?: number | null
          outras_despesas_descricao?: string | null
          pedagio?: number | null
          sync_status?: string
          synced_at?: string | null
          trabalho_fim?: string | null
          trabalho_inicio?: string | null
          updated_at?: string
          usar_valores_cliente?: boolean
          user_id?: string | null
          viagem_ida_chegada?: string | null
          viagem_ida_saida?: string | null
          viagem_volta_chegada?: string | null
          viagem_volta_saida?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "apontamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      app_access: {
        Row: {
          status: string
          updated_at: string
          updated_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          status?: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
        }
        Update: {
          status?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      app_owner: {
        Row: {
          created_at: string
          singleton: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          singleton?: boolean
          user_id: string
        }
        Update: {
          created_at?: string
          singleton?: boolean
          user_id?: string
        }
        Relationships: []
      }
      arquivos_backup_legado: {
        Row: {
          caminho: string
          created_at: string
          data_url: string
          id: string
          registro_id: string
          storage_ref: string | null
          tabela: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          caminho: string
          created_at?: string
          data_url: string
          id?: string
          registro_id: string
          storage_ref?: string | null
          tabela: string
          user_id?: string
        }
        Update: {
          caminho?: string
          created_at?: string
          data_url?: string
          id?: string
          registro_id?: string
          storage_ref?: string | null
          tabela?: string
          user_id?: string
        }
        Relationships: []
      }
      clientes: {
        Row: {
          ativo: boolean
          bairro: string | null
          cep: string | null
          cidade: string | null
          cnpj: string | null
          complemento: string | null
          contato: string | null
          created_at: string
          email: string | null
          id: string
          logradouro: string | null
          nome: string
          numero: string | null
          observacoes: string | null
          razao_social: string | null
          telefone: string | null
          uf: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          contato?: string | null
          created_at?: string
          email?: string | null
          id?: string
          logradouro?: string | null
          nome: string
          numero?: string | null
          observacoes?: string | null
          razao_social?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          contato?: string | null
          created_at?: string
          email?: string | null
          id?: string
          logradouro?: string | null
          nome?: string
          numero?: string | null
          observacoes?: string | null
          razao_social?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      dados_empresa: {
        Row: {
          bairro: string | null
          cep: string | null
          cidade: string | null
          cnpj: string
          complemento: string | null
          contato: string
          created_at: string
          email: string
          id: string
          logo_data_url: string | null
          logradouro: string | null
          nome_fantasia: string
          numero: string | null
          telefone: string | null
          uf: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string
          complemento?: string | null
          contato?: string
          created_at?: string
          email?: string
          id?: string
          logo_data_url?: string | null
          logradouro?: string | null
          nome_fantasia?: string
          numero?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string
          complemento?: string | null
          contato?: string
          created_at?: string
          email?: string
          id?: string
          logo_data_url?: string | null
          logradouro?: string | null
          nome_fantasia?: string
          numero?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      lembretes: {
        Row: {
          concluido: boolean
          created_at: string
          data_prevista: string | null
          id: string
          titulo: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          concluido?: boolean
          created_at?: string
          data_prevista?: string | null
          id?: string
          titulo: string
          updated_at?: string
          user_id: string
        }
        Update: {
          concluido?: boolean
          created_at?: string
          data_prevista?: string | null
          id?: string
          titulo?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      orcamento_itens: {
        Row: {
          codigo: string | null
          created_at: string
          foto_data_url: string | null
          id: string
          nome: string
          orcamento_id: string
          ordem: number
          peca_id: string | null
          quantidade: number
          tipo: string
          unidade: string
          updated_at: string
          user_id: string
          valor_unitario: number
        }
        ComputedFields: never
        Insert: {
          codigo?: string | null
          created_at?: string
          foto_data_url?: string | null
          id?: string
          nome: string
          orcamento_id: string
          ordem?: number
          peca_id?: string | null
          quantidade?: number
          tipo?: string
          unidade?: string
          updated_at?: string
          user_id: string
          valor_unitario?: number
        }
        Update: {
          codigo?: string | null
          created_at?: string
          foto_data_url?: string | null
          id?: string
          nome?: string
          orcamento_id?: string
          ordem?: number
          peca_id?: string | null
          quantidade?: number
          tipo?: string
          unidade?: string
          updated_at?: string
          user_id?: string
          valor_unitario?: number
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_itens_orcamento_id_fkey"
            columns: ["orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamento_itens_peca_id_fkey"
            columns: ["peca_id"]
            isOneToOne: false
            referencedRelation: "pecas"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamentos: {
        Row: {
          cliente_id: string | null
          cliente_snapshot: NonNullable<Json>
          condicoes_pagamento: string | null
          created_at: string
          data: string
          desconto_tipo: string
          desconto_valor: number
          formas_pagamento: NonNullable<Json>
          id: string
          numero: string
          observacoes: string | null
          status: string
          subtotal: number
          total: number
          total_produtos: number
          total_servicos: number
          updated_at: string
          user_id: string
          validade_dias: number
        }
        ComputedFields: never
        Insert: {
          cliente_id?: string | null
          cliente_snapshot: NonNullable<Json>
          condicoes_pagamento?: string | null
          created_at?: string
          data: string
          desconto_tipo?: string
          desconto_valor?: number
          formas_pagamento?: NonNullable<Json>
          id?: string
          numero: string
          observacoes?: string | null
          status?: string
          subtotal?: number
          total?: number
          total_produtos?: number
          total_servicos?: number
          updated_at?: string
          user_id: string
          validade_dias?: number
        }
        Update: {
          cliente_id?: string | null
          cliente_snapshot?: NonNullable<Json>
          condicoes_pagamento?: string | null
          created_at?: string
          data?: string
          desconto_tipo?: string
          desconto_valor?: number
          formas_pagamento?: NonNullable<Json>
          id?: string
          numero?: string
          observacoes?: string | null
          status?: string
          subtotal?: number
          total?: number
          total_produtos?: number
          total_servicos?: number
          updated_at?: string
          user_id?: string
          validade_dias?: number
        }
        Relationships: [
          {
            foreignKeyName: "orcamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      pecas: {
        Row: {
          codigo: string | null
          created_at: string
          descricao: string
          foto_data_url: string | null
          id: string
          observacoes: string | null
          preco: number
          unidade: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          codigo?: string | null
          created_at?: string
          descricao: string
          foto_data_url?: string | null
          id?: string
          observacoes?: string | null
          preco?: number
          unidade?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          codigo?: string | null
          created_at?: string
          descricao?: string
          foto_data_url?: string | null
          id?: string
          observacoes?: string | null
          preco?: number
          unidade?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      recebimentos_avulsos: {
        Row: {
          cliente_id: string
          created_at: string
          data_recebimento: string
          forma_pagamento: string | null
          id: string
          observacao: string | null
          updated_at: string
          user_id: string
          valor: number
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          created_at?: string
          data_recebimento?: string
          forma_pagamento?: string | null
          id?: string
          observacao?: string | null
          updated_at?: string
          user_id: string
          valor: number
        }
        Update: {
          cliente_id?: string
          created_at?: string
          data_recebimento?: string
          forma_pagamento?: string | null
          id?: string
          observacao?: string | null
          updated_at?: string
          user_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "recebimentos_avulsos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      registros_versoes: {
        Row: {
          created_at: string
          dados: NonNullable<Json>
          id: string
          operacao: string
          registro_id: string
          tabela: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dados: NonNullable<Json>
          id?: string
          operacao: string
          registro_id: string
          tabela: string
          user_id: string
        }
        Update: {
          created_at?: string
          dados?: NonNullable<Json>
          id?: string
          operacao?: string
          registro_id?: string
          tabela?: string
          user_id?: string
        }
        Relationships: []
      }
      relatorios_enviados: {
        Row: {
          arquivo: string
          enviado_em: string
          id: string
          numero_relatorio: string | null
          origem: string
          relatorio_id: string
          sha256: string
          total_geral: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          arquivo: string
          enviado_em?: string
          id?: string
          numero_relatorio?: string | null
          origem?: string
          relatorio_id: string
          sha256: string
          total_geral: number
          user_id: string
        }
        Update: {
          arquivo?: string
          enviado_em?: string
          id?: string
          numero_relatorio?: string | null
          origem?: string
          relatorio_id?: string
          sha256?: string
          total_geral?: number
          user_id?: string
        }
        Relationships: []
      }
      relatorios_salvos: {
        Row: {
          alertas_confirmados: NonNullable<Json>
          apontamentos_snapshot: NonNullable<Json>
          cliente_id: string | null
          cliente_nome: string
          cliente_snapshot: NonNullable<Json>
          cotacao_data: string | null
          cotacao_usd: number | null
          created_at: string
          data_pagamento_prevista: string | null
          data_recebimento: string | null
          desconto: number
          despesas_snapshot: NonNullable<Json>
          fim: string
          financeiro_snapshot: NonNullable<Json>
          forma_pagamento: string | null
          id: string
          inicio: string
          numero_relatorio: string | null
          observacao_relatorio: string
          pagamento_status: string
          parcelas: NonNullable<Json>
          pecas_snapshot: NonNullable<Json>
          source_orcamento_id: string | null
          status_relatorio: string
          total_despesas: number
          total_geral: number
          total_pecas: number
          total_servicos: number
          updated_at: string
          user_id: string
          valor_recebido: number
          valores_snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          alertas_confirmados?: NonNullable<Json>
          apontamentos_snapshot?: NonNullable<Json>
          cliente_id?: string | null
          cliente_nome: string
          cliente_snapshot: NonNullable<Json>
          cotacao_data?: string | null
          cotacao_usd?: number | null
          created_at?: string
          data_pagamento_prevista?: string | null
          data_recebimento?: string | null
          desconto?: number
          despesas_snapshot?: NonNullable<Json>
          fim: string
          financeiro_snapshot?: NonNullable<Json>
          forma_pagamento?: string | null
          id?: string
          inicio: string
          numero_relatorio?: string | null
          observacao_relatorio?: string
          pagamento_status?: string
          parcelas?: NonNullable<Json>
          pecas_snapshot?: NonNullable<Json>
          source_orcamento_id?: string | null
          status_relatorio?: string
          total_despesas?: number
          total_geral?: number
          total_pecas?: number
          total_servicos?: number
          updated_at?: string
          user_id: string
          valor_recebido?: number
          valores_snapshot?: NonNullable<Json>
        }
        Update: {
          alertas_confirmados?: NonNullable<Json>
          apontamentos_snapshot?: NonNullable<Json>
          cliente_id?: string | null
          cliente_nome?: string
          cliente_snapshot?: NonNullable<Json>
          cotacao_data?: string | null
          cotacao_usd?: number | null
          created_at?: string
          data_pagamento_prevista?: string | null
          data_recebimento?: string | null
          desconto?: number
          despesas_snapshot?: NonNullable<Json>
          fim?: string
          financeiro_snapshot?: NonNullable<Json>
          forma_pagamento?: string | null
          id?: string
          inicio?: string
          numero_relatorio?: string | null
          observacao_relatorio?: string
          pagamento_status?: string
          parcelas?: NonNullable<Json>
          pecas_snapshot?: NonNullable<Json>
          source_orcamento_id?: string | null
          status_relatorio?: string
          total_despesas?: number
          total_geral?: number
          total_pecas?: number
          total_servicos?: number
          updated_at?: string
          user_id?: string
          valor_recebido?: number
          valores_snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "relatorios_salvos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relatorios_salvos_source_orcamento_id_fkey"
            columns: ["source_orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      valores_vigencia: {
        Row: {
          cliente_id: string | null
          created_at: string
          id: string
          updated_at: string
          user_id: string | null
          valor_diaria_inteira: number
          valor_diaria_usd: number | null
          valor_hora_trabalhada: number
          valor_hora_viagem: number
          valor_km: number
          valor_meia_diaria: number
          vigencia: string
        }
        ComputedFields: never
        Insert: {
          cliente_id?: string | null
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string | null
          valor_diaria_inteira?: number
          valor_diaria_usd?: number | null
          valor_hora_trabalhada?: number
          valor_hora_viagem?: number
          valor_km?: number
          valor_meia_diaria?: number
          vigencia: string
        }
        Update: {
          cliente_id?: string | null
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string | null
          valor_diaria_inteira?: number
          valor_diaria_usd?: number | null
          valor_hora_trabalhada?: number
          valor_hora_viagem?: number
          valor_km?: number
          valor_meia_diaria?: number
          vigencia?: string
        }
        Relationships: [
          {
            foreignKeyName: "valores_vigencia_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      account_role_for: { Args: { target_user_id: string }; Returns: string }
      get_app_access: { Args: Record<PropertyKey, never>; Returns: Json }
      has_app_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_access_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      list_app_users: { Args: Record<PropertyKey, never>; Returns: Json }
      set_account_role: {
        Args: { new_role: string; target_user_id: string }
        Returns: undefined
      }
      set_app_access: {
        Args: { new_status: string; target_user_id: string }
        Returns: undefined
      }
      substituir_arquivo_legado: {
        Args: {
          p_caminho: string
          p_campo: string
          p_id: string
          p_original: string
          p_path: string[]
          p_ref: string
          p_tabela: string
        }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
