import { toMinutes, type Apontamento } from "@/lib/apontamentos";

export type SegmentoDia = { tipo: "viagem" | "trabalho"; de: number; ate: number };
type Horarios = Partial<Pick<Apontamento, "viagem_ida_saida" | "viagem_ida_chegada" | "trabalho_inicio" | "trabalho_fim" | "intervalo_inicio" | "intervalo_fim" | "viagem_volta_saida" | "viagem_volta_chegada">>;
const DIA = 1440;

function par(inicio?: string | null, fim?: string | null): [number, number] | null {
  const de = toMinutes(inicio);
  const ate = toMinutes(fim);
  if (de === null || ate === null || de === ate) return null;
  return [de, ate < de ? ate + DIA : ate];
}

/** Drawing only: hours and amounts still come from the shared calculation helpers. */
export function barraDoDia(a: Horarios): { inicio: number; fim: number; segmentos: SegmentoDia[]; marcas: string[] } | null {
  const ida = par(a.viagem_ida_saida, a.viagem_ida_chegada);
  let trabalho = par(a.trabalho_inicio, a.trabalho_fim);
  // After an overnight trip, the work happens on the next day.
  if (ida && trabalho && ida[1] > DIA && trabalho[0] < ida[0]) trabalho = [trabalho[0] + DIA, trabalho[1] + DIA];
  let volta = par(a.viagem_volta_saida, a.viagem_volta_chegada);
  // A return trip after midnight belongs to the end of the same working day.
  if (volta && (trabalho ? trabalho[1] > DIA && volta[0] < trabalho[0] : ida !== null && ida[1] > DIA && volta[0] < ida[0])) volta = [volta[0] + DIA, volta[1] + DIA];
  const segmentos: SegmentoDia[] = [];
  if (ida) segmentos.push({ tipo: "viagem", de: ida[0], ate: ida[1] });
  if (trabalho) {
    let pausa = par(a.intervalo_inicio, a.intervalo_fim);
    if (pausa && pausa[0] < trabalho[0]) pausa = [pausa[0] + DIA, pausa[1] + DIA];
    if (pausa && pausa[0] >= trabalho[0] && pausa[1] <= trabalho[1]) {
      segmentos.push({ tipo: "trabalho", de: trabalho[0], ate: pausa[0] }, { tipo: "trabalho", de: pausa[1], ate: trabalho[1] });
    } else segmentos.push({ tipo: "trabalho", de: trabalho[0], ate: trabalho[1] });
  }
  if (volta) segmentos.push({ tipo: "viagem", de: volta[0], ate: volta[1] });
  const visiveis = segmentos.filter((item) => item.ate > item.de);
  if (visiveis.length === 0) return null;
  const inicio = Math.floor(Math.min(...visiveis.map((item) => item.de)) / 60) * 60;
  const fim = Math.ceil(Math.max(...visiveis.map((item) => item.ate)) / 60) * 60;
  const horas = (fim - inicio) / 60;
  const passo = Math.max(1, Math.ceil(horas / 5));
  const marcas = Array.from({ length: Math.floor(horas / passo) + 1 }, (_, i) => `${(inicio / 60 + i * passo) % 24}h`);
  return { inicio, fim: inicio + Math.ceil(horas / passo) * passo * 60, segmentos: visiveis, marcas: horas % passo ? [...marcas, `${(inicio / 60 + marcas.length * passo) % 24}h`] : marcas };
}

/** Dollar part of the day, converted only in the report. */
export function usdDoApontamento(a: Partial<Pick<Apontamento, "diaria_tipo" | "diaria_moeda" | "diaria_valor_usd" | "despesas_moeda" | "pedagio" | "outras_despesas">>): number {
  const positivo = (valor?: number | null) => (typeof valor === "number" && Number.isFinite(valor) && valor > 0 ? valor : 0);
  const diaria = a.diaria_moeda === "USD" && a.diaria_tipo && a.diaria_tipo !== "nenhuma" ? positivo(a.diaria_valor_usd) : 0;
  const despesas = a.despesas_moeda === "USD" ? positivo(a.pedagio) + positivo(a.outras_despesas) : 0;
  return Math.round((diaria + despesas) * 100) / 100;
}

/** Monday to Sunday of the week that contains the date. */
export function semanaDe(iso: string): string[] {
  const base = new Date(`${iso}T12:00:00Z`);
  if (!Number.isFinite(base.getTime())) return [];
  base.setUTCDate(base.getUTCDate() - ((base.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => new Date(base.getTime() + i * 86_400_000).toISOString().slice(0, 10));
}

/** Entry to open when a day is tapped; tapping the same day again goes through its other entries. */
export function outroDoDia<T extends { id: string; data: string }>(lista: T[], dia: string, atualId: string): T | undefined {
  const doDia = lista.filter((item) => item.data === dia);
  const proximo = doDia[(doDia.findIndex((item) => item.id === atualId) + 1) % doDia.length];
  return proximo?.id === atualId ? undefined : proximo;
}
