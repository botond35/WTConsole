import { lazy, StrictMode, Suspense, useEffect, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import "./i18n/index.ts";
import "./styles.css";
import { AuthProvider } from "./auth/AuthProvider.tsx";
import { BusinessProvider } from "./auth/BusinessProvider.tsx";
import { RequireBusiness, RequireSection, RequireUser } from "./auth/guards.tsx";
import { Landing } from "./routes/Landing.tsx";
import { NotFound } from "./routes/NotFound.tsx";
import { BusinessPage } from "./routes/public/BusinessPage.tsx";
import { Spinner } from "./ui/index.tsx";
import type { Section } from "@wt/shared";

/** Every lazy page's loader, so the console can fetch them all ahead of time. */
const loaders: (() => Promise<unknown>)[] = [];

/** Lazy-load a named export, so visitors of a business page don't download the console. */
function load<T, K extends keyof T>(factory: () => Promise<T>, name: K) {
  loaders.push(factory);
  return lazy(async () => ({ default: (await factory())[name] as unknown as ComponentType }));
}

/**
 * Once someone is in the console, quietly download the other pages while the
 * browser is idle, so switching pages never waits on the network (and keeps
 * working when the connection drops). Each import is fetched only once.
 */
function PreloadPages() {
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1500));
    const id = idle(() => loaders.forEach((l) => void l().catch(() => {})));
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(id);
  }, []);
  return null;
}

const SignIn = load(() => import("./routes/auth/AuthPages.tsx"), "SignIn");
const SignUp = load(() => import("./routes/auth/AuthPages.tsx"), "SignUp");
const Join = load(() => import("./routes/auth/Join.tsx"), "Join");
const Onboarding = load(() => import("./routes/onboarding/Onboarding.tsx"), "Onboarding");
const ConsoleLayout = load(() => import("./layout/ConsoleLayout.tsx"), "ConsoleLayout");
const Dashboard = load(() => import("./routes/console/Dashboard.tsx"), "Dashboard");
const Bookings = load(() => import("./routes/console/Bookings.tsx"), "Bookings");
const Clients = load(() => import("./routes/console/Clients.tsx"), "Clients");
const Services = load(() => import("./routes/console/Services.tsx"), "Services");
const Receipts = load(() => import("./routes/console/Receipts.tsx"), "Receipts");
const PageEditor = load(() => import("./routes/console/PageEditor.tsx"), "PageEditor");
const Settings = load(() => import("./routes/console/Settings.tsx"), "Settings");
const Calendar = load(() => import("./routes/console/Calendar.tsx"), "Calendar");
const Team = load(() => import("./routes/console/Team.tsx"), "Team");
const Profile = load(() => import("./routes/console/Profile.tsx"), "Profile");
const Leave = load(() => import("./routes/console/Leave.tsx"), "Leave");
const Vaccinations = load(() => import("./routes/console/Vaccinations.tsx"), "Vaccinations");
const VaccinationBook = load(() => import("./routes/console/Vaccinations.tsx"), "VaccinationBook");
const Stays = load(() => import("./routes/console/Stays.tsx"), "Stays");
const Grooming = load(() => import("./routes/console/Grooming.tsx"), "Grooming");
const Shelter = load(() => import("./routes/console/Shelter.tsx"), "Shelter");
const Reminders = load(() => import("./routes/console/Reminders.tsx"), "Reminders");
const Medicines = load(() => import("./routes/console/Medicines.tsx"), "Medicines");
const VaxShare = load(() => import("./routes/public/VaxShare.tsx"), "VaxShare");
const ChipLookup = load(() => import("./routes/public/ChipLookup.tsx"), "ChipLookup");

const s = (node: ReactNode) => <Suspense fallback={<Spinner />}>{node}</Suspense>;
/** A console page only for people who were given that section. */
const only = (section: Section, node: ReactNode, all = false) => (
  <RequireSection section={section} all={all}>
    {s(node)}
  </RequireSection>
);

const router = createBrowserRouter([
  { path: "/", element: <Landing /> },
  { path: "/login", element: s(<SignIn />) },
  { path: "/signup", element: s(<SignUp />) },
  { path: "/join/:token", element: s(<Join />) },
  { path: "/start", element: <RequireUser>{s(<Onboarding />)}</RequireUser> },
  {
    path: "/console",
    element: (
      <RequireUser>
        <RequireBusiness>
          <PreloadPages />
          {s(<ConsoleLayout />)}
        </RequireBusiness>
      </RequireUser>
    ),
    children: [
      { index: true, element: only("dashboard", <Dashboard />) },
      { path: "calendar", element: only("bookings", <Calendar />) },
      { path: "bookings", element: only("bookings", <Bookings />) },
      { path: "clients", element: only("clients", <Clients />) },
      { path: "vaccinations", element: only("vaccinations", <Vaccinations />) },
      { path: "medicines", element: only("vaccinations", <Medicines />) },
      { path: "reminders", element: only("vaccinations", <Reminders />) },
      { path: "shelter", element: only("shelter", <Shelter />) },
      { path: "stays", element: only("bookings", <Stays />) },
      { path: "grooming", element: only("dogs", <Grooming />) },
      { path: "vaccinations/:dogId", element: only("vaccinations", <VaccinationBook />) },
      { path: "services", element: only("services", <Services />) },
      { path: "receipts", element: only("invoices", <Receipts />) },
      { path: "team", element: only("team", <Team />) },
      { path: "team/:uid", element: only("team", <Profile />) },
      { path: "profile", element: s(<Profile />) },
      { path: "leave", element: only("leave", <Leave />, true) },
      { path: "page", element: only("page", <PageEditor />) },
      { path: "settings", element: only("settings", <Settings />) },
    ],
  },
  // Public read-only vaccination book (share link)
  { path: "/vax/:token", element: s(<VaxShare />) },
  // Public microchip lookup (name, species, breed only)
  { path: "/chip", element: s(<ChipLookup />) },
  { path: "/chip/:chip", element: s(<ChipLookup />) },
  // Public business page: walktogether.com/<slug>
  { path: "/:slug", element: <BusinessPage /> },
  { path: "*", element: <NotFound /> },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <BusinessProvider>
        <RouterProvider router={router} />
      </BusinessProvider>
    </AuthProvider>
  </StrictMode>,
);
