import { useCallback, useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Building2, CalendarDays, ChartNoAxesCombined, ChartPie, CircleDollarSign, ClipboardList, Database, FileClock, HandCoins, HardDriveDownload, Image, LogOut, Package, SunMoon, Trash2, UserCog, Users, Wrench } from "lucide-react";
import { useSignOut } from "@/hooks/use-sign-out";
import { lerAparencia, salvarAparencia, type Aparencia } from "@/lib/aparencia";
import { getOfflineQueueStatus, subscribeOfflineStatus } from "@/lib/offline";
import { openSyncPanel } from "@/lib/offline-events";

const GRUPOS = [
  { titulo: "Trabalho", itens: [
    { to: "/agenda", label: "Agenda", icon: CalendarDays },
    { to: "/clientes", label: "Clientes", icon: Users },
    { to: "/pecas", label: "Peças", icon: Package },
    { to: "/resumos", label: "Resumos", icon: ChartPie },
    { to: "/maquinas", label: "Máquinas", icon: Wrench },
  ] },
  { titulo: "Financeiro", itens: [
    { to: "/desempenho", label: "Desempenho", icon: ChartNoAxesCombined },
    { to: "/valores", label: "Valores", icon: CircleDollarSign },
    { to: "/orcamentos", label: "Orçamentos", icon: ClipboardList },
    { to: "/orcamentos-nao-confirmados", label: "Não confirmados", icon: FileClock },
    { to: "/recebimentos-avulsos", label: "Recebimento avulso", icon: HandCoins },
  ] },
  { titulo: "Aplicativo", itens: [
    { to: "/dados-empresa", label: "Dados da empresa", icon: Building2 },
    { to: "/otimizar-arquivos", label: "Otimizar fotos", icon: Image },
    { to: "/backup", label: "Backup", icon: HardDriveDownload },
    { to: "/lixeira", label: "Lixeira", icon: Trash2 },
  ] },
] as const;
const APARENCIAS: Array<{ valor: Aparencia; label: string }> = [{ valor: "claro", label: "Claro" }, { valor: "escuro", label: "Escuro" }, { valor: "automatico", label: "Automático" }];
const CLASSE_ITEM = "press flex min-h-14 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-[0.95rem] font-medium leading-tight [&>svg]:size-5 [&>svg]:shrink-0 [&>svg]:text-primary";

/** Single menu for the "Mais" sheet and the /mais page. */
export function MenuOpcoes({ onNavigate }: { onNavigate?: () => void }) {
  const isAdmin = useRouterState({ select: (state) => state.matches.some((match) => "access" in match.context && match.context.access?.admin === true) });
  const [aparencia, setAparencia] = useState<Aparencia>(lerAparencia);
  const [pendentes, setPendentes] = useState(0);
  const signOut = useSignOut();
  const atualizar = useCallback(async () => setPendentes((await getOfflineQueueStatus()).pending), []);
  useEffect(() => { void atualizar(); return subscribeOfflineStatus(() => void atualizar()); }, [atualizar]);
  const escolher = (valor: Aparencia) => { setAparencia(valor); salvarAparencia(valor); };

  return <div className="space-y-5">
    <section className="ios-group p-4" aria-label="Aparência">
      <p className="flex items-center gap-2.5 text-[0.95rem] font-medium"><SunMoon className="h-5 w-5 text-primary" />Aparência</p>
      <div role="group" aria-label="Escolher aparência" className="mt-3 grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1">
        {APARENCIAS.map(({ valor, label }) => <button key={valor} type="button" aria-pressed={aparencia === valor} onClick={() => escolher(valor)} className={`min-h-11 rounded-xl text-sm font-semibold ${aparencia === valor ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>{label}</button>)}
      </div>
    </section>
    {GRUPOS.map((grupo) => <section key={grupo.titulo} className="space-y-2">
      <h2 className="px-1 text-sm font-semibold">{grupo.titulo}</h2>
      <div className="ios-group grid grid-cols-2 p-1.5">
        {grupo.itens.map(({ to, label, icon: Icone }) => <Link key={to} to={to} search={to === "/recebimentos-avulsos" ? { novo: true } : {}} onClick={onNavigate} className={CLASSE_ITEM}><Icone strokeWidth={1.8} />{label}</Link>)}
        {grupo.titulo === "Aplicativo" ? <>
          <button type="button" className={CLASSE_ITEM} onClick={() => { onNavigate?.(); window.setTimeout(openSyncPanel, 180); }}><Database strokeWidth={1.8} /><span className="min-w-0">Sincronização<span className={`mt-0.5 block text-xs ${pendentes === 0 ? "text-success" : "text-attention"}`}>{pendentes === 0 ? "Em dia" : `${pendentes} pendente${pendentes === 1 ? "" : "s"}`}</span></span></button>
          {isAdmin ? <Link to="/usuarios" onClick={onNavigate} className={CLASSE_ITEM}><UserCog strokeWidth={1.8} />Usuários</Link> : null}
          <button type="button" className={`${CLASSE_ITEM} text-destructive [&>svg]:text-destructive`} onClick={() => { onNavigate?.(); void signOut(); }}><LogOut strokeWidth={1.8} />Sair</button>
        </> : null}
      </div>
    </section>)}
  </div>;
}
