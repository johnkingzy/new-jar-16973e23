import { createContext, useContext } from "react";

export type MoneyActions = { openIn: () => void; openOut: () => void };

export const MoneyActionsContext = createContext<MoneyActions | null>(null);

export function useMoneyActions(): MoneyActions {
  const value = useContext(MoneyActionsContext);
  if (!value) throw new Error("useMoneyActions must be used inside the jar shell");
  return value;
}
