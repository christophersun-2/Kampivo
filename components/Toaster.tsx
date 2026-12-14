"use client";

import { useEffect, useState } from "react";
import { AlertIcon, CheckIcon } from "@/components/icons";

type Tone = "ok" | "error";
type ToastItem = { id: number; message: string; tone: Tone };

/**
 * A very small toast channel. Any client code can call toast("...") and the
 * mounted Toaster shows it. No library, no context, no global state.
 */
const listeners = new Set<(item: ToastItem) => void>();
let nextId = 1;

export function toast(message: string, tone: Tone = "ok") {
  const item = { id: nextId++, message, tone };
  for (const listener of listeners) listener(item);
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const listener = (item: ToastItem) => {
      setItems((current) => [...current, item].slice(-3));
      window.setTimeout(() => {
        setItems((current) => current.filter((entry) => entry.id !== item.id));
      }, 4000);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((item) => (
        <div className={`toast ${item.tone}`} key={item.id}>
          {item.tone === "error" ? <AlertIcon /> : <CheckIcon />}
          <span>{item.message}</span>
        </div>
      ))}
    </div>
  );
}
