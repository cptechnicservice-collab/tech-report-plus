import type { RecebimentoAvulso } from "./recebimentos-avulsos";
import type { Cliente } from "./apontamentos";
import { localTodayISO, recebimentosDoRelatorio, type Parcela } from "@/lib/parcelas";
import { saldoRelatorio, type RelatorioResumo } from "@/lib/relatorios";

export type CaixaItem = {
  relatorio: RelatorioResumo | null;
  avulso?: RecebimentoAvulso;
  clienteNome?: string;
  parcela: Parcela | null;
  descricao: string;
  valor: number;
  data: string | null;
  status: "Recebido" | "Previsto" | "Atrasado" | "Sem data";
};

export type CaixaGrupo = {
  total: number;
  itens: CaixaItem[];
};

const somar = (itens: CaixaItem[]) => Math.round(itens.reduce((total, item) => total + item.valor, 0) * 100) / 100;

function ordenar(itens: CaixaItem[]) {
  return itens.sort((a, b) => (a.data ?? "9999-12-31").localeCompare(b.data ?? "9999-12-31") || (a.clienteNome ?? a.relatorio?.cliente_nome ?? "").localeCompare(b.clienteNome ?? b.relatorio?.cliente_nome ?? ""));
}

/** Totais do caixa por data real de pagamento, vencimento e saldo sem previsão. */
export function caixaDoMes(relatorios: RelatorioResumo[], mes: string, hoje = localTodayISO(), avulsos: RecebimentoAvulso[] = [], clientes: Pick<Cliente, "id" | "nome">[] = []): {
  recebido: CaixaGrupo;
  previsto: CaixaGrupo & { atrasados: number };
  semData: CaixaGrupo;
} {
  const recebido: CaixaItem[] = [];
  const previsto: CaixaItem[] = [];
  const semData: CaixaItem[] = [];

  for (const relatorio of relatorios) {
    if (relatorio.status_relatorio === "orcamento_nao_confirmado") continue;

    if (relatorio.parcelas.length > 0) {
      for (const parcela of relatorio.parcelas) {
        if (!parcela.pago_em?.startsWith(mes)) continue;
        recebido.push({
          relatorio,
          parcela,
          descricao: `Parcela ${parcela.numero}/${parcela.total}`,
          valor: parcela.valor,
          data: parcela.pago_em.slice(0, 10),
          status: "Recebido",
        });
      }
    } else if (relatorio.valor_recebido > 0 && relatorio.data_recebimento?.startsWith(mes)) {
      recebido.push({
        relatorio,
        parcela: null,
        descricao: "Pagamento recebido",
        valor: relatorio.valor_recebido,
        data: relatorio.data_recebimento.slice(0, 10),
        status: "Recebido",
      });
    }

    const abertos = recebimentosDoRelatorio(relatorio, hoje).filter((item) => item.info.tipo !== "pago");
    for (const item of abertos) {
      if (!item.vencimento.startsWith(mes) && !(item.info.tipo === "atrasado" && hoje.startsWith(mes))) continue;
      previsto.push({
        relatorio,
        parcela: item.parcela,
        descricao: item.label,
        valor: item.valor,
        data: item.vencimento,
        status: item.info.tipo === "atrasado" ? "Atrasado" : "Previsto",
      });
    }

    const saldo = saldoRelatorio(relatorio);
    const semPrevisao = relatorio.parcelas.length === 0 && !relatorio.data_pagamento_prevista;
    const acompanhaSaldo = relatorio.status_relatorio === "pendente" || relatorio.status_relatorio === "aguardando_pagamento";
    if (saldo > 0 && semPrevisao && acompanhaSaldo) {
      semData.push({ relatorio, parcela: null, descricao: "Saldo sem previsão", valor: saldo, data: null, status: "Sem data" });
    }
  }

  for (const avulso of avulsos) {
    if (!avulso.data_recebimento.startsWith(mes)) continue;
    recebido.push({ relatorio: null, avulso, clienteNome: clientes.find(c => c.id === avulso.cliente_id)?.nome ?? "Cliente",
      parcela: null, descricao: "Recebimento avulso", valor: avulso.valor, data: avulso.data_recebimento, status: "Recebido" });
  }
  ordenar(recebido);
  ordenar(previsto);
  ordenar(semData);
  return {
    recebido: { total: somar(recebido), itens: recebido },
    previsto: { total: somar(previsto), itens: previsto, atrasados: previsto.filter((item) => item.status === "Atrasado").length },
    semData: { total: somar(semData), itens: semData },
  };
}
