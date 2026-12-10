import { doc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { changeSlug, checkSlug, randomToken, savePage, type SlugAvailability } from "@wt/data";
import { normalizeSlug, paths, type PageBlock, type PageDoc } from "@wt/shared";
import { useActiveBusiness } from "../../auth/BusinessProvider.tsx";
import { db, PUBLIC_ORIGIN } from "../../firebase.ts";
import { storage } from "../../storage.ts";
import { useDocument } from "../../lib/firestore.ts";
import { Badge, Button, Card, ErrorNote, Modal, PageHeader, Spinner, TextAreaField, TextField, Toggle, cx } from "../../ui/index.tsx";

type Editable = Omit<PageDoc, "updatedAt" | "updatedBy">;

export function PageEditor() {
  const { t } = useTranslation();
  const { business } = useActiveBusiness();
  const slug = business.slug;
  const page = useDocument<PageDoc>(slug ? doc(db, paths.page(slug)) : null, `page:${slug}`);

  if (!slug) return <ErrorNote>{t("common.error")}</ErrorNote>;
  if (page.loading || !page.data) return <Spinner />;
  return <Editor key={slug} slug={slug} initial={page.data} />;
}

function Editor({ slug, initial }: { slug: string; initial: PageDoc }) {
  const { t } = useTranslation();
  const { bizId, uid } = useActiveBusiness();
  const [p, setP] = useState<Editable>(() => strip(initial));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);

  const update = (patch: Partial<Editable>) => {
    setP({ ...p, ...patch });
    setDirty(true);
    setStatus(null);
  };
  const setBlock = (i: number, b: PageBlock) => update({ blocks: p.blocks.map((x, j) => (j === i ? b : x)) });
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= p.blocks.length) return;
    const blocks = [...p.blocks];
    [blocks[i], blocks[j]] = [blocks[j]!, blocks[i]!];
    update({ blocks });
  };

  async function save(publishedOverride?: boolean) {
    setBusy(true);
    try {
      const next = publishedOverride === undefined ? p : { ...p, published: publishedOverride };
      await savePage(db, slug, { ...next, seo: { ...next.seo, title: next.businessName } }, uid);
      setP(next);
      setDirty(false);
      setStatus(t("common.saved"));
    } catch (e) {
      console.error(e);
      setStatus(t("common.error"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t("page.title")}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <code>{`${PUBLIC_ORIGIN.replace(/^https?:\/\//, "")}/${slug}`}</code>
            {p.published ? <Badge tone="green">{t("page.published")}</Badge> : <Badge tone="amber">{t("page.draft")}</Badge>}
          </span>
        }
        actions={
          <>
            <a
              href={`/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-medium text-(--accent) hover:bg-subtle"
            >
              <ExternalLink className="size-4" aria-hidden />
              {t("page.view")}
            </a>
            <Button variant="secondary" onClick={() => setMoving(true)}>
              {t("page.changeAddress")}
            </Button>
            {p.published ? (
              <Button variant="secondary" onClick={() => save(false)} disabled={busy}>
                {t("page.unpublish")}
              </Button>
            ) : (
              <Button onClick={() => save(true)} loading={busy}>
                {t("page.publish")}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-4">
          {p.blocks.map((b, i) => (
            <Card
              key={b.type}
              title={t(`page.blockNames.${b.type}`)}
              action={
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label={t("page.moveUp")} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={t("page.moveDown")} disabled={i === p.blocks.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                </div>
              }
            >
              <BlockFields block={b} onChange={(nb) => setBlock(i, nb)} bizId={bizId} />
            </Card>
          ))}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
          <Card title={t("public.contact")}>
            <div className="space-y-3">
              <TextField label={t("onboarding.businessName")} value={p.businessName} onChange={(e) => update({ businessName: e.target.value })} />
              <TextField label={t("onboarding.phone")} value={p.contact.phone} onChange={(e) => update({ contact: { ...p.contact, phone: e.target.value } })} />
              <TextField label={t("onboarding.email")} value={p.contact.email} onChange={(e) => update({ contact: { ...p.contact, email: e.target.value } })} />
              <TextField label={t("clients.address")} value={p.contact.address} onChange={(e) => update({ contact: { ...p.contact, address: e.target.value } })} />
              <TextAreaField label={t("page.seoDescription")} rows={2} maxLength={160} value={p.seo.description} onChange={(e) => update({ seo: { ...p.seo, description: e.target.value } })} />
            </div>
          </Card>
        </aside>
      </div>

      <div className="safe-bottom fixed inset-x-0 bottom-16 z-10 border-t border-line bg-surface/95 backdrop-blur lg:bottom-0 lg:left-64">
        <div className="mx-auto flex max-w-6xl items-center justify-end gap-3 px-4 py-3 sm:px-6 lg:px-10">
          {status && <span className="text-sm text-muted">{status}</span>}
          <Button onClick={() => save()} loading={busy} disabled={!dirty}>
            {t("common.save")}
          </Button>
        </div>
      </div>

      {moving && <MoveSlugModal slug={slug} page={p} onClose={() => setMoving(false)} />}
    </>
  );
}

/** Only the page's own fields: the document comes with an extra `id`, which the rules refuse. */
function strip(d: PageDoc & { id?: string }): Editable {
  const { updatedAt: _a, updatedBy: _b, id: _id, ...rest } = d;
  return rest;
}

function BlockFields({ block: b, onChange, bizId }: { block: PageBlock; onChange: (b: PageBlock) => void; bizId: string }) {
  const { t } = useTranslation();
  switch (b.type) {
    case "hero":
      return (
        <div className="space-y-3">
          <TextField label={t("page.heroTitle")} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          <TextAreaField label={t("page.heroSubtitle")} rows={2} value={b.subtitle} onChange={(e) => onChange({ ...b, subtitle: e.target.value })} />
          <TextField label={t("page.ctaLabel")} value={b.ctaLabel} onChange={(e) => onChange({ ...b, ctaLabel: e.target.value })} />
          <p className="text-sm font-medium">{t("page.heroImage")}</p>
          <ImageList bizId={bizId} images={b.imageUrl ? [b.imageUrl] : []} max={1} onChange={(imgs) => onChange({ ...b, imageUrl: imgs[0] ?? "" })} />
        </div>
      );
    case "about":
      return (
        <div className="space-y-3">
          <TextField label={t("page.sectionTitle")} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          <TextAreaField label={t("page.aboutBody")} rows={6} value={b.body} onChange={(e) => onChange({ ...b, body: e.target.value })} />
        </div>
      );
    case "gallery":
      return (
        <div className="space-y-3">
          <TextField label={t("page.sectionTitle")} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          <ImageList bizId={bizId} images={b.images} max={24} onChange={(images) => onChange({ ...b, images })} />
        </div>
      );
    case "contact":
      return (
        <div className="space-y-3">
          <TextField label={t("page.sectionTitle")} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          <Toggle checked={b.showMap} onChange={(showMap) => onChange({ ...b, showMap })} label={t("page.showMap")} />
        </div>
      );
    default:
      // blocks without a title (e.g. image) have no fields here yet
      if (!("title" in b)) return null;
      return <TextField label={t("page.sectionTitle")} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value } as PageBlock)} />;
  }
}

function ImageList({ bizId, images, max, onChange }: { bizId: string; images: string[]; max: number; onChange: (imgs: string[]) => void }) {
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
        const r = ref(storage, `businesses/${bizId}/public/page/${randomToken(16)}.${ext}`);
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

function MoveSlugModal({ slug, page, onClose }: { slug: string; page: Editable; onClose: () => void }) {
  const { t } = useTranslation();
  const { bizId, uid } = useActiveBusiness();
  const [value, setValue] = useState(slug);
  const [state, setState] = useState<SlugAvailability | "checking" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (value === slug) {
      setState(null);
      return;
    }
    setState("checking");
    const id = setTimeout(async () => setState(await checkSlug(db, value).catch(() => null)), 350);
    return () => clearTimeout(id);
  }, [value, slug]);

  async function move() {
    setBusy(true);
    try {
      await changeSlug(db, bizId, slug, value, page, uid);
      onClose();
    } catch (e) {
      console.error(e);
      setState({ ok: false, reason: "taken" });
    } finally {
      setBusy(false);
    }
  }

  const ok = typeof state === "object" && state?.ok;
  return (
    <Modal
      open
      onClose={onClose}
      title={t("page.changeAddress")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button onClick={move} disabled={!ok} loading={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <TextField
        label={t("page.address")}
        value={value}
        autoCapitalize="none"
        spellCheck={false}
        onChange={(e) => setValue(normalizeSlug(e.target.value) + (e.target.value.endsWith("-") ? "-" : ""))}
        hint={
          state === "checking"
            ? t("onboarding.slugChecking")
            : state?.ok
              ? t("onboarding.slugFree")
              : state
                ? state.reason === "taken"
                  ? t("onboarding.slugTaken")
                  : state.reason === "reserved"
                    ? t("onboarding.slugReserved")
                    : t("onboarding.slugInvalid")
                : t("onboarding.slugHint")
        }
      />
    </Modal>
  );
}
