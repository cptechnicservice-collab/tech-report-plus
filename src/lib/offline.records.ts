import { supabase } from "@/integrations/supabase/client";
import type { Json, TablesInsert } from "@/integrations/supabase/types";
import type { ApontamentoComCliente, Cliente } from "@/lib/apontamentos";
import type { AgendamentoComCliente } from "@/lib/agenda";
import type { ValorVigencia } from "@/lib/financeiro";
import type { Peca } from "@/lib/pecas";
import type { RelatorioSalvo } from "@/lib/relatorios";
import type { DadosEmpresa } from "@/lib/empresa";
import type { Orcamento, OrcamentoItem } from "@/lib/orcamentos";
import type { ApontamentoPeca } from "@/lib/apontamento-pecas";
import { assertApontamentoValid } from "@/lib/apontamento-validation";
import { CACHE_CLIENTES, CACHE_APONTAMENTOS, CACHE_APONTAMENTO_PECAS, CACHE_VALORES, CACHE_AGENDAMENTOS, CACHE_PECAS, CACHE_RELATORIOS, CACHE_EMPRESA, CACHE_ORCAMENTOS } from "./offline.storage";
import { readCached, writeCached } from "./offline.cache";
import { enqueue, requireUserId } from "./offline.queue";
import { comFila } from "./offline.escrita";
import { baseDaFila, gravarAgora, paiNaFila } from "./offline.enviar";
import { esperarNaFila, isOffline, timeoutSignal } from "./offline.utils";
type ClienteWrite = Omit<Cliente, "created_at" | "updated_at" | "user_id"> &
  Partial<Pick<Cliente, "created_at" | "updated_at" | "user_id">>;

async function saveClienteDireto(payload: ClienteWrite) {
  const userId = await requireUserId();
  payload = { ...payload, nome: payload.nome.toUpperCase(), user_id: userId };
  const now = new Date().toISOString();
  const cliente: Cliente = { created_at: now, updated_at: now, ...payload, user_id: userId };
  const cached = (await readCached<Cliente[]>(CACHE_CLIENTES)) ?? [];
  const envio = await gravarAgora({ entity: "clientes", recordId: cliente.id, payload: payload, userId, revisao: payload.updated_at ?? cached.find((item) => item.id === cliente.id)?.updated_at });
  if (envio.gravado) {
    if (envio.em) cliente.updated_at = envio.em;
    await writeCached(CACHE_CLIENTES, [
      ...cached.filter((item) => item.id !== cliente.id),
      cliente,
    ]);
    return { cliente, queued: false };
  }
  await enqueue({ entity: "clientes", action: "upsert", recordId: cliente.id, payload, userId, ...envio.fila });
  await writeCached(CACHE_CLIENTES, [...cached.filter((item) => item.id !== cliente.id), cliente]);
  return { cliente, queued: true };
}

type ApontamentoWrite = Omit<
  ApontamentoComCliente,
  "clientes" | "created_at" | "updated_at" | "user_id"
> &
  Partial<Pick<ApontamentoComCliente, "created_at" | "updated_at" | "user_id">>;

async function saveApontamentoDireto(payload: ApontamentoWrite) {
  assertApontamentoValid(payload);
  const userId = await requireUserId();
  payload = { ...payload, alertas_confirmados: payload.alertas_confirmados ?? [], user_id: userId };
  const now = new Date().toISOString();
  const clientes = (await readCached<Cliente[]>(CACHE_CLIENTES)) ?? [];
  const record: ApontamentoComCliente = {
    created_at: now,
    updated_at: now,
    ...payload,
    user_id: userId,
    clientes: clientes.find((cliente) => cliente.id === payload.cliente_id) ?? null,
  };
  const cached = (await readCached<ApontamentoComCliente[]>(CACHE_APONTAMENTOS)) ?? [];
  const nextCache = [record, ...cached.filter((item) => item.id !== record.id)].sort((a, b) =>
    `${b.data}${b.created_at}`.localeCompare(`${a.data}${a.created_at}`),
  );

  const dbPayload: TablesInsert<"apontamentos"> = {
    ...payload,
    diaria_moeda: payload.diaria_moeda ?? "BRL",
    despesas_moeda: payload.despesas_moeda ?? "BRL",
  };
  const envio = await gravarAgora({ entity: "apontamentos", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? cached.find((item) => item.id === record.id)?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    await writeCached(CACHE_APONTAMENTOS, nextCache);
    return { record, queued: false };
  }
  await enqueue({
    entity: "apontamentos",
    action: "upsert",
    recordId: record.id,
    payload: dbPayload,
    userId,
    ...envio.fila,
  });
  await writeCached(CACHE_APONTAMENTOS, nextCache);
  return { record, queued: true };
}

type ApontamentoPecaWrite = Omit<ApontamentoPeca, "created_at" | "updated_at" | "user_id">;

async function saveApontamentoPecasDireto(
  apontamentoId: string,
  items: ApontamentoPecaWrite[],
) {
  const userId = await requireUserId();
  const now = new Date().toISOString();
  const cached = (await readCached<ApontamentoPeca[]>(CACHE_APONTAMENTO_PECAS)) ?? [];
  const previous = cached.filter((item) => item.apontamento_id === apontamentoId);
  const payloads: TablesInsert<"apontamento_pecas">[] = items.map((item) => ({
    ...item,
    apontamento_id: apontamentoId,
    user_id: userId,
  }));
  const records: ApontamentoPeca[] = items.map((item) => ({
    ...item,
    apontamento_id: apontamentoId,
    user_id: userId,
    created_at: now,
    updated_at: now,
  }));
  const nextCache = [...cached.filter((item) => item.apontamento_id !== apontamentoId), ...records];

  if (!isOffline() && !(await paiNaFila("apontamentos", apontamentoId, userId))) {
    try {
      if (payloads.length > 0) {
        const inserted = await supabase
          .from("apontamento_pecas")
          .upsert(payloads, { onConflict: "id" })
          .abortSignal(timeoutSignal());
        if (inserted.error) throw inserted.error;
      }
      const nextIds = new Set(items.map((item) => item.id));
      for (const oldItem of previous) {
        if (nextIds.has(oldItem.id)) continue;
        const removed = await supabase
          .from("apontamento_pecas")
          .delete()
          .eq("id", oldItem.id)
          .abortSignal(timeoutSignal());
        if (removed.error) throw removed.error;
      }
      await writeCached(CACHE_APONTAMENTO_PECAS, nextCache);
      return { records, queued: false };
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }

  const nextIds = new Set(items.map((item) => item.id));
  const operacoes = [
    ...previous.filter((item) => !nextIds.has(item.id)).map((item) => ({ entity: "apontamento_pecas" as const, action: "delete" as const, recordId: item.id, payload: { apontamento_id: apontamentoId }, userId })),
    ...payloads.map((item) => ({ entity: "apontamento_pecas" as const, action: "upsert" as const, recordId: item.id ?? crypto.randomUUID(), payload: item, userId })),
  ];
  if (operacoes.length > 0) await enqueue(operacoes);
  await writeCached(CACHE_APONTAMENTO_PECAS, nextCache);
  return { records, queued: true };
}

type ValorWrite = Omit<ValorVigencia, "created_at" | "updated_at" | "user_id"> &
  Partial<Pick<ValorVigencia, "created_at" | "updated_at" | "user_id">>;

async function saveValorDireto(payload: ValorWrite) {
  const userId = await requireUserId();
  payload = { ...payload, user_id: userId };
  const now = new Date().toISOString();
  const record: ValorVigencia = { created_at: now, updated_at: now, ...payload, user_id: userId };
  const cached = (await readCached<ValorVigencia[]>(CACHE_VALORES)) ?? [];
  const nextCache = [record, ...cached.filter((item) => item.id !== record.id)].sort((a, b) =>
    `${b.vigencia}${b.created_at}`.localeCompare(`${a.vigencia}${a.created_at}`),
  );
  const dbPayload: TablesInsert<"valores_vigencia"> = { ...payload };

  const envio = await gravarAgora({ entity: "valores_vigencia", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? cached.find((item) => item.id === record.id)?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    await writeCached(CACHE_VALORES, nextCache);
    return { record, queued: false };
  }

  await enqueue({
    entity: "valores_vigencia",
    action: "upsert",
    recordId: record.id,
    payload: dbPayload,
    userId,
    ...envio.fila,
  });
  await writeCached(CACHE_VALORES, nextCache);
  return { record, queued: true };
}

type AgendamentoWrite = Omit<
  AgendamentoComCliente,
  "clientes" | "created_at" | "updated_at" | "user_id"
> &
  Partial<Pick<AgendamentoComCliente, "created_at" | "updated_at" | "user_id">>;

async function saveAgendamentoDireto(payload: AgendamentoWrite) {
  const userId = await requireUserId();
  const dbPayload: TablesInsert<"agendamentos"> = { ...payload, user_id: userId };
  const now = new Date().toISOString();
  const clientes = (await readCached<Cliente[]>(CACHE_CLIENTES)) ?? [];
  const record: AgendamentoComCliente = {
    created_at: now,
    updated_at: now,
    ...payload,
    user_id: userId,
    clientes: clientes.find((cliente) => cliente.id === payload.cliente_id) ?? null,
  };
  const cached = (await readCached<AgendamentoComCliente[]>(CACHE_AGENDAMENTOS)) ?? [];
  const nextCache = [record, ...cached.filter((item) => item.id !== record.id)].sort((a, b) =>
    `${a.data}${a.horario ?? "99:99"}`.localeCompare(`${b.data}${b.horario ?? "99:99"}`),
  );

  const envio = await gravarAgora({ entity: "agendamentos", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? cached.find((item) => item.id === record.id)?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    await writeCached(CACHE_AGENDAMENTOS, nextCache);
    return { record, queued: false };
  }

  await enqueue({
    entity: "agendamentos",
    action: "upsert",
    recordId: record.id,
    payload: dbPayload,
    userId,
    ...envio.fila,
  });
  await writeCached(CACHE_AGENDAMENTOS, nextCache);
  return { record, queued: true };
}

async function deleteAgendamentoDireto(id: string) {
  const userId = await requireUserId();
  const cached = (await readCached<AgendamentoComCliente[]>(CACHE_AGENDAMENTOS)) ?? [];
  if (!isOffline()) {
    try {
      const { error } = await supabase
        .from("agendamentos")
        .delete()
        .eq("id", id)
        .abortSignal(timeoutSignal());
      if (error) {
        if (!esperarNaFila(error)) throw error;
      } else {
        await writeCached(
          CACHE_AGENDAMENTOS,
          cached.filter((item) => item.id !== id),
        );
        return { queued: false };
      }
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }

  await enqueue({ entity: "agendamentos", action: "delete", recordId: id, userId, ...(await baseDaFila("agendamentos", id, userId, cached.find((item) => item.id === id)?.updated_at)) });
  await writeCached(
    CACHE_AGENDAMENTOS,
    cached.filter((item) => item.id !== id),
  );
  return { queued: true };
}

type PecaWrite = Omit<Peca, "created_at" | "updated_at" | "user_id"> &
  Partial<Pick<Peca, "created_at" | "updated_at" | "user_id">>;

async function savePecaDireto(payload: PecaWrite) {
  const userId = await requireUserId();
  const dbPayload: TablesInsert<"pecas"> = { ...payload, user_id: userId };
  const now = new Date().toISOString();
  const record: Peca = { created_at: now, updated_at: now, ...payload, user_id: userId };
  const cached = (await readCached<Peca[]>(CACHE_PECAS)) ?? [];
  const nextCache = [record, ...cached.filter((item) => item.id !== record.id)].sort((a, b) =>
    a.descricao.localeCompare(b.descricao, "pt-BR"),
  );

  const envio = await gravarAgora({ entity: "pecas", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? cached.find((item) => item.id === record.id)?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    await writeCached(CACHE_PECAS, nextCache);
    return { record, queued: false };
  }

  await enqueue({
    entity: "pecas",
    action: "upsert",
    recordId: record.id,
    payload: dbPayload,
    userId,
    ...envio.fila,
  });
  await writeCached(CACHE_PECAS, nextCache);
  return { record, queued: true };
}

async function deletePecaDireto(id: string) {
  const userId = await requireUserId();
  const cached = (await readCached<Peca[]>(CACHE_PECAS)) ?? [];
  if (!isOffline()) {
    try {
      const { error } = await supabase
        .from("pecas")
        .delete()
        .eq("id", id)
        .abortSignal(timeoutSignal());
      if (error) {
        if (!esperarNaFila(error)) throw error;
      } else {
        await writeCached(
          CACHE_PECAS,
          cached.filter((item) => item.id !== id),
        );
        return { queued: false };
      }
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }
  await enqueue({ entity: "pecas", action: "delete", recordId: id, userId, ...(await baseDaFila("pecas", id, userId, cached.find((item) => item.id === id)?.updated_at)) });
  await writeCached(
    CACHE_PECAS,
    cached.filter((item) => item.id !== id),
  );
  return { queued: true };
}

type EmpresaWrite = Omit<DadosEmpresa, "created_at" | "updated_at" | "user_id"> &
  Partial<Pick<DadosEmpresa, "created_at" | "updated_at" | "user_id">>;

async function saveEmpresaDireto(payload: EmpresaWrite) {
  const userId = await requireUserId();
  const dbPayload: TablesInsert<"dados_empresa"> = { ...payload, user_id: userId };
  const now = new Date().toISOString();
  const record: DadosEmpresa = {
    created_at: payload.created_at ?? now,
    updated_at: now,
    ...payload,
    user_id: userId,
  };
  const envio = await gravarAgora({ entity: "dados_empresa", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? (await readCached<DadosEmpresa>(CACHE_EMPRESA))?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    await writeCached(CACHE_EMPRESA, record);
    return { record, queued: false };
  }
  await enqueue({
    entity: "dados_empresa",
    action: "upsert",
    recordId: record.id,
    payload: dbPayload,
    userId,
    ...envio.fila,
  });
  await writeCached(CACHE_EMPRESA, record);
  return { record, queued: true };
}

type OrcamentoWrite = Omit<Orcamento, "created_at" | "updated_at" | "user_id" | "itens"> &
  Partial<Pick<Orcamento, "created_at" | "updated_at" | "user_id">> & {
    itens: Array<Omit<OrcamentoItem, "created_at" | "updated_at" | "user_id">>;
  };

function orcamentoPayload(payload: OrcamentoWrite, userId: string): TablesInsert<"orcamentos"> {
  return {
    id: payload.id,
    user_id: userId,
    numero: payload.numero,
    cliente_id: payload.cliente_id,
    cliente_snapshot: payload.cliente_snapshot as unknown as NonNullable<Json>,
    data: payload.data,
    validade_dias: payload.validade_dias,
    desconto_tipo: payload.desconto_tipo,
    desconto_valor: payload.desconto_valor,
    formas_pagamento: payload.formas_pagamento as unknown as NonNullable<Json>,
    condicoes_pagamento: payload.condicoes_pagamento,
    observacoes: payload.observacoes,
    status: payload.status,
    total_produtos: payload.total_produtos,
    total_servicos: payload.total_servicos,
    subtotal: payload.subtotal,
    total: payload.total,
  };
}

async function saveOrcamentoDireto(payload: OrcamentoWrite) {
  const userId = await requireUserId();
  const now = new Date().toISOString();
  const dbPayload = orcamentoPayload(payload, userId);
  const itemPayloads: TablesInsert<"orcamento_itens">[] = payload.itens.map((item, index) => ({
    ...item,
    user_id: userId,
    orcamento_id: payload.id,
    ordem: index,
  }));
  const record: Orcamento = {
    ...payload,
    user_id: userId,
    created_at: payload.created_at ?? now,
    updated_at: now,
    itens: payload.itens.map((item, index) => ({
      ...item,
      user_id: userId,
      ordem: index,
      created_at: now,
      updated_at: now,
    })),
  };
  const cached = (await readCached<Orcamento[]>(CACHE_ORCAMENTOS)) ?? [];
  const nextCache = [record, ...cached.filter((item) => item.id !== record.id)].sort((a, b) =>
    `${b.data}${b.created_at}`.localeCompare(`${a.data}${a.created_at}`),
  );
  const previous = cached.find((item) => item.id === record.id);
  const envio = await gravarAgora({ entity: "orcamentos", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? previous?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    try {
      if (itemPayloads.length > 0) {
        const inserted = await supabase
          .from("orcamento_itens")
          .upsert(itemPayloads, { onConflict: "id" })
          .abortSignal(timeoutSignal());
        if (inserted.error) throw inserted.error;
      }
      // Removed only after the new items are safe, so a failure never leaves the quote without items.
      let sobras = supabase.from("orcamento_itens").delete().eq("orcamento_id", payload.id);
      if (itemPayloads.length > 0) sobras = sobras.not("id", "in", `(${itemPayloads.map((item) => item.id).join(",")})`);
      const removed = await sobras.abortSignal(timeoutSignal());
      if (removed.error) throw removed.error;
      await writeCached(CACHE_ORCAMENTOS, nextCache);
      return { record, queued: false };
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }
  const nextItemIds = new Set(itemPayloads.map((item) => item.id));
  await enqueue([
    ...(previous?.itens ?? []).filter((item) => !nextItemIds.has(item.id)).map((item) => ({ entity: "orcamento_itens" as const, action: "delete" as const, recordId: item.id, payload: { orcamento_id: record.id }, userId })),
    { entity: "orcamentos", action: "upsert", recordId: record.id, payload: dbPayload, userId, ...(envio.gravado ? (envio.em ? { base: envio.em } : {}) : envio.fila) },
    ...itemPayloads.map((item) => ({ entity: "orcamento_itens" as const, action: "upsert" as const, recordId: item.id ?? crypto.randomUUID(), payload: item, userId })),
  ]);
  await writeCached(CACHE_ORCAMENTOS, nextCache);
  return { record, queued: true };
}

async function deleteOrcamentoDireto(id: string) {
  const userId = await requireUserId();
  const cached = (await readCached<Orcamento[]>(CACHE_ORCAMENTOS)) ?? [];
  if (!isOffline()) {
    try {
      const { error } = await supabase
        .from("orcamentos")
        .delete()
        .eq("id", id)
        .abortSignal(timeoutSignal());
      if (error) {
        if (!esperarNaFila(error)) throw error;
      } else {
        await writeCached(
          CACHE_ORCAMENTOS,
          cached.filter((item) => item.id !== id),
        );
        return { queued: false };
      }
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }
  await enqueue({ entity: "orcamentos", action: "delete", recordId: id, userId, ...(await baseDaFila("orcamentos", id, userId, cached.find((item) => item.id === id)?.updated_at)) });
  await writeCached(
    CACHE_ORCAMENTOS,
    cached.filter((item) => item.id !== id),
  );
  return { queued: true };
}

type RelatorioWrite = Omit<
  RelatorioSalvo,
  | "created_at"
  | "updated_at"
  | "user_id"
  | "status_relatorio"
  | "pagamento_status"
  | "valor_recebido"
  | "data_recebimento"
  | "forma_pagamento"
  | "observacao_relatorio"
  | "despesas_snapshot"
  | "total_despesas"
  | "desconto"
  | "source_orcamento_id"
  | "parcelas"
  | "data_pagamento_prevista"
> &
  Partial<
    Pick<
      RelatorioSalvo,
      | "created_at"
      | "updated_at"
      | "user_id"
      | "status_relatorio"
      | "pagamento_status"
      | "valor_recebido"
      | "data_recebimento"
      | "forma_pagamento"
      | "observacao_relatorio"
      | "despesas_snapshot"
      | "total_despesas"
      | "desconto"
      | "source_orcamento_id"
      | "parcelas"
      | "data_pagamento_prevista"
    >
  >;

function relatorioPayload(
  payload: RelatorioWrite,
  userId: string,
): TablesInsert<"relatorios_salvos"> {
  return {
    id: payload.id,
    numero_relatorio: payload.numero_relatorio,
    alertas_confirmados: payload.alertas_confirmados ?? [],
    user_id: userId,
    cliente_id: payload.cliente_id,
    cliente_nome: payload.cliente_nome,
    inicio: payload.inicio,
    fim: payload.fim,
    total_servicos: payload.total_servicos,
    total_pecas: payload.total_pecas,
    total_geral: payload.total_geral,
    cliente_snapshot: payload.cliente_snapshot as unknown as NonNullable<Json>,
    apontamentos_snapshot: payload.apontamentos_snapshot as unknown as NonNullable<Json>,
    valores_snapshot: payload.valores_snapshot as unknown as NonNullable<Json>,
    pecas_snapshot: payload.pecas_snapshot as unknown as NonNullable<Json>,
    financeiro_snapshot: payload.financeiro_snapshot as unknown as NonNullable<Json>,
    cotacao_usd: payload.cotacao_usd ?? null,
    cotacao_data: payload.cotacao_data ?? null,
    observacao_relatorio: payload.observacao_relatorio ?? "",
    despesas_snapshot: (payload.despesas_snapshot ?? []) as unknown as NonNullable<Json>,
    total_despesas: payload.total_despesas ?? 0,
    desconto: payload.desconto ?? 0,
    status_relatorio: payload.status_relatorio ?? "pendente",
    pagamento_status: payload.pagamento_status ?? "pendente",
    valor_recebido: payload.valor_recebido ?? 0,
    data_recebimento: payload.data_recebimento ?? null,
    forma_pagamento: payload.forma_pagamento ?? null,
    source_orcamento_id: payload.source_orcamento_id ?? null,
    parcelas: (payload.parcelas ?? []) as unknown as NonNullable<Json>,
    data_pagamento_prevista: payload.data_pagamento_prevista ?? null,
  };
}

async function saveRelatorioDireto(payload: RelatorioWrite) {
  const userId = await requireUserId();
  const dbPayload = relatorioPayload(payload, userId);
  const now = new Date().toISOString();
  const record: RelatorioSalvo = {
    ...payload,
    alertas_confirmados: payload.alertas_confirmados ?? [],
    status_relatorio: payload.status_relatorio ?? "pendente",
    pagamento_status: payload.pagamento_status ?? "pendente",
    valor_recebido: payload.valor_recebido ?? 0,
    data_recebimento: payload.data_recebimento ?? null,
    forma_pagamento: payload.forma_pagamento ?? null,
    source_orcamento_id: payload.source_orcamento_id ?? null,
    parcelas: payload.parcelas ?? [],
    data_pagamento_prevista: payload.data_pagamento_prevista ?? null,
    observacao_relatorio: payload.observacao_relatorio ?? "",
    despesas_snapshot: payload.despesas_snapshot ?? [],
    total_despesas: payload.total_despesas ?? 0,
    desconto: payload.desconto ?? 0,
    cotacao_usd: payload.cotacao_usd ?? null,
    cotacao_data: payload.cotacao_data ?? null,
    created_at: payload.created_at ?? now,
    updated_at: now,
    user_id: userId,
  };
  const cached = (await readCached<RelatorioSalvo[]>(CACHE_RELATORIOS)) ?? [];
  const nextCache = [record, ...cached.filter((item) => item.id !== record.id)].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );

  const envio = await gravarAgora({ entity: "relatorios_salvos", recordId: record.id, payload: dbPayload, userId, revisao: payload.updated_at ?? cached.find((item) => item.id === record.id)?.updated_at });
  if (envio.gravado) {
    if (envio.em) record.updated_at = envio.em;
    await writeCached(CACHE_RELATORIOS, nextCache);
    return { record, queued: false };
  }
  await enqueue({
    entity: "relatorios_salvos",
    action: "upsert",
    recordId: record.id,
    payload: dbPayload,
    userId,
    ...envio.fila,
  });
  await writeCached(CACHE_RELATORIOS, nextCache);
  return { record, queued: true };
}

async function deleteRelatorioDireto(id: string) {
  const userId = await requireUserId();
  const cached = (await readCached<RelatorioSalvo[]>(CACHE_RELATORIOS)) ?? [];
  if (!isOffline()) {
    try {
      const { error } = await supabase
        .from("relatorios_salvos")
        .delete()
        .eq("id", id)
        .abortSignal(timeoutSignal());
      if (error) {
        if (!esperarNaFila(error)) throw error;
      } else {
        await writeCached(
          CACHE_RELATORIOS,
          cached.filter((item) => item.id !== id),
        );
        return { queued: false };
      }
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }
  await enqueue({ entity: "relatorios_salvos", action: "delete", recordId: id, userId, ...(await baseDaFila("relatorios_salvos", id, userId, cached.find((item) => item.id === id)?.updated_at)) });
  await writeCached(
    CACHE_RELATORIOS,
    cached.filter((item) => item.id !== id),
  );
  return { queued: true };
}

async function deleteApontamentoDireto(id: string) {
  const userId = await requireUserId();
  const cached = (await readCached<ApontamentoComCliente[]>(CACHE_APONTAMENTOS)) ?? [];
  const cachedParts = (await readCached<ApontamentoPeca[]>(CACHE_APONTAMENTO_PECAS)) ?? [];
  if (!isOffline()) {
    try {
      const { error } = await supabase
        .from("apontamentos")
        .delete()
        .eq("id", id)
        .abortSignal(timeoutSignal());
      if (error) {
        if (!esperarNaFila(error)) throw error;
      } else {
        await writeCached(
          CACHE_APONTAMENTOS,
          cached.filter((item) => item.id !== id),
        );
        await writeCached(
          CACHE_APONTAMENTO_PECAS,
          cachedParts.filter((item) => item.apontamento_id !== id),
        );
        return { queued: false };
      }
    } catch (error) {
      if (!esperarNaFila(error)) throw error;
    }
  }
  await enqueue({ entity: "apontamentos", action: "delete", recordId: id, userId, ...(await baseDaFila("apontamentos", id, userId, cached.find((item) => item.id === id)?.updated_at)) },
    (item) => item.userId === userId && item.entity === "apontamento_pecas" && item.payload?.["apontamento_id"] === id);
  await writeCached(
    CACHE_APONTAMENTOS,
    cached.filter((item) => item.id !== id),
  );
  await writeCached(
    CACHE_APONTAMENTO_PECAS,
    cachedParts.filter((item) => item.apontamento_id !== id),
  );
  return { queued: true };
}

// Public operations: serialized with the sync and clearing any older queued change of the same record.
const porId = (payload: { id: string }) => payload.id;
const soId = (id: string) => id;
export const saveClienteOffline = comFila("clientes", porId, saveClienteDireto);
export const saveApontamentoOffline = comFila("apontamentos", porId, saveApontamentoDireto);
export const saveApontamentoPecasOffline = comFila("apontamento_pecas", (apontamentoId: string, _pecas: ApontamentoPecaWrite[]) => apontamentoId, saveApontamentoPecasDireto,
  (item, apontamentoId, pecas) => item.entity === "apontamento_pecas" && (item.payload?.["apontamento_id"] === apontamentoId || pecas.some((peca) => peca.id === item.recordId)));
export const saveValorOffline = comFila("valores_vigencia", porId, saveValorDireto);
export const saveAgendamentoOffline = comFila("agendamentos", porId, saveAgendamentoDireto);
export const deleteAgendamentoOffline = comFila("agendamentos", soId, deleteAgendamentoDireto);
export const savePecaOffline = comFila("pecas", porId, savePecaDireto);
export const deletePecaOffline = comFila("pecas", soId, deletePecaDireto);
export const saveEmpresaOffline = comFila("dados_empresa", porId, saveEmpresaDireto);
export const saveOrcamentoOffline = comFila("orcamentos", porId, saveOrcamentoDireto, (item, payload) => item.entity === "orcamento_itens" && (item.payload?.["orcamento_id"] === payload.id || payload.itens.some((linha) => linha.id === item.recordId)));
export const deleteOrcamentoOffline = comFila("orcamentos", soId, deleteOrcamentoDireto, (item, id) => item.entity === "orcamento_itens" && item.payload?.["orcamento_id"] === id);
export const saveRelatorioOffline = comFila("relatorios_salvos", porId, saveRelatorioDireto);
export const deleteRelatorioOffline = comFila("relatorios_salvos", soId, deleteRelatorioDireto);
export const deleteApontamentoOffline = comFila("apontamentos", soId, deleteApontamentoDireto, (item, id) => item.entity === "apontamento_pecas" && item.payload?.["apontamento_id"] === id);
