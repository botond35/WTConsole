/**
 * A QR code drawn as inline SVG (no network, prints sharply).
 * Dark-on-white whatever the theme: scanners need the contrast.
 */
import { useMemo } from "react";
import { renderSVG } from "uqr";
import { cx } from "../ui/index.tsx";

export function qrSvg(text: string): string {
  return renderSVG(text, { ecc: "M", border: 2, pixelSize: 8 });
}

export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(value))}`, [value]);
  return <img src={src} alt={label} className={cx("block aspect-square rounded-lg bg-white [image-rendering:pixelated]", className)} />;
}

/** Save the code as an .svg file. */
export function downloadQr(value: string, filename: string) {
  const url = URL.createObjectURL(new Blob([qrSvg(value)], { type: "image/svg+xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
