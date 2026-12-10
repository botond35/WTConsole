/**
 * Product library for the health book: vaccines and antiparasitics a vet can
 * pick by typing a few letters instead of writing the whole name.
 *
 *   BUILTIN_MEDICINES                        – common dog products sold in the EU (below)
 *   businesses/{biz}/medicines/{id}          – a business's own products (what its shop stocks)
 *   businesses/{biz}/config/medicines        – built-in products the business hid ("not stocked")
 *
 * The built-in list is a starting point, not an authority: marketing
 * authorisations change, so each business can hide what it does not stock and
 * add what is missing. firestore.rules validates the same keys; change both.
 */

import { z } from "zod";
import { VACCINES, type TreatmentType, type Vaccine } from "./vaccinations.ts";

/** Treatments a product can be picked for (the others are free text). */
export const MEDICINE_TREATMENTS = ["deworming", "ectoparasite"] as const satisfies readonly TreatmentType[];
export type MedicineTreatment = (typeof MEDICINE_TREATMENTS)[number];

export const MEDICINE_KINDS = ["vaccine", "treatment"] as const;
export type MedicineKind = (typeof MEDICINE_KINDS)[number];

export const MEDICINE_FORMS = ["injection", "intranasal", "tablet", "chewable", "liquid", "spot_on", "collar", "spray"] as const;
export type MedicineForm = (typeof MEDICINE_FORMS)[number];

/** Longest repeat interval a product may suggest (Bravecto injection: 12). */
export const MAX_INTERVAL_MONTHS = 36;

export interface Medicine {
  id: string;
  name: string;
  manufacturer: string;
  kind: MedicineKind;
  /** Vaccines: the row it goes in on the book ("" for treatments). */
  vaccine: Vaccine | "";
  /** Treatments: which forms it fits ([] for vaccines). An endectocide fits both. */
  treatments: MedicineTreatment[];
  form: MedicineForm;
  /** Active substances, for search and for the vet's eye. */
  ingredients: string;
  /** Label repeat interval in months, used for "next due"; 0 = use the default. */
  intervalMonths: number;
  notes: string;
}

export type MedicineSource = "builtin" | "custom";
export type LibraryMedicine = Medicine & { source: MedicineSource };

/* ── Built-in catalog ────────────────────────────────────────────────── */

type Row = [name: string, manufacturer: string, form: MedicineForm, ingredients: string, extra?: { interval?: number; notes?: string }];

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const vaccines = (vaccine: Vaccine, rows: Row[]): Medicine[] =>
  rows.map(([name, manufacturer, form, ingredients, x]) => ({
    id: slug(name),
    name,
    manufacturer,
    kind: "vaccine",
    vaccine,
    treatments: [],
    form,
    ingredients,
    intervalMonths: 0,
    notes: x?.notes ?? "",
  }));

const treatments = (types: MedicineTreatment[], rows: Row[]): Medicine[] =>
  rows.map(([name, manufacturer, form, ingredients, x]) => ({
    id: slug(name),
    name,
    manufacturer,
    kind: "treatment",
    vaccine: "",
    treatments: types,
    form,
    ingredients,
    intervalMonths: x?.interval ?? 0,
    notes: x?.notes ?? "",
  }));

const MSD = "MSD Animal Health";
const BI = "Boehringer Ingelheim";
const RABIES_COMBO = "Veszettség-komponenst tartalmaz: veszettség elleni oltásként rögzítendő, hologrammal.";

/**
 * Common dog products, grouped by the row they go in. Intervals are the label
 * durations against fleas/ticks; worming defaults to the book's 3 months.
 */
export const BUILTIN_MEDICINES: readonly Medicine[] = [
  ...vaccines("rabies", [
    ["Nobivac Rabies", MSD, "injection", "inaktivált veszettségvírus"],
    ["Rabisin", BI, "injection", "inaktivált veszettségvírus"],
    ["Versiguard Rabies", "Zoetis", "injection", "inaktivált veszettségvírus"],
    ["Biocan R", "Bioveta", "injection", "inaktivált veszettségvírus"],
    ["Biocan Novel R", "Bioveta", "injection", "inaktivált veszettségvírus"],
    ["Rabigen Mono", "Virbac", "injection", "inaktivált veszettségvírus"],
    // Combinations with a rabies part go in the rabies row (the legal one).
    ["Nobivac RL", MSD, "injection", "veszettség, Leptospira", { notes: RABIES_COMBO }],
    ["Versican Plus DHPPi/L4R", "Zoetis", "injection", "CDV, CAV, CPV, CPiV, Leptospira (4), veszettség", { notes: RABIES_COMBO }],
    ["Biocan Novel DHPPi/L4R", "Bioveta", "injection", "CDV, CAV, CPV, CPiV, Leptospira (4), veszettség", { notes: RABIES_COMBO }],
  ]),
  ...vaccines("dhppi", [
    ["Nobivac DHPPi", MSD, "injection", "szopornyica (CDV), hepatitisz (CAV-2), parvo (CPV), parainfluenza (CPiV)"],
    ["Nobivac DHP", MSD, "injection", "szopornyica (CDV), hepatitisz (CAV-2), parvo (CPV)"],
    ["Versican Plus DHPPi", "Zoetis", "injection", "CDV, CAV-1/2, CPV, CPiV"],
    ["Canigen DHPPi", "Virbac", "injection", "CDV, CAV-2, CPV, CPiV"],
    ["Biocan DHPPi", "Bioveta", "injection", "CDV, CAV-2, CPV, CPiV"],
    ["Vanguard Plus 5", "Zoetis", "injection", "CDV, CAV-1/2, CPV, CPiV"],
  ]),
  ...vaccines("combined", [
    ["Versican Plus DHPPi/L4", "Zoetis", "injection", "CDV, CAV-1/2, CPV, CPiV, Leptospira (4)"],
    ["Biocan Novel DHPPi/L4", "Bioveta", "injection", "CDV, CAV-2, CPV, CPiV, Leptospira (4)"],
    ["Canigen DHPPi/L", "Virbac", "injection", "CDV, CAV-2, CPV, CPiV, Leptospira"],
    ["Eurican DAPPi-Lmulti", BI, "injection", "CDV, CAV-2, CPV, CPiV, Leptospira (3)"],
    ["Eurican DAP-Lmulti", BI, "injection", "CDV, CAV-2, CPV, Leptospira (3)"],
    ["Vanguard 7", "Zoetis", "injection", "CDV, CAV-1/2, CPV, CPiV, Leptospira (2)"],
    ["Nobivac Puppy DP", MSD, "injection", "szopornyica (CDV), parvo (CPV)", { notes: "Kölyökkutyák első oltása, 6 hetes kortól." }],
    ["Biocan Novel Puppy", "Bioveta", "injection", "CDV, CPV", { notes: "Kölyökkutyák első oltása." }],
  ]),
  ...vaccines("parvo", [["Nobivac Parvo-C", MSD, "injection", "parvovírus (CPV)"]]),
  ...vaccines("lepto", [
    ["Nobivac L4", MSD, "injection", "Leptospira (4 szerocsoport)"],
    ["Versican Plus L4", "Zoetis", "injection", "Leptospira (4 szerocsoport)"],
    ["Eurican Lmulti", BI, "injection", "Leptospira (3 szerocsoport)"],
    ["Canigen L4", "Virbac", "injection", "Leptospira (4 szerocsoport)"],
  ]),
  ...vaccines("kennel_cough", [
    ["Nobivac KC", MSD, "intranasal", "Bordetella bronchiseptica, parainfluenza (CPiV)"],
    ["Versican Plus Bb Oral", "Zoetis", "liquid", "Bordetella bronchiseptica"],
    ["Pneumodog", BI, "injection", "Bordetella bronchiseptica, parainfluenza (CPiV)"],
  ]),
  ...vaccines("lyme", [
    ["Merilym 3", BI, "injection", "Borrelia burgdorferi s.l. (3 faj)"],
    ["Virbagen Canis B", "Virbac", "injection", "Borrelia burgdorferi s.l."],
    ["Biocan B", "Bioveta", "injection", "Borrelia"],
  ]),
  ...vaccines("other", [
    ["CaniLeish", "Virbac", "injection", "Leishmania infantum", { notes: "Leishmaniózis ellen, mediterrán utazás előtt." }],
    ["LetiFend", "LETI Pharma", "injection", "Leishmania (rekombináns Q fehérje)", { notes: "Leishmaniózis ellen." }],
    ["Eurican Herpes 205", BI, "injection", "kutya herpeszvírus (CHV)", { notes: "Vemhes szukák oltása." }],
  ]),

  ...treatments(["deworming"], [
    ["Drontal Plus", "Vetoquinol", "tablet", "prazikvantel, pirantel-embonát, febantel"],
    ["Drontal Plus XL", "Vetoquinol", "tablet", "prazikvantel, pirantel-embonát, febantel", { notes: "Nagytestű kutyáknak (35 kg)." }],
    ["Drontal Dog Tasty Bone", "Vetoquinol", "chewable", "prazikvantel, pirantel-embonát, febantel"],
    ["Drontal Junior", "Vetoquinol", "liquid", "pirantel-embonát, febantel", { notes: "Szuszpenzió kölyökkutyáknak." }],
    ["Dehinel Plus", "KRKA", "tablet", "prazikvantel, pirantel-embonát, febantel"],
    ["Dehinel Plus XL", "KRKA", "tablet", "prazikvantel, pirantel-embonát, febantel"],
    ["Cestal Plus", "Ceva", "chewable", "prazikvantel, pirantel-embonát, febantel"],
    ["Caniquantel Plus", "Euracon", "tablet", "prazikvantel, fenbendazol"],
    ["Dogverm Plus", "", "tablet", "prazikvantel, pirantel-embonát, fenbendazol"],
    ["Milbemax", "Elanco", "chewable", "milbemicin-oxim, prazikvantel"],
    ["Milpro", "Virbac", "tablet", "milbemicin-oxim, prazikvantel"],
    ["Milbactor", "KRKA", "tablet", "milbemicin-oxim, prazikvantel"],
    ["Panacur", MSD, "tablet", "fenbendazol"],
    ["Procox", "Elanco", "liquid", "emodepszid, toltrazuril", { notes: "Kölyökkutyáknak, coccidiosis ellen is." }],
  ]),
  ...treatments(["deworming", "ectoparasite"], [
    ["NexGard Spectra", BI, "chewable", "afoxolaner, milbemicin-oxim", { interval: 1 }],
    ["Simparica Trio", "Zoetis", "chewable", "szarolaner, moxidektin, pirantel", { interval: 1 }],
    ["Credelio Plus", "Elanco", "chewable", "lotilaner, milbemicin-oxim", { interval: 1 }],
    ["Advocate", "Elanco", "spot_on", "imidakloprid, moxidektin", { interval: 1 }],
    ["Prinovox", "Virbac", "spot_on", "imidakloprid, moxidektin", { interval: 1 }],
  ]),
  ...treatments(["ectoparasite"], [
    ["Bravecto", MSD, "chewable", "fluralaner", { interval: 3, notes: "12 hét bolha és kullancs ellen." }],
    ["Bravecto Spot-on", MSD, "spot_on", "fluralaner", { interval: 3 }],
    ["Bravecto injekció", MSD, "injection", "fluralaner", { interval: 12, notes: "Állatorvos adja be; 12 hónap." }],
    ["NexGard", BI, "chewable", "afoxolaner", { interval: 1 }],
    ["Frontpro", BI, "chewable", "afoxolaner", { interval: 1 }],
    ["Simparica", "Zoetis", "chewable", "szarolaner", { interval: 1, notes: "35 napig hat." }],
    ["Credelio", "Elanco", "chewable", "lotilaner", { interval: 1 }],
    ["Frontline Spot On", BI, "spot_on", "fipronil", { interval: 1 }],
    ["Frontline Combo", BI, "spot_on", "fipronil, (S)-metoprén", { interval: 1 }],
    ["Frontline Tri-Act", BI, "spot_on", "fipronil, permetrin", { interval: 1, notes: "Macskára mérgező (permetrin)." }],
    ["Fypryst", "KRKA", "spot_on", "fipronil", { interval: 1 }],
    ["Fypryst Combo", "KRKA", "spot_on", "fipronil, (S)-metoprén", { interval: 1 }],
    ["Effipro", "Virbac", "spot_on", "fipronil", { interval: 1 }],
    ["Effitix", "Virbac", "spot_on", "fipronil, permetrin", { interval: 1, notes: "Macskára mérgező (permetrin)." }],
    ["Advantix", "Elanco", "spot_on", "imidakloprid, permetrin", { interval: 1, notes: "Macskára mérgező (permetrin)." }],
    ["Advantage", "Elanco", "spot_on", "imidakloprid", { interval: 1 }],
    ["Vectra 3D", "Ceva", "spot_on", "dinotefurán, piriproxifen, permetrin", { interval: 1, notes: "Macskára mérgező (permetrin)." }],
    ["Seresto nyakörv", "Elanco", "collar", "imidakloprid, flumetrin", { interval: 8 }],
    ["Scalibor nyakörv", MSD, "collar", "deltametrin", { interval: 6, notes: "Lepkeszúnyog (Leishmania) ellen is." }],
  ]),
];

/* ── Custom products (businesses/{biz}/medicines/{id}) ───────────────── */

const trimmed = (max: number) => z.string().trim().max(max);

export const medicineInputSchema = z
  .object({
    name: z.string().trim().min(1, "required").max(100),
    manufacturer: trimmed(100),
    kind: z.enum(MEDICINE_KINDS),
    vaccine: z.union([z.literal(""), z.enum(VACCINES)]),
    treatments: z.array(z.enum(MEDICINE_TREATMENTS)).max(MEDICINE_TREATMENTS.length),
    form: z.enum(MEDICINE_FORMS),
    ingredients: trimmed(200),
    intervalMonths: z.number().int().min(0).max(MAX_INTERVAL_MONTHS),
    notes: trimmed(300),
  })
  .transform((m) => ({
    ...m,
    // keep only what the kind uses, so the stored doc is always consistent
    vaccine: m.kind === "vaccine" ? m.vaccine : ("" as const),
    treatments: m.kind === "treatment" ? [...new Set(m.treatments)] : [],
    intervalMonths: m.kind === "treatment" ? m.intervalMonths : 0,
  }))
  .superRefine((m, ctx) => {
    if (m.kind === "vaccine" && !m.vaccine) ctx.addIssue({ code: "custom", message: "required", path: ["vaccine"] });
    if (m.kind === "treatment" && !m.treatments.length) ctx.addIssue({ code: "custom", message: "required", path: ["treatments"] });
  });
export type MedicineInput = z.output<typeof medicineInputSchema>;

export interface MedicineDoc extends MedicineInput {
  createdBy: string;
  createdAt: unknown;
  updatedBy: string;
  updatedAt: unknown;
}

/** businesses/{biz}/config/medicines */
export interface MedicineConfigDoc {
  /** Ids of built-in products the business does not stock. */
  hiddenBuiltins: string[];
}
export const MAX_HIDDEN_BUILTINS = 500;

/* ── Library & search ────────────────────────────────────────────────── */

/** Built-ins minus the hidden ones, plus the business's own (own first). */
export function buildLibrary(custom: (MedicineInput & { id: string })[], hiddenBuiltins: readonly string[] = []): LibraryMedicine[] {
  const hidden = new Set(hiddenBuiltins);
  return [
    ...custom.map((m) => ({ ...m, source: "custom" as const })),
    ...BUILTIN_MEDICINES.filter((m) => !hidden.has(m.id)).map((m) => ({ ...m, source: "builtin" as const })),
  ];
}

/** Lowercase, no accents, single spaces: "Szopornyica  (CDV)" → "szopornyica (cdv)". */
export function foldText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export type MedicineFilter = { kind: "vaccine" } | { kind: "treatment"; treatment: TreatmentType } | null;

export function matchesFilter(m: Medicine, f: MedicineFilter): boolean {
  if (!f) return true;
  if (f.kind === "vaccine") return m.kind === "vaccine";
  return m.kind === "treatment" && (m.treatments as readonly string[]).includes(f.treatment);
}

/**
 * Products for what was typed: every word must appear in the name,
 * manufacturer or ingredients (accents ignored). Names that start with the
 * text come first, then own products, then the rest alphabetically.
 */
export function searchMedicines<M extends LibraryMedicine>(items: readonly M[], text: string, filter: MedicineFilter = null, limit = 8): M[] {
  const q = foldText(text);
  const words = q.split(" ").filter(Boolean);
  const scored: { m: M; score: number; name: string }[] = [];
  for (const m of items) {
    if (!matchesFilter(m, filter)) continue;
    const name = foldText(m.name);
    const hay = `${name} ${foldText(m.manufacturer)} ${foldText(m.ingredients)}`;
    if (!words.every((w) => hay.includes(w))) continue;
    let score = 0;
    if (q && name === q) score += 100;
    else if (q && name.startsWith(q)) score += 50;
    else if (words.length && words.every((w) => name.includes(w))) score += 20;
    if (m.source === "custom") score += 10;
    scored.push({ m, score, name });
  }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.slice(0, limit).map((s) => s.m);
}

/** The library entry with exactly this name (accents and case ignored). */
export function findMedicine<M extends Medicine>(items: readonly M[], name: string): M | undefined {
  const q = foldText(name);
  return q ? items.find((m) => foldText(m.name) === q) : undefined;
}
