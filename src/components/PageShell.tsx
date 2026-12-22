import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";

export function PageShell({
  title,
  brand,
  subtitle,
  action,
  backTo,
  onBack,
  headerExtra,
  children,
}: {
  title: string;
  brand?: ReactNode;
  subtitle?: string | undefined;
  action?: ReactNode;
  backTo?: "/mais" | "/historico" | "/relatorios-salvos" | "/orcamentos" | "/painel" | "/resumos";
  onBack?: (() => void) | undefined;
  /** Figures shown inside the colored header, below the title. */
  headerExtra?: ReactNode;
  /** Kept so existing screens compile; the header is now the same everywhere. */
  centered?: boolean;
  large?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="app-page mx-auto min-h-screen w-full max-w-lg pb-[var(--bottom-nav-clearance)]">
      <header className="app-header px-4 pb-4 pt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex min-h-11 items-center gap-3">
          {onBack ? (
            <button type="button" className="app-header-volta press" aria-label="Voltar" title="Voltar" onClick={onBack}><ChevronLeft className="h-6 w-6" /></button>
          ) : backTo ? (
            <Link to={backTo} className="app-header-volta press" aria-label="Voltar" title="Voltar"><ChevronLeft className="h-6 w-6" /></Link>
          ) : null}
          {brand}
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-[1.4rem] font-bold leading-tight">{title}</h1>
            {subtitle ? <p className="mt-0.5 text-sm leading-snug text-header-muted">{subtitle}</p> : null}
          </div>
          {action ? <div className="app-header-acoes flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
        {headerExtra}
      </header>
      <main className="space-y-6 px-4 pt-4">{children}</main>
    </div>
  );
}

export function Section({
  title,
  children,
  hint,
}: {
  title: string;
  brand?: ReactNode;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-2.5 flex items-baseline justify-between gap-2 px-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      <div className="ios-group space-y-4 p-4">{children}</div>
    </section>
  );
}
