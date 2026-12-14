"use client";

import { useRef, useState } from "react";
import { PhotoIcon } from "@/components/icons";

type Item = { id: string; name: string; progress: number; key?: string; error?: string };

/**
 * Upload listing photos one at a time with a real progress bar. The finished
 * object keys travel with the form as hidden fields, so the server action
 * only has to save the listing.
 */
export function PhotoUploader({
  max = 4,
  onBusy,
}: {
  max?: number;
  onBusy?: (busy: boolean) => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function setBusyState(value: boolean) {
    setBusy(value);
    onBusy?.(value);
  }

  function uploadOne(id: string, file: File) {
    return new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/uploads");
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const percent = Math.round((event.loaded / event.total) * 100);
        setItems((current) =>
          current.map((item) => (item.id === id ? { ...item, progress: percent } : item)),
        );
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText) as { key?: string; error?: string };
          if (xhr.status >= 200 && xhr.status < 300 && data.key) {
            resolve(data.key);
            return;
          }
          reject(new Error(data.error || "The photo could not be uploaded."));
        } catch {
          reject(new Error("The photo could not be uploaded."));
        }
      };
      xhr.onerror = () => reject(new Error("Check your connection and try again."));
      const body = new FormData();
      body.append("file", file);
      xhr.send(body);
    });
  }

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    const room = max - items.length;
    if (room <= 0) {
      setItems((current) => current);
      return;
    }
    const chosen = Array.from(files).slice(0, room);
    const added: Item[] = chosen.map((file, index) => ({
      id: `${Date.now()}-${index}-${file.name}`,
      name: file.name,
      progress: 0,
    }));
    setItems((current) => [...current, ...added]);
    setBusyState(true);

    for (const [index, item] of added.entries()) {
      try {
        const key = await uploadOne(item.id, chosen[index]);
        setItems((current) =>
          current.map((entry) =>
            entry.id === item.id ? { ...entry, key, progress: 100 } : entry,
          ),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : "The photo could not be uploaded.";
        setItems((current) =>
          current.map((entry) => (entry.id === item.id ? { ...entry, error: message } : entry)),
        );
      }
    }

    setBusyState(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  function remove(id: string) {
    setItems((current) => current.filter((item) => item.id !== id));
  }

  return (
    <div className="uploader">
      {items.filter((item) => item.key).map((item) => (
        <input key={`key-${item.id}`} type="hidden" name="imageKeys" value={item.key} />
      ))}

      <div className="filefield">
        <input
          ref={inputRef}
          id="images"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={busy || items.length >= max}
          onChange={(event) => void pick(event.target.files)}
        />
      </div>
      <span className="hint">
        JPG, PNG or WebP. 6 MB maximum per photo. Up to {max} photos. The first photo becomes the cover.
      </span>

      {items.length > 0 && (
        <div className="upload-list">
          {items.map((item) => (
            <div className="upload-item" key={item.id}>
              <PhotoIcon />
              <span className="upload-name">{item.name}</span>
              {item.error ? (
                <span className="upload-error" role="alert">
                  {item.error}
                </span>
              ) : item.key ? (
                <span className="upload-done">Uploaded</span>
              ) : (
                <span className="upload-bar" aria-hidden="true">
                  <span style={{ width: `${item.progress}%` }} />
                </span>
              )}
              {!item.key && (
                <span className="upload-percent">{item.error ? "" : `${item.progress}%`}</span>
              )}
              <button type="button" className="link-btn" onClick={() => remove(item.id)} disabled={busy}>
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
