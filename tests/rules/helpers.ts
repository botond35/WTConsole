import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import type { Firestore } from "firebase/firestore";
import { createBusiness, type OnboardingInput } from "@wt/data";
import { addDays, todayIn } from "@wt/shared";

export const PROJECT_ID = "demo-wtconsole";

export async function setupEnv(): Promise<RulesTestEnvironment> {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
  return initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host,
      port: Number(port),
      rules: readFileSync(fileURLToPath(new URL("../../firestore.rules", import.meta.url)), "utf8"),
    },
  });
}

/** Firestore for a signed-in user (modular API accepts the compat instance). */
export function dbAs(env: RulesTestEnvironment, uid: string, email = `${uid}@example.com`): Firestore {
  return env.authenticatedContext(uid, { email }).firestore() as unknown as Firestore;
}

export function dbAnon(env: RulesTestEnvironment, uid = `anon-${Math.random().toString(36).slice(2)}`): Firestore {
  // Anonymous auth users are signed in without an email.
  return env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore;
}

export function dbNoAuth(env: RulesTestEnvironment): Firestore {
  return env.unauthenticatedContext().firestore() as unknown as Firestore;
}

export function onboarding(overrides: Partial<OnboardingInput> = {}): OnboardingInput {
  return {
    name: "Bodri Sétáltató",
    type: "walker",
    contactEmail: "bodri@example.com",
    contactPhone: "+36 30 123 4567",
    address: { street: "Fő utca 1.", city: "Budapest", zip: "1011", country: "HU" },
    slug: `bodri-${Math.random().toString(36).slice(2, 8)}`,
    publish: true,
    locale: "hu",
    slotStepMin: 30,
    // Every day 08–17 so tests never depend on the weekday they run on.
    openingHours: Object.fromEntries(
      ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [{ start: "08:00", end: "17:00" }]]),
    ) as OnboardingInput["openingHours"],
    services: [
      { name: "Séta 30 perc", category: "walking", priceAmount: 3000, durationMin: 30 },
      { name: "Séta 90 perc", category: "walking", priceAmount: 7000, durationMin: 90 },
    ],
    ...overrides,
  };
}

export async function makeBusiness(env: RulesTestEnvironment, ownerUid: string, overrides: Partial<OnboardingInput> = {}) {
  const input = onboarding(overrides);
  const db = dbAs(env, ownerUid);
  const bizId = await createBusiness(db, { uid: ownerUid, displayName: "Owner " + ownerUid, email: `${ownerUid}@example.com` }, input);
  return { bizId, input, db };
}

/** A date a few days ahead (always bookable, within horizon). */
export function futureDate(days = 3): string {
  return addDays(todayIn("Europe/Budapest"), days);
}
