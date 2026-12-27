import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { limparAoSair, pendentesAoSair } from "@/lib/sair";
import { clearConfirmedUser } from "@/lib/auth-session";
import { invalidateNavigationAccess } from "@/lib/navigation-access";

/** Mesma limpeza usada antes pelo botão de sair do cabeçalho, sem perder o que ainda não foi enviado. */
export function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return async () => {
    const pendentes = await pendentesAoSair(() => toast.info("Enviando o que falta antes de sair…"));
    if (pendentes > 0 && !window.confirm(`${pendentes === 1 ? "Há 1 alteração que ainda não foi enviada" : `Há ${pendentes} alterações que ainda não foram enviadas`}. Ela${pendentes === 1 ? " fica guardada" : "s ficam guardadas"} neste aparelho e só sobe${pendentes === 1 ? "" : "m"} quando você entrar de novo com esta conta. Sair mesmo assim?`)) return;
    invalidateNavigationAccess();
    await queryClient.cancelQueries();
    queryClient.clear();
    await limparAoSair();
    clearConfirmedUser();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };
}
