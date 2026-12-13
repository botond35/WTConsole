import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { ImagePlus, Loader2, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { randomToken } from "@wt/data";
import { storage } from "../storage.ts";
import { ErrorNote } from "../ui/index.tsx";

/**
 * Upload / remove photos, max 5 MB each. Files go to
 * businesses/{biz}/public/{folder}/ (anyone can read: page images, adoption
 * photos) or, with `private`, businesses/{biz}/private/{folder}/ (members).
 */
export function ImageList({
  bizId,
  images,
  max,
  onChange,
  folder = "page",
  private: priv = false,
}: {
  bizId: string;
  images: string[];
  max: number;
  onChange: (imgs: string[]) => void;
  folder?: string;
  private?: boolean;
}) {
  const { t } = useTranslation();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    setUploading(true);
    try {
      // Shrink in the browser first: phone photos are often over the 5 MB limit.
      const picked = await Promise.all(Array.from(files).slice(0, max - images.length).map(shrinkImage));
      const ok = picked.filter((f) => f.size <= 5 * 1024 * 1024);
      if (ok.length < picked.length) setError(t("page.imageTooBig"));
      const urls = await Promise.all(
        ok.map(async (f) => {
          const ext = f.type.split("/")[1] ?? "jpg";
          const r = ref(storage, `businesses/${bizId}/${priv ? "private" : "public"}/${folder}/${randomToken(16)}.${ext}`);
          await uploadBytes(r, f, { contentType: f.type, cacheControl: `${priv ? "private" : "public"}, max-age=31536000` });
          return getDownloadURL(r);
        }),
      );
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
            <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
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
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} className="sr-only" onChange={(e) => {
                void upload(e.target.files);
                e.target.value = ""; // picking the same file again still fires
              }}
            />
          </label>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

const MAX_EDGE = 1600;

/**
 * Downscale big photos to at most 1600 px on the long edge (WebP, or JPEG where
 * the browser can't encode WebP). Small files and anything that fails to decode
 * are passed through unchanged; the size check still applies afterwards.
 */
export async function shrinkImage(file: File): Promise<Blob & { type: string }> {
  if (file.size < 600 * 1024 || !file.type.startsWith("image/")) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/webp", 0.85));
    const out = blob?.type === "image/webp" ? blob : await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}
