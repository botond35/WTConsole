/**
 * Shelter: dogs in care, public adoption listings and adoption applications.
 *
 *   businesses/{biz}/dogs/{id}.shelter            – intake and care details (members only)
 *   businesses/{biz}/adoptions/{dogId}             – PUBLIC listing, exists only while the dog is shown
 *   businesses/{biz}/adoptionApplications/{id}     – a visitor's application (members read)
 *
 * A dog's journey: intake (status in_care, clientId null) → listed (adoptable,
 * listing exists) → adopted (clientId = adopter, ownerChanges entry, listing
 * removed). firestore.rules validates the same keys; change both together.
 */

import { z } from "zod";
import { daysBetween, isIsoDate } from "./format.ts";
import { phoneSchema } from "./schemas.ts";
import type { VaxStatus } from "./vaccinations.ts";

const trimmed = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1, "required").max(max);
const isoDate = z.string().refine(isIsoDate, "invalid_date");
const phone = phoneSchema;
const email = z.email("invalid_email").max(200);

/* ── Intake & care ───────────────────────────────────────────────────── */

export const INTAKE_TYPES = ["stray", "surrender", "transfer", "confiscated", "born", "other"] as const;
export type IntakeType = (typeof INTAKE_TYPES)[number];

export const DOG_SIZES = ["small", "medium", "large", "xlarge"] as const;
export type DogSize = (typeof DOG_SIZES)[number];

/** Gets on with… yes / no / not known yet. */
export const TRISTATE = ["yes", "no", "unknown"] as const;
export type Tristate = (typeof TRISTATE)[number];
export const GOOD_WITH = ["kids", "dogs", "cats"] as const;
export type GoodWith = Record<(typeof GOOD_WITH)[number], Tristate>;

export const MAX_ADOPTION_PHOTOS = 8;

export const shelterInfoSchema = z.object({
  intakeDate: isoDate,
  intakeType: z.enum(INTAKE_TYPES),
  /** Where the dog was found or who brought it. */
  foundAt: trimmed(200),
  /** Kennel / run number in the shelter. */
  kennel: trimmed(40),
  size: z.union([z.literal(""), z.enum(DOG_SIZES)]),
  goodWith: z.object({ kids: z.enum(TRISTATE), dogs: z.enum(TRISTATE), cats: z.enum(TRISTATE) }),
  /** Shown on the public listing. */
  description: trimmed(2000),
  /** Members only: behaviour, health, history. */
  internalNotes: trimmed(2000),
  photos: z.array(z.string().url().max(1000)).max(MAX_ADOPTION_PHOTOS),
  /** Örökbefogadási díj in the business currency (0 = none). */
  adoptionFee: z.int().min(0).max(10_000_000),
});
export type ShelterInfo = z.output<typeof shelterInfoSchema>;

export const blankShelterInfo = (today: string): ShelterInfo => ({
  intakeDate: today,
  intakeType: "stray",
  foundAt: "",
  kennel: "",
  size: "",
  goodWith: { kids: "unknown", dogs: "unknown", cats: "unknown" },
  description: "",
  internalNotes: "",
  photos: [],
  adoptionFee: 0,
});

/** Statuses of a dog the shelter is looking after (not yet adopted). */
export const IN_CARE_STATUS = ["in_care", "adoptable"] as const;

/* ── Public listing: businesses/{biz}/adoptions/{dogId} ──────────────── */

export const LISTING_STATUS = ["available", "reserved"] as const;
export type ListingStatus = (typeof LISTING_STATUS)[number];

/** Only what a visitor may see; built from the dog by toListing(). */
export interface AdoptionListingDoc {
  dogId: string;
  name: string;
  sex: "male" | "female" | "unknown";
  birthDate: string;
  breed: string;
  color: string;
  size: DogSize | "";
  goodWith: GoodWith;
  description: string;
  photos: string[];
  neutered: boolean;
  chipped: boolean;
  /** Rabies vaccination state when the listing was last saved. */
  rabies: VaxStatus;
  adoptionFee: number;
  currency: string;
  status: ListingStatus;
  intakeDate: string;
  updatedBy: string;
  updatedAt: unknown;
}

export function toListing(
  dog: { id: string; name: string; sex: string; birthDate: string; breed: string; color: string; neutered: boolean; microchip: string },
  info: ShelterInfo,
  extra: { rabies: VaxStatus; currency: string; status: ListingStatus },
): Omit<AdoptionListingDoc, "updatedBy" | "updatedAt"> {
  return {
    dogId: dog.id,
    name: dog.name,
    sex: dog.sex === "male" || dog.sex === "female" ? dog.sex : "unknown",
    birthDate: dog.birthDate,
    breed: dog.breed,
    color: dog.color,
    size: info.size,
    goodWith: info.goodWith,
    description: info.description,
    photos: info.photos,
    neutered: dog.neutered,
    chipped: !!dog.microchip,
    rabies: extra.rabies,
    adoptionFee: info.adoptionFee,
    currency: extra.currency,
    status: extra.status,
    intakeDate: info.intakeDate,
  };
}

/* ── Applications: businesses/{biz}/adoptionApplications/{id} ────────── */

export const HOME_TYPES = ["house_garden", "house", "flat", "other"] as const;
export type HomeType = (typeof HOME_TYPES)[number];

export const APPLICATION_STATUS = ["new", "contacted", "meeting", "approved", "rejected", "withdrawn"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUS)[number];
/** Still being handled (counted in the nav badge: only "new"). */
export const OPEN_APPLICATION_STATUS = ["new", "contacted", "meeting"] as const;

/** What the visitor fills in on the public page. */
export const adoptionApplicationInputSchema = z.object({
  dogId: z.string().min(1),
  name: required(100),
  email,
  phone,
  city: required(80),
  home: z.enum(HOME_TYPES),
  /** Other pets at home. */
  otherPets: trimmed(300),
  /** Who lives in the household (children's ages…). */
  household: trimmed(300),
  experience: trimmed(1000),
  message: trimmed(2000),
  consent: z.literal(true),
});
export type AdoptionApplicationInput = z.output<typeof adoptionApplicationInputSchema>;

export interface AdoptionApplicationDoc extends AdoptionApplicationInput {
  dogName: string;
  locale: "hu" | "en";
  status: ApplicationStatus;
  internalNotes: string;
  /** The adopter's client record, once the adoption is completed. */
  clientId: string | null;
  createdBy: string;
  createdAt: unknown;
  decidedBy: string | null;
  decidedAt: unknown | null;
  updatedAt: unknown;
}

/** Whole days the dog has been in the shelter. */
export function daysInCare(intakeDate: string, today: string): number {
  return isIsoDate(intakeDate) && isIsoDate(today) ? Math.max(0, daysBetween(intakeDate, today)) : 0;
}
