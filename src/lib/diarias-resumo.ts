import { centavos } from "./financeiro";
import type { DespesaUsdDetalhe, DiariaUsdDetalhe } from "./financeiro";

function datasValidas(datas: string[]): string[] {
  return [...new Set(datas.filter((data) => /^\d{4}-\d{2}-\d{2}$/.test(data)
    && Number.isFinite(Date.parse(`${data}T00:00:00Z`))
    && new Date(`${data}T00:00:00Z`).toISOString().slice(0, 10) === data))].sort();
}

export function formatarIntervalosDatas(datas: string[]): string {
  const ordenadas = datasValidas(datas);
  const intervalos: Array<{ inicio: string; fim: string }> = [];
  for (const data of ordenadas) {
    const ultimo = intervalos.at(-1);
    if (ultimo && Date.parse(`${data}T00:00:00Z`) - Date.parse(`${ultimo.fim}T00:00:00Z`) === 86_400_000) ultimo.fim = data;
    else intervalos.push({ inicio: data, fim: data });
  }
  const mostrarAno = new Set(ordenadas.map((data) => data.slice(0, 4))).size > 1;
  const curta = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}${mostrarAno ? `/${data.slice(0, 4)}` : ""}`;
  const textos = intervalos.map(({ inicio, fim }) => inicio === fim ? curta(inicio)
    : `${inicio.slice(0, 7) === fim.slice(0, 7) ? inicio.slice(8, 10) : curta(inicio)} a ${curta(fim)}`);
  return textos.length < 2 ? textos[0] ?? "" : `${textos.slice(0, -1).join(", ")} e ${textos.at(-1)}`;
}

export function resumirDiariasUsd(linhas: DiariaUsdDetalhe[], despesas: DespesaUsdDetalhe[] = []) {
  const grupos = new Map<number, { valorUsd: number; quantidade: number; subtotalUsd: number }>();
  for (const linha of linhas) {
    const grupo = grupos.get(linha.valor_usd) ?? { valorUsd: linha.valor_usd, quantidade: 0, subtotalUsd: 0 };
    grupo.quantidade += 1;
    grupo.subtotalUsd += linha.valor_usd;
    grupos.set(linha.valor_usd, grupo);
  }
  const datas = datasValidas(linhas.map((linha) => linha.data));
  const totalUsd = linhas.reduce((total, linha) => total + linha.valor_usd, 0);
  const despesasUsd = despesas.reduce((total, linha) => total + linha.valor_usd, 0);
  const brl = [...linhas, ...despesas].map(l => l.valor_brl);
  const totalBrl = brl.every(v => Math.abs(v * 100 - Math.round(v * 100)) < 1e-7)
    ? brl.reduce((v, l) => v + centavos(l), 0) / 100 : brl.reduce((v, l) => v + l, 0);
  return {
    dias: formatarIntervalosDatas(datas),
    quantidadeDias: datas.length,
    grupos: [...grupos.values()].sort((a, b) => a.valorUsd - b.valorUsd),
    // Somar as linhas originais preserva os valores congelados e o arredondamento existente.
    totalUsd,
    despesasUsd,
    descricaoDespesas: [...new Set(despesas.map((linha) => linha.descricao.trim()).filter(Boolean))].join(", "),
    subtotalUsd: totalUsd + despesasUsd,
    totalBrl,
  };
}