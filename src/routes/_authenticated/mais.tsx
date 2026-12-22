import { createFileRoute } from "@tanstack/react-router";
import { MenuOpcoes } from "@/components/MenuOpcoes";
import { PageShell } from "@/components/PageShell";

export const Route = createFileRoute("/_authenticated/mais")({
  head: () => ({ meta: [
    { title: "Mais opções — CP TECHNIC Horas" },
    { name: "description", content: "Aparência, cadastros, financeiro e aplicativo." },
  ] }),
  component: () => <PageShell title="Mais" subtitle="CP TECHNIC Horas"><MenuOpcoes /></PageShell>,
});
