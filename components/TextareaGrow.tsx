"use client";

import { useEffect } from "react";

/**
 * Long text should not sit in a small fixed box. This makes every textarea
 * grow as the person types, up to a share of the screen, then scroll.
 * A textarea can opt out with data-no-grow="true" or set its own cap with
 * data-max-height="160".
 */
export function TextareaGrow() {
  useEffect(() => {
    function grow(field: HTMLTextAreaElement) {
      if (field.dataset.noGrow === "true") return;
      const cap = Number(field.dataset.maxHeight) || Math.round(window.innerHeight * 0.55);
      field.style.height = "auto";
      const next = Math.min(field.scrollHeight, Math.max(96, cap));
      field.style.height = `${next}px`;
      field.style.overflowY = field.scrollHeight > next ? "auto" : "hidden";
    }

    function onInput(event: Event) {
      const target = event.target;
      if (target instanceof HTMLTextAreaElement) grow(target);
    }

    function onFocus(event: FocusEvent) {
      const target = event.target;
      if (target instanceof HTMLTextAreaElement) grow(target);
    }

    function growAll() {
      document.querySelectorAll("textarea").forEach((field) => {
        if (field instanceof HTMLTextAreaElement && field.value) grow(field);
      });
    }

    document.addEventListener("input", onInput);
    document.addEventListener("focusin", onFocus);
    window.addEventListener("resize", growAll);
    // Fill any field that already has text, such as an edit form.
    const frame = window.requestAnimationFrame(growAll);

    return () => {
      document.removeEventListener("input", onInput);
      document.removeEventListener("focusin", onFocus);
      window.removeEventListener("resize", growAll);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
