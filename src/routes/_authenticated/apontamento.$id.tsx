import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { ApontamentoForm } from "@/components/ApontamentoForm";
import { PageShell } from "@/components/PageShell";
import { fetchApontamento } from "@/lib/apontamentos";

export const Route = createFileRoute("/_authenticated/apontamento/$id")({
  validateSearch: (search: Record<string, unknown>): { retorno?: string } => ({
    ...(typeof search["retorno"] === "string" && search["retorno"] ? { retorno: search["retorno"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Editar apontamento — CP TECHNIC Horas" },
      {
        name: "description",
        content: "Abra e ajuste um apontamento já registrado: horários, quilometragem e observações.",
      },
      { property: "og:title", content: "Editar apontamento — CP TECHNIC Horas" },
      {
        property: "og:description",
        content: "Ajuste horários, km e observações de um apontamento existente.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EditarApontamento,
});

function EditarApontamento() {
  const { id } = Route.useParams();
  const { retorno } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["apontamento", id],
    queryFn: () => fetchApontamento(id),
  });

  return (
    <PageShell
      title="Editar apontamento"
      centered
      subtitle={step === 1 ? "1 de 2 • Atendimento" : "2 de 2 • Complementos"}
      backTo="/historico"
      onBack={retorno ? () => { void navigate({ to: "/relatorio", search: { relatorio: retorno } }); } : step === 2 ? () => setStep(1) : undefined}
    >
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando...</p>
      ) : isError || !data ? (
        <p className="text-sm text-muted-foreground">Apontamento não encontrado.</p>
      ) : (
        <ApontamentoForm key={data.id} apontamento={data} retorno={retorno} step={step} onStepChange={setStep} />
      )}
    </PageShell>
  );
}
