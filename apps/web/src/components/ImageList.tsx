import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { ImagePlus, Loader2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { randomToken } from "@wt/data";
import { storage } from "../storage.ts";
import { ErrorNote } from "../ui/index.tsx";

/**
 * Upload / remove photos. Files go to businesses/{biz}/public/{folder}/
 * (anyone can read them: page images, adoption photos), max 5 MB each.
 */
export function ImageList({ bizId, images, max, onChange, folder = "page" }: { bizId: string; images: string[]; max: number; onChange: (imgs: string[]) => void; folder?: string }) {
  const { t } = useTranslation();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const f of Array.from(files).slice(0, max - images.length)) {
        if (f.size > 5 * 1024 * 1024) {
          setError(t("page.imageTooBig"));
          continue;
        }
        const ext = f.type.split("/")[1] ?? "jpg";
        const r = ref(storage, `businesses/${bizId}/public/${folder}/${randomToken(16)}.${ext}`);
        await uploadBytes(r, f, { contentType: f.type, cacheControl: "public, max-age=31536000" });
        urls.push(await getDownloadURL(r));
      }
      onChange(max === 1 ? urls.slice(0, 1) : [...images, ...urls]);
    } catch (e) {
      console.error(e);
      setError(t("common.error"));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {images.map((src) => (
          <div key={src} className="relative aspect-square overflow-hidden rounded-xl bg-subtle">
            <img src={src} alt="" className="size-full object-cover" />
            <button
              type="button"
              aria-label={t("common.delete")}
              onClick={() => onChange(images.filter((x) => x !== src))}
              className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
        {images.length < max && (
          <label className="grid aspect-square cursor-pointer place-items-center rounded-xl border-2 border-dashed border-line text-muted hover:border-fg/40">
            {uploading ? <Loader2 className="size-6 animate-spin" aria-hidden /> : <ImagePlus className="size-6" aria-hidden />}
            <span className="sr-only">{t("page.upload")}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} className="sr-only" onChange={(e) => upload(e.target.files)} />
          </label>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
