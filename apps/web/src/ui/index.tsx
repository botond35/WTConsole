/**
 * Small set of accessible building blocks. Everything renders text through
 * React (escaped), never innerHTML.
 */
import { Loader2, X } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(" ");
}

/* ── Button ─────────────────────────────────────────────────────────── */

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "border border-(--accent) bg-(--accent) text-(--accent-fg) hover:opacity-85 active:scale-[.97]",
  secondary: "border border-line bg-surface text-fg hover:bg-subtle active:scale-[.97]",
  ghost: "text-fg hover:bg-subtle",
  danger: "border border-red-600 bg-red-600 text-white hover:bg-red-700 active:scale-[.97]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, icon, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
        size === "md" ? "min-h-11 px-5 text-sm" : "min-h-9 px-3.5 text-[0.85rem]",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
});

/* ── Form fields ────────────────────────────────────────────────────── */

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
}

export function Field({ label, hint, error, optional, children, className }: FieldProps) {
  const id = useId();
  const { t } = useTranslation();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cx("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-sm font-medium text-fg">
        {label}
        {optional && <span className="ml-1 font-normal text-muted">({t("common.optional")})</span>}
      </label>
      {children(id, describedBy)}
      {error ? (
        <p id={`${id}-err`} className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type InputFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
};

export function TextField({ label, hint, error, optional, className, ...rest }: InputFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className}>
      {(id, describedBy) => <input id={id} aria-describedby={describedBy} aria-invalid={!!error} className="input" {...rest} />}
    </Field>
  );
}

type TextAreaFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
};

export function TextAreaField({ label, hint, error, optional, className, rows = 3, ...rest }: TextAreaFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className}>
      {(id, describedBy) => (
        <textarea id={id} rows={rows} aria-describedby={describedBy} aria-invalid={!!error} className="input min-h-0 py-2.5" {...rest} />
      )}
    </Field>
  );
}

type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> & {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  options: { value: string; label: string }[];
};

export function SelectField({ label, hint, error, options, className, ...rest }: SelectFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} className={className}>
      {(id, describedBy) => (
        <select id={id} aria-describedby={describedBy} className="input" {...rest}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-1">
      <label htmlFor={id} className="text-sm">
        <span className="font-medium text-fg">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50",
          checked ? "bg-(--accent)" : "bg-line",
        )}
      >
        <span className={cx("inline-block size-5 rounded-full bg-surface shadow transition", checked ? "translate-x-6" : "translate-x-1")} />
      </button>
    </div>
  );
}

/* ── Layout bits ────────────────────────────────────────────────────── */

/**
 * A titled section. Flat on purpose: no box, just a hairline above it, so
 * pages don't become boxes inside boxes. Use the `.card` class only for
 * things that really are separate items (a booking, a colleague).
 */
export function Card({ children, className, title, action }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode }) {
  return (
    <section className={cx("min-w-0 border-t border-line pt-5", className)}>
      {(title || action) && (
        <header className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-[1.05rem] font-semibold tracking-tight text-fg">{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

/** Key numbers in one row with thin dividers (no tiles). */
export function Stats({ items }: { items: { label: string; value: ReactNode; sub?: ReactNode; to?: string; icon?: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-y-4 border-y border-line py-5 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">
      {items.map((k, i) => {
        const body = (
          <>
            <dt className="flex items-center gap-1.5 text-sm text-muted">
              {k.icon}
              {k.label}
            </dt>
            <dd className="mt-1 truncate text-[1.75rem] font-semibold tabular-nums tracking-tight">{k.value}</dd>
            {k.sub && <dd className="truncate text-xs text-muted">{k.sub}</dd>}
          </>
        );
        return (
          <div key={k.label} className={cx("min-w-0 px-5", i % 2 === 0 ? "max-lg:border-l-0 max-lg:pl-0" : "border-l border-line", i > 0 && "lg:border-l lg:border-line", i === 0 && "lg:pl-0")}>
            {k.to ? (
              <Link to={k.to} className="block rounded-lg hover:opacity-70">
                {body}
              </Link>
            ) : (
              body
            )}
          </div>
        );
      })}
    </dl>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, children, action }: { icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center text-sm text-muted">
      {icon && <div className="text-muted">{icon}</div>}
      <p className="max-w-sm">{children}</p>
      {action}
    </div>
  );
}

const badgeTones = {
  gray: "bg-subtle text-fg",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  blue: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
};
export type BadgeTone = keyof typeof badgeTones;

export function Badge({ tone = "gray", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium", badgeTones[tone])}>{children}</span>;
}

export function Spinner({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
      <Loader2 className="size-5 animate-spin" aria-hidden />
      {label ?? t("common.loading")}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
      {children}
    </p>
  );
}

/* ── Modal (native <dialog>: focus trap + Esc for free) ─────────────── */

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        "m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-3xl border border-line bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-sm",
        "sm:m-auto sm:rounded-3xl",
        wide ? "sm:max-w-2xl" : "sm:max-w-lg",
      )}
    >
      {open && (
        <div className="flex max-h-[92dvh] flex-col">
          <header className="flex items-center justify-between gap-3 px-6 pb-2 pt-6">
            <h2 className="text-[1.3rem] font-semibold tracking-tight">{title}</h2>
            <button type="button" onClick={onClose} className="grid size-9 place-items-center rounded-full bg-subtle hover:opacity-70" aria-label={t("common.close")}>
              <X className="size-5" aria-hidden />
            </button>
          </header>
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">{children}</div>
          {footer && <footer className="safe-bottom flex flex-wrap justify-end gap-2 px-6 pb-6 pt-2">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

/** Segmented single choice (tabs / filters). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; count?: number }[];
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          type="button"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition",
            o.value === value
              ? "bg-(--accent) text-(--accent-fg)"
              : "bg-surface text-muted ring-1 ring-line hover:bg-subtle hover:text-fg",
          )}
        >
          {o.label}
          {o.count != null && o.count > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs text-white">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
