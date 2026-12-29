"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface PendingMessage {
  text: string;
  link: string;
  /** When the code stops working, in milliseconds. */
  until: number;
  /** The member whose account it links, or null to sign in. */
  userId: string | null;
  /** WhatsApp was opened, so the page should look for the message. */
  opened: boolean;
}

interface ProvenNumber {
  phone: string;
  until: number;
}

interface WhatsAppStore {
  message: PendingMessage | null;
  /** A number WhatsApp confirmed that no account uses yet. */
  proven: ProvenNumber | null;
  setMessage: (message: PendingMessage | null) => void;
  setProven: (proven: ProvenNumber | null) => void;
}

/**
 * Kept in this tab only. Phones often drop the page while WhatsApp is open, so
 * it has to survive a reload. It holds nothing that signs anyone in: that part
 * is a cookie the page can't read.
 */
export const useWhatsAppStore = create<WhatsAppStore>()(
  persist(
    (set) => ({
      message: null,
      proven: null,
      setMessage: (message) => set({ message }),
      setProven: (proven) => set({ proven }),
    }),
    { name: "healall-whatsapp", storage: createJSONStorage(() => sessionStorage) }
  )
);

/** How long the server keeps a confirmed number. */
export const PROVEN_MS = 30 * 60 * 1000;
