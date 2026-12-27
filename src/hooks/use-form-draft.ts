import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getConfirmedUserId } from "@/lib/auth-session";
import { adotarRascunhoAntigo, chaveRascunho } from "@/lib/rascunhos";

/** `revisao` is the server version the form was opened from; a recovered draft keeps the one it started from. */
export function useFormDraft<T>({ key, value, restore, enabled = true, revisao = null }: {
  key: string;
  value: T;
  restore: (value: T) => void;
  enabled?: boolean;
  revisao?: string | null | undefined;
}) {
  const [ready, setReady] = useState(false);
  const [baseline, setBaseline] = useState("");
  const [base, setBase] = useState<string | null>(null);
  const restoreRef = useRef(restore);
  const [uid] = useState(getConfirmedUserId);
  const storageKey = chaveRascunho(uid, key);
  const revisionKey = `${storageKey}:revisao`;
  const serialized = JSON.stringify(value);
  restoreRef.current = restore;

  const remover = useCallback(() => {
    window.localStorage.removeItem(storageKey);
    window.localStorage.removeItem(revisionKey);
  }, [revisionKey, storageKey]);

  useEffect(() => {
    const startingValue = JSON.stringify(value);
    setBaseline(startingValue);
    setBase(revisao ?? null);
    if (!enabled) {
      setReady(false);
      return;
    }
    try {
      // A draft without an owner is only taken when the record it names was opened by this account.
      if (revisao) adotarRascunhoAntigo(window.localStorage, uid, key);
      const saved = window.localStorage.getItem(storageKey);
      if (saved && saved !== startingValue) {
        restoreRef.current(JSON.parse(saved) as T);
        const origem = window.localStorage.getItem(revisionKey);
        setBase(origem ?? revisao ?? null);
        toast.info(revisao && !origem ? "Rascunho antigo recuperado. Confira tudo antes de salvar." : "Rascunho recuperado", {
          action: { label: "Descartar", onClick: () => { remover(); setBase(revisao ?? null); restoreRef.current(JSON.parse(startingValue) as T); } },
        });
      }
    } catch { remover(); }
    setReady(true);
  }, [enabled, storageKey]);

  useEffect(() => {
    if (!enabled || !ready) return;
    // Back to the saved content: an old draft would return on the next visit.
    if (serialized === baseline) { remover(); return; }
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(storageKey, serialized);
        if (base) window.localStorage.setItem(revisionKey, base);
      } catch {
        toast.error("O rascunho ficou grande demais para salvar no aparelho");
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [base, baseline, enabled, ready, remover, revisionKey, serialized, storageKey]);

  const clearDraft = useCallback(() => {
    remover();
    setBaseline(serialized);
  }, [remover, serialized]);

  return { clearDraft, isDirty: ready && serialized !== baseline, revisao: base ?? undefined };
}
