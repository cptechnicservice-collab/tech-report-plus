import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { BottomNav } from "../components/BottomNav";
import { Toaster } from "../components/ui/sonner";
import { OfflineStatus } from "../components/OfflineStatus";
import { ServiceWorkerRegistration } from "../components/ServiceWorkerRegistration";
import { queryPersister } from "../lib/offline";
import { supabase } from "../integrations/supabase/client";
import { clearConfirmedUser, rememberConfirmedUser } from "../lib/auth-session";
import { useKeyboardInset } from "../hooks/use-keyboard-inset";
import { ACCESS_REJECTED_EVENT, ACCESS_UPDATED_EVENT, invalidateNavigationAccess, revalidateNavigationAccess } from "../lib/navigation-access";
import { shouldPersistQuery } from "../lib/query-persistence";
import { acompanharAparencia, SCRIPT_APARENCIA } from "../lib/aparencia";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1",
      },
      { title: "CP TECHNIC Horas" },
      {
        name: "description",
        content: "Apontamento diário de horas, viagens e quilometragem para técnico de campo.",
      },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "CP Horas" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "theme-color", content: "#1747D1" },
      { name: "format-detection", content: "telephone=no" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_APARENCIA }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  useKeyboardInset();
  useEffect(() => acompanharAparencia(), []);
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isPublicAuth = pathname === "/auth" || pathname === "/reset-password" || pathname === "/acesso-pendente";

  useEffect(() => {
    const recheck = () => revalidateNavigationAccess();
    const accessUpdated = () => { void router.invalidate(); };
    const rejected = (event: Event) => {
      const path = (event as CustomEvent<unknown>).detail;
      if (path === "/auth" || path === "/acesso-pendente") {
        void queryClient.cancelQueries();
        queryClient.clear();
        void router.navigate({ to: path, replace: true });
      }
    };
    window.addEventListener(ACCESS_REJECTED_EVENT, rejected);
    window.addEventListener(ACCESS_UPDATED_EVENT, accessUpdated);
    window.addEventListener("online", recheck);
    window.addEventListener("focus", recheck);
    return () => { window.removeEventListener("online", recheck); window.removeEventListener("focus", recheck); window.removeEventListener(ACCESS_REJECTED_EVENT, rejected); window.removeEventListener(ACCESS_UPDATED_EVENT, accessUpdated); };
  }, [router, queryClient]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user.id) rememberConfirmedUser(session.user.id);
      if (event === "SIGNED_OUT" && (typeof navigator === "undefined" || navigator.onLine)) {
        clearConfirmedUser();
      }
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      invalidateNavigationAccess();
      void router.invalidate();
      if (event === "SIGNED_IN" && session)
        void queryClient.invalidateQueries({ refetchType: "active" });
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient, router]);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{ persister: queryPersister, maxAge: 1000 * 60 * 60 * 24 * 7, dehydrateOptions: { shouldDehydrateQuery: shouldPersistQuery } }}
    >
      <ServiceWorkerRegistration />
      {!isPublicAuth ? <OfflineStatus /> : null}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      {!isPublicAuth ? <BottomNav /> : null}
      <Toaster position="top-center" />
    </PersistQueryClientProvider>
  );
}
