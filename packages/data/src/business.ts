import {
  arrayUnion,
  collection,
  doc,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import {
  BUSINESS_TYPE_CONFIG,
  DEFAULT_CURRENCY,
  DEFAULT_LOCALE,
  DEFAULT_OPENING_HOURS,
  DEFAULT_TIMEZONE,
  modulesFor,
  paths,
  type AppLocale,
  type BusinessInput,
  type OpeningHours,
  type PageBlock,
  type ServiceCategory,
} from "@wt/shared";

export interface OnboardingUser {
  uid: string;
  displayName: string;
  email: string;
}

export interface OnboardingService {
  name: string;
  description?: string;
  category: ServiceCategory;
  priceAmount: number;
  durationMin: number;
  bufferMin?: number;
}

export interface OnboardingInput extends BusinessInput {
  slug: string;
  publish: boolean;
  locale: AppLocale;
  services: OnboardingService[];
  openingHours?: OpeningHours;
  slotStepMin?: 15 | 30 | 60;
}

const MEMBER_COLORS = ["#2F6FE4", "#2F9E52", "#D8493D", "#C98A12", "#7C5CFC", "#D6499E", "#10A398", "#E8590C"];
export const memberColor = (i: number) => MEMBER_COLORS[i % MEMBER_COLORS.length]!;

/** Default public page content for a business type, in the owner's language. */
export function defaultPageBlocks(input: Pick<OnboardingInput, "name" | "type" | "locale">): PageBlock[] {
  const hu = input.locale === "hu";
  const layout = BUSINESS_TYPE_CONFIG[input.type].pageLayout;
  return layout.map((type): PageBlock => {
    switch (type) {
      case "hero":
        return {
          type,
          title: input.name,
          subtitle: hu ? "Foglalj időpontot online, pár kattintással." : "Book online in a few clicks.",
          imageUrl: "",
          ctaLabel: hu ? "Időpontfoglalás" : "Book now",
        };
      case "about":
        return { type, title: hu ? "Rólunk" : "About us", body: "" };
      case "services":
        return { type, title: hu ? "Szolgáltatások" : "Services" };
      case "booking":
        return { type, title: hu ? "Foglalás" : "Book an appointment" };
      case "gallery":
        return { type, title: hu ? "Galéria" : "Gallery", images: [] };
      case "team":
        return { type, title: hu ? "Csapatunk" : "Our team", people: [] };
      case "adoption":
        return { type, title: hu ? "Örökbefogadható kutyák" : "Dogs for adoption" };
      case "contact":
        return { type, title: hu ? "Elérhetőség" : "Contact", showMap: true };
    }
  });
}

/**
 * Onboarding in ONE atomic batch: business + owner membership + public
 * booking settings + starter services + public page + user profile link.
 * firestore.rules accepts this only as a whole (creatingBiz()).
 */
export async function createBusiness(db: Firestore, user: OnboardingUser, input: OnboardingInput): Promise<string> {
  const bizRef = doc(collection(db, "businesses"));
  const bizId = bizRef.id;
  const now = serverTimestamp();
  const cfg = BUSINESS_TYPE_CONFIG[input.type];
  const batch = writeBatch(db);

  batch.set(bizRef, {
    name: input.name,
    type: input.type,
    ownerUid: user.uid,
    mode: "solo",
    slug: input.slug,
    contact: { email: input.contactEmail, phone: input.contactPhone, address: input.address },
    settings: { locale: DEFAULT_LOCALE, currency: DEFAULT_CURRENCY, timeZone: DEFAULT_TIMEZONE },
    modules: modulesFor(input.type),
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, paths.member(bizId, user.uid)), {
    displayName: user.displayName || input.name,
    email: user.email,
    roleId: "owner",
    status: "active",
    color: memberColor(0),
    joinedAt: now,
    inviteToken: null,
  });

  batch.set(doc(db, paths.bookingSettings(bizId)), {
    bizId,
    businessName: input.name,
    acceptingBookings: true,
    slotStepMin: input.slotStepMin ?? 30,
    leadMinutes: 120,
    horizonDays: 90,
    openingHours: input.openingHours ?? DEFAULT_OPENING_HOURS,
    notifyEmail: input.contactEmail,
    staffUids: [user.uid],
    defaultStaffUid: user.uid,
    timeZone: DEFAULT_TIMEZONE,
    locale: input.locale,
    currency: DEFAULT_CURRENCY,
  });

  input.services.forEach((s, i) => {
    batch.set(doc(collection(db, paths.services(bizId))), {
      name: s.name,
      description: s.description ?? "",
      category: s.category,
      priceAmount: s.priceAmount,
      currency: DEFAULT_CURRENCY,
      durationMin: s.durationMin,
      bufferMin: s.bufferMin ?? 0,
      active: true,
      publicVisible: true,
      sort: i,
      createdAt: now,
      updatedAt: now,
    });
  });

  batch.set(doc(db, paths.page(input.slug)), {
    bizId,
    published: input.publish,
    businessName: input.name,
    businessType: input.type,
    theme: { accent: "#2F7254", font: "sans" }, // one design for every business type
    blocks: defaultPageBlocks(input),
    contact: {
      email: input.contactEmail,
      phone: input.contactPhone,
      address: [input.address.zip, input.address.city, input.address.street].filter(Boolean).join(" "),
    },
    seo: { title: input.name, description: "" },
    updatedAt: now,
    updatedBy: user.uid,
  });

  batch.set(
    doc(db, paths.user(user.uid)),
    { displayName: user.displayName, email: user.email, locale: input.locale, businessIds: arrayUnion(bizId), lastBusinessId: bizId },
    { merge: true },
  );

  await batch.commit();
  return bizId;
}
