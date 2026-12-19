import { useRef, useState } from "react";
import { trpc } from "@/_core/trpc";
import { cn } from "@/lib/utils";

// Receipt photo picker. Uploads straight to app storage through the three-step
// protocol (uploadUrl → PUT → commit) and hands the parent the storage key +
// upload token. The image is served back at /app-storage/<key>.

export type PickedImage = { key: string; token: string };

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"];

export function ImagePicker({
  id,
  value,
  onChange,
  compact = false,
}: {
  id: string;
  value: PickedImage | null;
  onChange: (v: PickedImage | null) => void;
  compact?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadUrl = trpc.files.uploadUrl.useMutation();
  const commit = trpc.files.commit.useMutation();
  const uploadViaServer = trpc.files.upload.useMutation();

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!ACCEPTED.includes(file.type)) {
      setError("Please choose a PNG, JPG, WebP, GIF or AVIF image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("That image is larger than 5 MB. Please choose a smaller one.");
      return;
    }
    setBusy(true);
    try {
      let directOk = false;
      try {
        const up = await uploadUrl.mutateAsync({ name: file.name || "receipt.jpg", contentType: file.type });
        const res = await fetch(up.uploadUrl, {
          method: "PUT",
          headers: { "content-type": file.type },
          body: file,
        });
        if (res.ok) {
          await commit.mutateAsync({ key: up.key, name: file.name || "receipt.jpg", uploadToken: up.uploadToken });
          onChange({ key: up.key, token: up.uploadToken });
          directOk = true;
        }
      } catch {
        /* fall through to the server-side upload */
      }
      if (!directOk) {
        // Some browsers/networks cannot PUT straight to object storage — the
        // server performs the same upload on our behalf.
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const s = String(reader.result ?? "");
            resolve(s.slice(s.indexOf(",") + 1));
          };
          reader.onerror = () => reject(new Error("Could not read the image."));
          reader.readAsDataURL(file);
        });
        const up = await uploadViaServer.mutateAsync({
          name: file.name || "receipt.jpg",
          contentType: file.type,
          dataBase64,
        });
        onChange({ key: up.key, token: up.uploadToken });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the image. Please try again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPTED.join(",")}
        className="sr-only"
        onChange={(e) => void handleFile(e.target.files?.[0])}
      />

      {value ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-border bg-sand/40 p-2">
          <a href={`/app-storage/${value.key}`} target="_blank" rel="noreferrer" className="shrink-0">
            <img
              src={`/app-storage/${value.key}`}
              alt="Receipt preview"
              className={cn("rounded-lg border border-border object-cover", compact ? "size-12" : "size-16")}
            />
          </a>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold text-foreground">Receipt photo attached</p>
            <p className="text-[11.5px] text-muted-foreground">Tap the photo to view it full size.</p>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="shrink-0 rounded-md px-2 py-1 text-[12px] font-semibold text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive"
          >
            Remove
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={cn(
            "flex items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-sand/40 px-3 text-[12.5px] font-semibold text-muted-foreground transition hover:border-primary/50 hover:text-primary disabled:opacity-60",
            compact ? "h-9" : "h-11",
          )}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-4">
            <path d="M4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 17" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
          </svg>
          {busy ? "Uploading…" : "Attach receipt photo (optional)"}
        </button>
      )}

      {error ? (
        <p className="text-[12px] font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
