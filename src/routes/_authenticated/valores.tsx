import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { PageShell, Section } from "@/components/PageShell";
import { FloatingInput } from "@/components/FloatingField";
import { FloatingSelect } from "@/components/FloatingField";
import { ClienteSelect } from "@/components/ClienteSelect";
import { Button } from "@/components/ui/button";
import { fetchClientes, fetchValores, formatDateBR, todayISO } from "@/lib/apontamentos";
import { formatCurrency, valorVigente, type ValorVigencia } from "@/lib/financeiro";
import { saveValorOffline } from "@/lib/offline";

export const Route = createFileRoute("/_authenticated/valores")({
  head: () => ({ meta: [
    { title: "Valores — CP TECHNIC Horas" },
    { name: "description", content: "Cadastre os valores de horas, viagens, quilometragem e diárias por data de vigência." },
    { property: "og:title", content: "Valores — CP TECHNIC Horas" },
    { property: "og:description", content: "Histórico de valores usados nos apontamentos da CP TECHNIC." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Valores,
});

type Draft = Pick<ValorVigencia, "vigencia"> & Record<
  "valor_hora_trabalhada" | "valor_hora_viagem" | "valor_km" | "almoco" | "janta" | "valor_diaria_usd",
  string
>;

const blank = (): Draft => ({
  vigencia: todayISO(),
  valor_hora_trabalhada: "",
  valor_hora_viagem: "",
  valor_km: "",
  almoco: "",
  janta: "",
  valor_diaria_usd: "",
});

const numberValue = (value: string) => Number(value.replace(",", ".")) || 0;

function Valores() {
  const [draft, setDraft] = useState<Draft>(blank);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [revisao, setRevisao] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [tabela, setTabela] = useState<"padrao" | "cliente">("padrao");
  const [clienteId, setClienteId] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const { data: valores = [] } = useQuery({ queryKey: ["valores"], queryFn: fetchValores });
  const { data: clientes = [] } = useQuery({ queryKey: ["clientes"], queryFn: fetchClientes });
  const selecionados = useMemo(() => valores.filter((valor) => tabela === "padrao" ? valor.cliente_id == null : Boolean(clienteId) && valor.cliente_id === clienteId), [valores, tabela, clienteId]);
  const maisRecente = selecionados[0];
  const temValorVigente = selecionados.some((valor) => valor.vigencia <= todayISO());
  const clientesEspeciais = clientes.filter((cliente) => valores.some((valor) => valor.cliente_id === cliente.id));
  const trocarTabela = (tipo: "padrao" | "cliente", id: string | null) => {
    setTabela(tipo); setClienteId(id); setShowForm(false); setEditingId(null); setDraft(blank());
  };
  const novo = () => {
    if (tabela === "cliente" && !clienteId) return;
    const padrao = tabela === "cliente" && selecionados.length === 0 ? valorVigente(todayISO(), valores) : null;
    setDraft(padrao ? {
      vigencia: todayISO(), valor_hora_trabalhada: String(padrao.valor_hora_trabalhada),
      valor_hora_viagem: String(padrao.valor_hora_viagem), valor_km: String(padrao.valor_km),
      almoco: String(padrao.valor_meia_diaria), janta: String(padrao.valor_diaria_inteira - padrao.valor_meia_diaria),
      valor_diaria_usd: padrao.valor_diaria_usd != null ? String(padrao.valor_diaria_usd) : "",
    } : blank());
    setEditingId(null); setShowForm(true);
  };

  const salvar = useMutation({
    mutationFn: () => saveValorOffline({
      id: editingId ?? crypto.randomUUID(),
      ...(editingId ? { updated_at: revisao } : {}),
      cliente_id: tabela === "cliente" ? clienteId : null,
      vigencia: draft.vigencia,
      valor_hora_trabalhada: numberValue(draft.valor_hora_trabalhada),
      valor_hora_viagem: numberValue(draft.valor_hora_viagem),
      valor_km: numberValue(draft.valor_km),
      // A diária inteira cobre almoço + janta; a meia diária cobre só o almoço.
      valor_meia_diaria: numberValue(draft.almoco),
      valor_diaria_inteira: numberValue(draft.almoco) + numberValue(draft.janta),
      valor_diaria_usd: draft.valor_diaria_usd.trim() ? numberValue(draft.valor_diaria_usd) : null,
    }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["valores"] });
      queryClient.invalidateQueries({ queryKey: ["apontamentos"] });
      toast.success(result.queued ? "Salvo no aparelho — será enviado quando houver conexão" : "Novos valores salvos");
      setDraft(blank());
      setEditingId(null);
      setShowForm(false);
    },
    onError: (error) => toast.error(error instanceof Error ? `Não foi possível salvar: ${error.message}` : "Não foi possível salvar"),
  });

  const edit = (valor: ValorVigencia) => {
    setEditingId(valor.id);
    setRevisao(valor.updated_at);
    setShowForm(true);
    setDraft({
      vigencia: valor.vigencia,
      valor_hora_trabalhada: String(valor.valor_hora_trabalhada),
      valor_hora_viagem: String(valor.valor_hora_viagem),
      valor_km: String(valor.valor_km),
      almoco: String(valor.valor_meia_diaria),
      janta: String(valor.valor_diaria_inteira - valor.valor_meia_diaria),
      valor_diaria_usd: valor.valor_diaria_usd != null ? String(valor.valor_diaria_usd) : "",
    });
  };

  const fields = [
    ["valor_hora_trabalhada", "Hora trabalhada", "R$/h"],
    ["valor_hora_viagem", "Hora de viagem", "R$/h"],
    ["valor_km", "Quilômetro", "R$/km"],
    ["almoco", "Almoço (alimentação)", "R$"],
    ["janta", "Janta (alimentação)", "R$"],
    ["valor_diaria_usd", "Diária em dólar padrão", "US$"],
  ] as const;

  return (
    <PageShell title="Valores" subtitle={maisRecente ? `Última vigência: ${formatDateBR(maisRecente.vigencia)}` : "Defina os valores cobrados"} backTo="/mais" action={<Button size="icon" className="rounded-xl bg-brand-header text-brand-header-foreground" aria-label="Cadastrar novos valores" disabled={tabela === "cliente" && !clienteId} onClick={novo}><Plus className="h-5 w-5" /></Button>}>
      <div className="space-y-3">
        <FloatingSelect id="tabela-valores" label="Tabela" value={tabela} onChange={(event) => trocarTabela(event.target.value === "cliente" ? "cliente" : "padrao", clienteId)}>
          <option value="padrao">Padrão</option><option value="cliente">Cliente específico</option>
        </FloatingSelect>
        {tabela === "cliente" ? <ClienteSelect clientes={clientes} value={clienteId} onChange={(id) => trocarTabela("cliente", id)} /> : null}
        {clientesEspeciais.length > 0 ? <div className="flex flex-wrap gap-2">{clientesEspeciais.map((cliente) => <Button key={cliente.id} variant="secondary" size="sm" className="h-auto whitespace-normal rounded-full text-xs" onClick={() => trocarTabela("cliente", cliente.id)}>{cliente.nome}</Button>)}</div> : null}
      </div>
      {!temValorVigente && (
        <div className="mx-4 mb-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning-foreground">
          <p className="font-semibold">Nenhum valor vigente para hoje</p>
          <p>Os cálculos financeiros nos apontamentos dependem dos valores definidos aqui. Cadastre a vigência atual abaixo.</p>
        </div>
      )}
      {maisRecente ? <section className="rounded-2xl bg-brand-header p-5 text-brand-header-foreground shadow-nav"><p className="text-xs text-brand-header-foreground/65">Vigente desde {formatDateBR(maisRecente.vigencia)}</p><div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4">{[["Hora trabalho", `${formatCurrency(maisRecente.valor_hora_trabalhada)}/h`], ["Hora viagem", `${formatCurrency(maisRecente.valor_hora_viagem)}/h`], ["Por KM", formatCurrency(maisRecente.valor_km)], ["Almoço", formatCurrency(maisRecente.valor_meia_diaria)], ["Janta", formatCurrency(maisRecente.valor_diaria_inteira - maisRecente.valor_meia_diaria)], ["Diária (almoço + janta)", formatCurrency(maisRecente.valor_diaria_inteira)]].map(([label, value]) => <div key={label}><p className="text-xs text-brand-header-foreground/55">{label}</p><p className="mt-1 font-semibold tabular-nums">{value}</p></div>)}</div></section> : null}
      {showForm ? <Section title={editingId ? "Editar valores" : "Novos valores"}>
        <FloatingInput id="vigencia" label="Vigente desde" type="date" value={draft.vigencia} onChange={(event) => setDraft({ ...draft, vigencia: event.target.value })} />
        {fields.map(([key, label, suffix]) => (
          <FloatingInput
            key={key}
            id={key}
            label={`${label} (${suffix})`}
            inputMode="decimal"
            value={draft[key]}
            onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
          />
        ))}
        <Button className="h-14 w-full rounded-2xl text-base font-semibold" disabled={!draft.vigencia || salvar.isPending} onClick={() => salvar.mutate()}>
          {editingId ? "Salvar alterações" : "Salvar novos valores"}
        </Button>
      </Section> : null}

      <Section title="Histórico" hint={`${selecionados.length} alteração(ões)`}>
        {selecionados.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum valor cadastrado.</p> : (
          <ul className="space-y-3">
            {selecionados.map((valor) => (
              <li key={valor.id} className="rounded-xl bg-secondary/60 px-3">
                <Button type="button" variant="ghost" className="h-auto w-full justify-start rounded-xl px-0 py-3 text-left font-normal" onClick={() => edit(valor)}>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">Vigência {formatDateBR(valor.vigencia)}</span>
                    <span className="mt-1 block whitespace-normal text-xs leading-5 text-muted-foreground">
                      Trabalho {formatCurrency(valor.valor_hora_trabalhada)}/h · Viagem {formatCurrency(valor.valor_hora_viagem)}/h · KM {formatCurrency(valor.valor_km)}<br />
                      Almoço {formatCurrency(valor.valor_meia_diaria)} · Janta {formatCurrency(valor.valor_diaria_inteira - valor.valor_meia_diaria)}
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </PageShell>
  );
}
