/**
 * Public microchip lookup: /chip and /chip/<number>. Like PetVetData's public
 * search it only says whether the chip is registered, with the dog's name,
 * species and breed. Owner details are never shown.
 */
import { doc, getDoc } from "firebase/firestore";
import { CircleCheck, CircleHelp, ScanSearch, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { checkMicrochip, paths, type ChipRegistryDoc } from "@wt/shared";
import { db } from "../../firebase.ts";
import { Prefs } from "../../layout/Prefs.tsx";
import { useFmt } from "../../lib/format.ts";
import { Button, Spinner } from "../../ui/index.tsx";
import { useNoIndex } from "./VaxShare.tsx";

type Result = { state: "idle" } | { state: "loading" } | { state: "found"; reg: ChipRegistryDoc } | { state: "missing" } | { state: "error" };

export function ChipLookup() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const navigate = useNavigate();
  const { chip: param = "" } = useParams();
  const [input, setInput] = useState(param);
  const [result, setResult] = useState<Result>({ state: "idle" });
  useNoIndex();

  const digits = input.replace(/\D/g, "");
  const check = digits.length === 15 ? checkMicrochip(digits) : null;
  const inputError = digits.length > 15 ? t("errors.microchip_15_digits") : check && !check.ok ? t(`errors.${check.reason}`) : null;

  useEffect(() => {
    const chip = param.replace(/\D/g, "");
    setInput(chip);
    if (!checkMicrochip(chip).ok) return setResult({ state: "idle" });
    let live = true;
    setResult({ state: "loading" });
    getDoc(doc(db, paths.chipRegistry(chip)))
      .then((snap) => live && setResult(snap.exists() ? { state: "found", reg: snap.data() as ChipRegistryDoc } : { state: "missing" }))
      .catch(() => live && setResult({ state: "error" }));
    return () => {
      live = false;
    };
  }, [param]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (check?.ok) navigate(`/chip/${digits}`);
  }

  return (
    <div className="public min-h-dvh">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-8">
        <Link to="/" className="text-sm font-bold tracking-tight">
          WalkTogether
        </Link>
        <Prefs compact />
      </header>
      <main className="mx-auto max-w-xl px-4 pb-16 pt-8 sm:px-8">
        <span className="grid size-12 place-items-center rounded-2xl bg-moss text-leaf">
          <ScanSearch className="size-6" aria-hidden />
        </span>
        <h1 className="mt-5 text-[2rem] font-bold leading-tight tracking-[-0.04em]">{t("vax.chip.title")}</h1>
        <p className="mt-2 text-muted">{t("vax.chip.subtitle")}</p>

        <form onSubmit={submit} className="mt-7 space-y-2" noValidate>
          <label htmlFor="chip" className="block text-sm font-medium">
            {t("vax.chip.label")}
          </label>
          <div className="flex gap-2">
            <input
              id="chip"
              className="input font-mono text-lg tracking-wider"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              placeholder="348 000 000 000 000"
              value={input}
              aria-invalid={!!inputError}
              aria-describedby="chip-hint"
              onChange={(e) => setInput(e.target.value.replace(/[^\d ]/g, ""))}
            />
            <Button type="submit" disabled={!check?.ok}>
              {t("vax.chip.search")}
            </Button>
          </div>
          <p id="chip-hint" className={inputError ? "text-sm text-red-600" : "text-xs text-muted"}>
            {inputError ?? (check?.ok ? t(`vax.chip.origin.${check.origin}`) : `${digits.length}/15`)}
          </p>
        </form>

        <div className="mt-8" aria-live="polite">
          {result.state === "loading" && <Spinner />}
          {result.state === "found" && (
            <div className="card p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-leaf">
                <CircleCheck className="size-5" aria-hidden /> {t("vax.chip.found")}
              </p>
              <p className="mt-3 text-2xl font-bold tracking-tight">{result.reg.name}</p>
              <p className="mt-1 text-sm text-muted">{[t("vax.dog.speciesDog"), result.reg.breed].filter(Boolean).join(" · ")}</p>
              {result.reg.registeredAt && <p className="mt-3 text-xs text-muted">{t("vax.chip.registered", { date: fmt.date(result.reg.registeredAt.toDate().toISOString().slice(0, 10)) })}</p>}
            </div>
          )}
          {result.state === "missing" && (
            <div className="card flex gap-3 p-5 text-sm">
              <CircleHelp className="size-5 shrink-0 text-muted" aria-hidden />
              <p>{t("vax.chip.notFound")}</p>
            </div>
          )}
          {result.state === "error" && <p className="text-sm text-red-600">{t("common.error")}</p>}
        </div>

        <div className="mt-8 space-y-2 text-sm text-muted">
          <p className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {t("vax.chip.privacy")}
          </p>
          <p>
            <a href="https://www.petvetdata.hu" target="_blank" rel="noreferrer" className="font-medium text-leaf underline">
              {t("vax.chip.official")}
            </a>
          </p>
        </div>
      </main>
    </div>
  );
}
