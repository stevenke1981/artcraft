import { create } from "zustand";

interface LoginModalStore {
  isOpen: boolean;
  sessionRevision: number;
  invalidateSessionCheck: () => void;
  openModal: () => void;
  closeModal: () => void;
}

export const useLoginModalStore = create<LoginModalStore>((set) => ({
  isOpen: false,
  sessionRevision: 0,
  invalidateSessionCheck: () =>
    set((state) => ({ sessionRevision: state.sessionRevision + 1 })),
  openModal: () => set({ isOpen: true }),
  closeModal: () => set({ isOpen: false }),
}));
