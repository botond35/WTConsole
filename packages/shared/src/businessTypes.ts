/**
 * Business types decide which modules are switched on, what things are
 * called ("Clients" vs "Patients" vs "Guests"), the page template and the
 * starter services offered during onboarding.
 *
 * Labels are i18n keys (resolved in the web app). Starter service names are
 * given per language because they become real data in the owner's language.
 */

import type { Section } from "./permissions.ts";

export const BUSINESS_TYPES = ["walker", "vet", "groomer", "trainer", "sitter", "kennel", "shelter", "other"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const SERVICE_CATEGORIES = [
  "walking", "checkup", "vaccination", "dental", "surgery", "grooming",
  "training", "boarding", "sitting", "daycare", "adoption", "other",
] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

/** Modules map 1:1 to console sections that can be switched off per business. */
export type ModuleId = Extract<
  Section,
  "bookings" | "clients" | "dogs" | "vaccinations" | "services" | "invoices" | "analytics" | "schedule" | "leave" | "page" | "shelter"
>;
export type Modules = Record<ModuleId, boolean>;

export type BookingMode = "slots" | "nights";

export interface StarterService {
  name: { hu: string; en: string };
  category: ServiceCategory;
  durationMin: number;
  priceAmount: number; // HUF
}

export interface BusinessTypeConfig {
  id: BusinessType;
  icon: string; // Material Symbols name
  bookingMode: BookingMode;
  modules: Modules;
  /** i18n key suffixes: t(`terms.${terms.client}`) */
  terms: { client: string; clients: string; booking: string; bookings: string; service: string; services: string };
  /** Block order of the public page template. */
  pageLayout: TemplateBlockType[];
  starterServices: StarterService[];
}

/** Blocks a business-type template may start with (every block type is PageBlockType in schemas.ts). */
export type TemplateBlockType = "hero" | "about" | "services" | "booking" | "gallery" | "team" | "adoption" | "contact";

const base: Modules = {
  bookings: true,
  clients: true,
  dogs: true,
  vaccinations: false,
  services: true,
  invoices: true,
  analytics: true,
  schedule: false,
  leave: false,
  page: true,
  shelter: false,
};

const defaultTerms = {
  client: "client",
  clients: "clients",
  booking: "booking",
  bookings: "bookings",
  service: "service",
  services: "services",
};

export const BUSINESS_TYPE_CONFIG: Record<BusinessType, BusinessTypeConfig> = {
  walker: {
    id: "walker",
    icon: "pets",
    bookingMode: "slots",
    modules: base,
    terms: { ...defaultTerms, booking: "walk", bookings: "walks" },
    pageLayout: ["hero", "services", "booking", "gallery", "about", "contact"],
    starterServices: [
      { name: { hu: "Egyéni séta (30 perc)", en: "Solo walk (30 min)" }, category: "walking", durationMin: 30, priceAmount: 3000 },
      { name: { hu: "Egyéni séta (60 perc)", en: "Solo walk (60 min)" }, category: "walking", durationMin: 60, priceAmount: 5000 },
      { name: { hu: "Csoportos séta", en: "Group walk" }, category: "walking", durationMin: 60, priceAmount: 3500 },
    ],
  },
  vet: {
    id: "vet",
    icon: "stethoscope",
    bookingMode: "slots",
    modules: { ...base, vaccinations: true },
    terms: { ...defaultTerms, client: "patientOwner", clients: "patientOwners", booking: "appointment", bookings: "appointments" },
    pageLayout: ["hero", "services", "booking", "team", "about", "contact"],
    starterServices: [
      { name: { hu: "Általános vizsgálat", en: "General check-up" }, category: "checkup", durationMin: 30, priceAmount: 12000 },
      { name: { hu: "Védőoltás", en: "Vaccination" }, category: "vaccination", durationMin: 15, priceAmount: 9000 },
      { name: { hu: "Fogkő-eltávolítás", en: "Dental cleaning" }, category: "dental", durationMin: 60, priceAmount: 35000 },
    ],
  },
  groomer: {
    id: "groomer",
    icon: "content_cut",
    bookingMode: "slots",
    modules: base,
    terms: { ...defaultTerms, booking: "appointment", bookings: "appointments" },
    pageLayout: ["hero", "gallery", "services", "booking", "about", "contact"],
    starterServices: [
      { name: { hu: "Fürdetés és szárítás", en: "Bath & dry" }, category: "grooming", durationMin: 60, priceAmount: 8000 },
      { name: { hu: "Teljes kozmetika", en: "Full groom" }, category: "grooming", durationMin: 120, priceAmount: 15000 },
      { name: { hu: "Karomvágás", en: "Nail trim" }, category: "grooming", durationMin: 15, priceAmount: 2500 },
    ],
  },
  trainer: {
    id: "trainer",
    icon: "school",
    bookingMode: "slots",
    modules: base,
    terms: { ...defaultTerms, booking: "session", bookings: "sessions" },
    pageLayout: ["hero", "services", "booking", "about", "gallery", "contact"],
    starterServices: [
      { name: { hu: "Kölyökiskola", en: "Puppy class" }, category: "training", durationMin: 60, priceAmount: 6000 },
      { name: { hu: "Egyéni foglalkozás", en: "Private session" }, category: "training", durationMin: 60, priceAmount: 12000 },
      { name: { hu: "Viselkedési konzultáció", en: "Behaviour consultation" }, category: "training", durationMin: 90, priceAmount: 18000 },
    ],
  },
  sitter: {
    id: "sitter",
    icon: "home_health",
    bookingMode: "slots",
    modules: base,
    terms: { ...defaultTerms, booking: "visit", bookings: "visits" },
    pageLayout: ["hero", "services", "booking", "about", "gallery", "contact"],
    starterServices: [
      { name: { hu: "Otthoni látogatás", en: "Home visit" }, category: "sitting", durationMin: 30, priceAmount: 4000 },
      { name: { hu: "Nappali felügyelet", en: "Day care" }, category: "daycare", durationMin: 240, priceAmount: 9000 },
    ],
  },
  kennel: {
    id: "kennel",
    icon: "cottage",
    bookingMode: "nights",
    modules: base,
    terms: { ...defaultTerms, client: "guestOwner", clients: "guestOwners", booking: "stay", bookings: "stays" },
    pageLayout: ["hero", "gallery", "services", "booking", "about", "contact"],
    starterServices: [
      { name: { hu: "Éjszakai panzió", en: "Overnight stay" }, category: "boarding", durationMin: 1440, priceAmount: 7000 },
    ],
  },
  shelter: {
    id: "shelter",
    icon: "volunteer_activism",
    bookingMode: "slots",
    modules: { ...base, invoices: false, shelter: true, vaccinations: true, schedule: true },
    terms: { ...defaultTerms, client: "adopter", clients: "adopters", booking: "visit", bookings: "visits" },
    pageLayout: ["hero", "adoption", "about", "booking", "gallery", "contact"],
    starterServices: [
      { name: { hu: "Ismerkedő látogatás", en: "Meet-and-greet visit" }, category: "adoption", durationMin: 60, priceAmount: 0 },
    ],
  },
  other: {
    id: "other",
    icon: "storefront",
    bookingMode: "slots",
    modules: base,
    terms: defaultTerms,
    pageLayout: ["hero", "services", "booking", "about", "gallery", "contact"],
    starterServices: [],
  },
};

export function modulesFor(type: BusinessType, overrides: Partial<Modules> = {}): Modules {
  return { ...BUSINESS_TYPE_CONFIG[type].modules, ...overrides };
}
