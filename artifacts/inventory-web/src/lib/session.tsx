import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Me } from "./types";

const SessionContext = createContext<{ me: Me; can: (capability: string) => boolean } | null>(null);

export function useMeQuery() {
  return useQuery<Me>({ queryKey: ["/auth/me"], staleTime: 60_000 });
}

export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  const caps = new Set(me.capabilities ?? []);
  return <SessionContext.Provider value={{ me, can: (c) => caps.has(c) }}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession outside SessionProvider");
  return ctx;
}
