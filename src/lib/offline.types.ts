import type { DBSchema } from "idb";
export type OfflineEntity =
  | "clientes"
  | "apontamentos"
  | "apontamento_pecas"
  | "valores_vigencia"
  | "agendamentos"
  | "pecas"
  | "relatorios_salvos"
  | "recebimentos_avulsos"
  | "lembretes"
  | "dados_empresa"
  | "orcamentos"
  | "orcamento_itens";
export type Entity = OfflineEntity;
export type QueueAction = "upsert" | "delete";

export type QueueItem = {
  queueId?: number;
  entity: Entity;
  action: QueueAction;
  recordId: string;
  payload?: Record<string, unknown>;
  createdAt: number;
  attempts?: number;
  lastError?: string;
  nextAttemptAt?: number;
  userId: string;
  forcar?: boolean;
  /** Server version that is newer than this change; only the user decides which one stays. */
  conflito?: { em: string; tipo: "alterado" | "excluido" };
};

export interface OfflineDB extends DBSchema {
  cache: { key: string; value: unknown };
  queue: { key: number; value: QueueItem; indexes: { entity: Entity } };
}
