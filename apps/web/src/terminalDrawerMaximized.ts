import { create } from "zustand";

/** Fork-only: whether the terminal drawer fills the chat column. Not persisted. */
export const useTerminalDrawerMaximized = create<{
  maximized: boolean;
  setMaximized: (maximized: boolean) => void;
}>()((set) => ({
  maximized: false,
  setMaximized: (maximized) => set({ maximized }),
}));
