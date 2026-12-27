import { supabase } from "@/integrations/supabase/client";
import { mergeListCache } from "@/lib/list-cache";
import { offlineCacheKeys, readCached } from "@/lib/offline";

export type ApontamentoPeca = {
  id: string;
  user_id: string;
  apontamento_id: string;
  peca_id: string | null;
  descricao: string;
  codigo: string | null;
  unidade: string;
  valor_unitario: number;
  quantidade: number;
  foto_data_url: string | null;
  created_at: string;
  updated_at: string;
};

export async function fetchApontamentoPecas(): Promise<ApontamentoPeca[]> {
  const { data, error } = await supabase
    .from("apontamento_pecas")
    .select("*")
    .order("created_at", { ascending: true });

  if (error) {
    const cached = await readCached<ApontamentoPeca[]>(offlineCacheKeys.apontamentoPecas);
    if (cached) return cached;
    throw error;
  }

  // Parts still waiting to be sent stay visible.
  return mergeListCache(offlineCacheKeys.apontamentoPecas, "apontamento_pecas", (data ?? []) as ApontamentoPeca[]);
}