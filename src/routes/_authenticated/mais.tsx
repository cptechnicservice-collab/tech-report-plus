import { createFileRoute, Link } from "@tanstack/react-router";
import { Building2, CalendarDays, CalendarPlus, ChartPie, ChevronRight, CircleDollarSign, ClipboardList, FileArchive, Database, DatabaseBackup, LogOut, Package, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSignOut } from "@/hooks/use-sign-out";

import { PageShell, Section } from "@/components/PageShell";

export const Route = createFileRoute("/_authenticated/mais")({
  head: () => ({ meta: [
    { title: "Mais opções — CP TECHNIC Horas" },
    { name: "description", content: "Acesse dados da empresa, clientes, peças, valores, orçamentos e relatórios." },
    { property: "og:title", content: "Mais opções — CP TECHNIC Horas" },
    { property: "og:description", content: "Cadastros e relatórios do CP TECHNIC Horas." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Mais,
});

const options = [
  { to: "/lixeira", label: "Lixeira", detail: "Recuperar registros excluídos", icon: Trash2 },
  { to: "/backup", label: "Backup dos dados", detail: "Exportar tudo e restaurar ausentes", icon: DatabaseBackup },
  { to: "/otimizar-arquivos", label: "Otimizar fotos e comprovantes", detail: "Arquivos antigos com cópia de segurança", icon: Database },
  { to: "/agenda", label: "Agenda", detail: "Atendimentos marcados", icon: CalendarDays },
  { to: "/dados-empresa", label: "Dados da empresa", detail: "Identificação e logo dos documentos", icon: Building2 },
  { to: "/clientes", label: "Clientes", detail: "Cadastro e contatos", icon: Users },
  { to: "/pecas", label: "Peças", detail: "Catálogo e preços", icon: Package },
  { to: "/orcamentos-nao-confirmados", label: "Orçamentos não confirmados", detail: "Aguardando confirmação do cliente", icon: ClipboardList },
  { to: "/valores", label: "Valores", detail: "Horas, viagem, KM e diárias", icon: CircleDollarSign },
  { to: "/recebimentos-avulsos", label: "Recebimento avulso", detail: "Entradas por cliente", icon: CircleDollarSign },
  { to: "/orcamentos", label: "Orçamentos", detail: "Propostas, valores e aprovação", icon: ClipboardList },
] as const;

function Mais() {
  const { access } = Route.useRouteContext();
  const signOut = useSignOut();
  return (
    <PageShell title="Mais" subtitle="Cadastros e documentos">
      <Section title="Opções">
        <div className="-my-3 divide-y divide-border">
          <Link to="/novo" search={{ data: undefined, cliente: undefined, servico: undefined, agenda: undefined, orcamento: undefined }} className="flex min-h-16 items-center gap-3 py-3 press"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><CalendarPlus className="h-5 w-5" /></span><span className="flex-1 font-semibold">Novo apontamento</span><ChevronRight className="h-5 w-5 text-muted-foreground" /></Link>
          <Link to="/relatorios-salvos" className="flex min-h-16 items-center gap-3 py-3 press"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><FileArchive className="h-5 w-5" /></span><span className="flex-1 font-semibold">Relatórios salvos</span><ChevronRight className="h-5 w-5 text-muted-foreground" /></Link>
          <Link to="/resumos" className="flex min-h-16 items-center gap-3 py-3 press"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><ChartPie className="h-5 w-5" /></span><span className="flex-1 font-semibold">Resumos</span><ChevronRight className="h-5 w-5 text-muted-foreground" /></Link>
          {access.admin ? <Link to="/usuarios" className="flex min-h-16 items-center gap-3 py-3 press"><Users className="h-5 w-5 text-primary" /><span className="flex-1 font-semibold">Usuários e liberações</span><ChevronRight className="h-5 w-5 text-muted-foreground" /></Link> : null}
          {options.map(({ to, label, detail, icon: Icon }) => (
            <Link key={to} to={to} search={to === "/recebimentos-avulsos" ? { novo: true } : {}} className="flex min-h-16 items-center gap-3 py-3 press">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><Icon className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{label}</span><span className="block truncate text-sm text-muted-foreground">{detail}</span></span>
              <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </Section>
      <Button type="button" variant="outline" className="h-12 w-full rounded-2xl text-destructive hover:text-destructive" onClick={() => void signOut()}>
        <LogOut className="mr-2 h-5 w-5" /> Sair
      </Button>
    </PageShell>
  );
}