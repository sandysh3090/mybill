import { createContext, useContext } from "react";

export type SessionValue = {
  user: any;
  business: any;
  refresh: () => Promise<void>;
};

export const SessionContext = createContext<SessionValue | null>(null);

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Missing session");
  return value;
}
