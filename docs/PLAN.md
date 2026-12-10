# WT Console — Audit, Gap Analysis, Data Model, Architecture & Roadmap

_Written 2026-11-27 against branch `main/patyi` @ `354d990` (plus uncommitted `dashboard.html` / `upload.html`)._

**Progress (2026-11-28):** Phase 1 tasks 1–3 done: monorepo, `@wt/shared` core (28 unit tests), `@wt/data` batch operations, `firestore.rules` + `storage.rules` (46 emulator tests green). Next: task 4 onwards (web app shell, onboarding, booking UI, email Worker).

---

## 1. Audit of the current code

### 1.1 Structure

```
WTConsole/
├── public/
│   ├── html/      17 pages, one per screen (home, clients, bookings, plans, invoices,
│   │              analytics, messages, settings, editor, creat, booking (public),
│   │              login, signup, main (landing), upload (team schedule), dashboard (stub), 404)
│   ├── script/    one JS file per page + shared: firebase.js, homepage.js (auth guard +
│   │              data preload), dataStore.js (sessionStorage cache), i18n.js, wt-theme.js,
│   │              wt-domain.js, wt-workspace.js, wt-intro.js
│   ├── css/       one CSS file per page + wt-dark.css (dark theme overrides)
│   └── lang/      en.json, hu.json, es.json, po.json
├── css/, src/input.css, tailwind.config.js   Tailwind build (config points at ./views/**, which no longer exists)
├── node_modules/  committed to git (10,948 files)
├── firebase-debug.log  committed; contains your Google account email
├── Archive.zip    copy of the working tree (61 MB, untracked)
└── project (1).zip  older copy of the same static app inside a Lovable/TanStack Start + shadcn scaffold
```

No `firebase.json`, `firestore.rules`, `storage.rules`, `firestore.indexes.json` or `.gitignore` in the repo. No tests. No build step for JS: pages load Firebase SDK 10.11.1 from the gstatic CDN, while `package.json` installs firebase 12.10 (unused).

### 1.2 Current data model (as the code writes it)

| Collection | Key fields | Scoped by | Written by |
|---|---|---|---|
| `users/{uid}` | firstName, lastName, `Business`, `Phone`, email, teamId, role, teamSize, consoleViews, photoUrl, location | doc id | signup, settings, team.js |
| `teams/{ownerUid}` + `/members/{id}` | name, email, role, status, inviteCode | path | signup, team.js |
| `invites/{code}` | teamId, memberId, role, business, used | doc id = code | signup, team.js |
| `clients/{id}` | **one pet per client**: ownerName, petName, species, breed, age, weight, vaccinations (free text), medicalNotes | `userId` | clients.js, booking.js |
| `plans/{id}` (= services) | name, desc, price, duration (free text), category | `userId` | plans.js |
| `bookings/{id}` | ownerName, petName, service, date "YYYY-MM-DD", time "HH:MM", status | **`businessId`** | booking.js (public) |
| `invoices/{id}` | invoiceNumber, clientName, services[], total, status, date | `userId` | invoices.js |
| `messages/{id}` | type, title, body, bookingData | `userId` | booking.js, messages.js |
| localStorage | `wt_site_content` (whole website), `wt_template`, `wt_page_domain` (claimed URL) | browser | editor.js, settings.js |

Every top-level collection is shared by all businesses and separated only by a `userId` field. With no security rules in the repo, nothing stops a client from reading another business's data.

### 1.3 What works

- Email/password, Google and Apple sign-in; a 4-step signup wizard with optional teammates.
- Owner CRUD for clients, services ("plans") and invoices, plus booking status changes.
- Public booking page `booking.html?uid=…` with a 3-step flow (service → date/time → details). It creates a booking, a notification message and an auto-created client, and sends an EmailJS confirmation.
- Dashboard KPIs and Chart.js analytics (revenue for the last 6 months, top services, bookings per month).
- Session cache (`dataStore.js`), so page switches don't re-fetch.
- Light/dark theme toggle, i18n with 4 languages (partly applied), a guided product tour (intro.js).
- A page editor with 7 templates, block reordering, colors and fonts, and a live preview that pulls real services.
- Team list with invite links (create, copy, revoke).

### 1.4 Bugs (functional)

| # | Where | Bug | Effect |
|---|---|---|---|
| B1 | `dataStore.js:26` vs `booking.js:470` | Public bookings are saved with `businessId`, but the admin cache loads bookings `where("userId" == uid)`. | **The owner never sees bookings from the public page.** Bookings, dashboard and analytics show only bookings that don't exist. |
| B2 | `booking.js:395-416` | Double-booking check is client-side only: it reads taken times, then writes later. It ignores service duration (a 90-min service blocks only its start slot), and the read fails silently (`catch → bookedSlots = []`). | Two clients can book the same slot. Long services overlap others. |
| B3 | `booking.js:252`, `:404` | Without `?uid=`, the page loads **every business's** services and bookings. | The page mixes data across businesses. Bookings are saved as `businessId: "unassigned"`. |
| B4 | `editor.js:55`, `settings.js:208`, `wt-domain.js` | The website and its claimed address live only in the browser's localStorage. "Publish" only sets a local flag. Slug availability is **fake** (`hash(url) % 4 !== 0`). | No public page exists at `walktogether.com/<slug>`. Slugs are never unique. Clearing the browser loses the site. |
| B5 | `home.js:168`, `bookings-admin.js:54,80,86`, `invoices.js:135`, `booking.js:389` | `new Date().toISOString().slice(0,10)` returns the **UTC** date. | Between 00:00 and 01:00/02:00 Budapest time, "today" is yesterday: wrong Today list, and the booking date `min` blocks today. |
| B6 | `invoices.js:192` | Invoice number = `"INV-" + last 6 digits of Date.now()`. | Not sequential, can collide, and not legally valid in Hungary (see decision D3). |
| B7 | `invoices.js:261-301` | "Pay terminal" simulates card authorisation with `sleep()` and then marks the invoice paid. | Looks like a real card payment but charges nothing. |
| B8 | `homepage.js:253` | Delete account only logs `"Account deletion confirmed"`. | The user believes their account is deleted (GDPR erasure is not implemented). |
| B9 | `team.js:6-7` | Uses `localStorage.loggedInUserId` instead of the auth state. Invite links point to `signup.html`. | Breaks if localStorage is stale or after a sign-in from another tab. |
| B10 | `upload.js` (team schedule) | Shifts, categories and colleagues are kept in memory only. | Everything is lost on reload. |
| B11 | `wt-workspace.js` / settings "console views" | Visibility is a per-user UI preference that only hides links. | Not access control: every member sees every page by URL. |
| B12 | `clients` model | One pet per client document; vaccinations are a free-text field. | A client with 2 dogs is 2 clients. There are no structured vaccination records. |
| B13 | `invites` | No expiry. "Single use" is a client-written flag. Joining writes `role` from the invite into the user's own doc. | Links live forever. See S4. |
| B14 | `i18n.js:16` | Language code `po` (Polish is `pl`). Default language is `en`. Many strings are hardcoded in HU or EN inside JS. Dates are formatted with `en-US` in several places (`home.js:26`, `booking.js:590`). | Mixed languages, and not hu-HU by default. |
| B15 | `tailwind.config.js` | `content` globs point at `./views/**`, which doesn't exist; there are two different `tailwind-built.css` files. | Rebuilding Tailwind removes most classes. |
| B16 | `dashboard.html` | Stub with a broken `</u>` tag and nav links to `#people` for 3 items. | — |

### 1.5 Security issues

| # | Severity | Issue | Fix |
|---|---|---|---|
| S1 | **Critical** | **No Firestore/Storage security rules in the repo.** The public booking page reads and writes `bookings`, `clients`, `messages`, `users` and `plans` unauthenticated, so the live rules must be open (test mode or `allow read, write: if true`). Anyone with the (public) config can read every business's clients, phones, emails, medical notes and invoices, and can edit or delete them. | Deny-by-default rules, per-business paths, emulator tests (§3). |
| S2 | **Critical** | **Stored XSS from the public booking form into the owner's console.** `messages.js:95` renders `m.body` as HTML. `clients.js:54`, `home.js:90,118`, `invoices.js:83` and the messages booking card interpolate `ownerName`, `petName` and `notes` unescaped. A "client" who books with a name like `<img src=x onerror=…>` runs script in the owner's logged-in session. | Escape everything, or render with a framework that escapes by default. |
| S3 | High | `booking.js:209` reads the whole `users/{uid}` profile on a public page, so personal data (email, phone, location, team info) must be publicly readable. | Public data lives in a separate `pages/{slug}` doc. `users` stays private. |
| S4 | High | Privilege escalation: role and teamId sit in the user's own `users` doc, which the user writes. Joining a team writes `role: invite.role` client-side, and any user could set `role: "owner"` or another `teamId`. | Membership lives in `businesses/{id}/members/{uid}` and is writable only by managers or through a rules-validated invitation batch. Rules check membership. |
| S5 | High | EmailJS: the browser decides `to_email` and the email body (`booking.js:59-75`). `window.testEmailJS` is exposed globally (`:111`). Anyone can use your EmailJS quota to send branded mail to any address. | Send email from the Worker relay (§3.4) with the provider key as a Worker secret. Remove EmailJS. |
| S6 | Medium | The Firebase web `apiKey` in `firebase.js` is **not a secret** (it only identifies the project). It's safe only if rules are correct (S1), the key is restricted in Google Cloud Console (HTTP referrers + only Firebase APIs), and App Check is enforced. None of this is in place. | Restrict the key, enable App Check (reCAPTCHA Enterprise), keep it in a Vite env file. |
| S7 | Medium | Invite codes are readable by anyone who guesses one (`auth.js:45`), and the invite reveals name, email and business. | 128-bit tokens, get-by-id only (no list), expiry and single use enforced in rules. |
| S8 | Medium | The public booking endpoint has no rate limit or bot protection. | App Check + signed-in (anonymous) callers; per-IP throttling only in the email Worker. |
| S9 | Low | `firebase-debug.log` (with your Google account email), `.DS_Store` and `node_modules` are committed. There's no `.gitignore`. | Add `.gitignore` and untrack them. |
| S10 | Low | No Content-Security-Policy, and many third-party CDNs (Bootstrap, Chart.js, intro.js, EmailJS, Google Fonts) load without SRI. | Bundle dependencies and set a CSP header in Firebase Hosting. |
| S11 | Compliance | GDPR: no privacy notice or consent on the public booking form, no data export or deletion, and medical-ish data with no access log. | Privacy page, consent checkbox, export/delete (client-side batch), audit log for vaccination edits. |

---

## 2. Gap analysis

Legend: ✅ done · 🟡 partial / prototype · ❌ missing

| Feature | Status | What exists | What's missing |
|---|---|---|---|
| **Page builder** — templates per type | 🟡 | 7 templates with distinct block layouts, colors, fonts, editable text, live services | Saving to the backend, photo upload to Storage, real publish, shelter/sitter/vet-specific blocks |
| Clean URL `walktogether.com/mydog` | ❌ | Fake slug generator with a `/type/name` shape | Unique slug registry, reserved words, validation, Hosting rewrite, public page renderer, SEO/OG tags |
| Built-in booking form on the page | 🟡 | Separate `booking.html?uid=` | Embedded in the public page and tied to the slug |
| **Online booking** — service/date/slot | 🟡 | 3-step flow with fixed 08:00–17:00 slots | Opening hours, duration-aware slots, staff selection, buffer time, holidays |
| No double-booking | ❌ | Client-side check (B2) | Server-side transaction / lock docs |
| Owner notification + confirm/cancel | 🟡 | Message doc; confirm/cancel buttons | Owner never sees the booking (B1); no email/push to the owner |
| Confirmation email to client | 🟡 | EmailJS from the browser (S5) | Server-side email on create, confirm and cancel; hu/en templates |
| **Services** (category, price, duration) | 🟡 | Name, category, price, free-text duration | Duration in minutes (needed for slots), edit (only add/delete today), active flag, staff assignment |
| **Invoices** — issue, mark paid | 🟡 | Line items, statuses, fake POS, print receipt | Sequential numbering, business/customer tax data, PDF, legal compliance (D3), linking to bookings |
| **Analytics** | 🟡 | KPIs, revenue/month, top services | Correct data (B1), date ranges, per-staff numbers, upcoming bookings widget |
| **Client & dog records** | 🟡 | Client with a single pet | Client → many dogs, dog profile (breed, birth date, microchip, notes), history |
| **Vaccination records** | ❌ | Free-text field | Structured records, role-based write access, share link / QR, shelter attachment |
| **Solo mode** quick setup | 🟡 | Signup + separate template picker | One guided flow: type → name → slug → services → hours → live |
| **Team: invitations** single-use, expiring | 🟡 | Invite codes (no expiry, client-trusted) | Server-validated, expiring, revocable tokens |
| Roles + per-section visibility | ❌ | owner/admin/member label; UI-only view hiding | Custom roles, a permission matrix enforced in rules and UI |
| Weekly schedule / shift planner | 🟡 | Nice UI prototype in `upload.html` | Persistence, tie-in to booking availability |
| Leave requests + notice rule | ❌ | — | Requests, policy (min notice days, block or flag), approval, schedule overlay, gap detection |
| **Business types** turning modules on/off | 🟡 | Templates rename labels; "console views" | Type → module/wording config driving nav, labels and data |
| Shelter module | ❌ | — | Dogs in care, adoption listings, volunteers |
| **Directory** | ❌ | — | Public searchable listing by type and location |
| Mobile | 🟡 | Most pages responsive; sidebar collapses | Consistent responsive nav, touch targets, booking flow tested on small screens |
| Dark mode | 🟡 | Toggle + `wt-dark.css` overrides | Respect system preference; coverage of all pages, including the public page |
| hu-HU defaults + translation ready | 🟡 | i18n engine, 4 dictionaries | Default `hu`, all strings extracted, `Intl` formatting helpers everywhere |
| No secrets in front end | 🟡 | Only public config + EmailJS public key | EmailJS abuse (S5); server-side secrets go into the email Worker |

---

## 3. Proposed data model

### 3.1 Principles

1. **Everything a business owns lives under `businesses/{bizId}/…`.** The path itself is the tenant boundary, and rules check one membership doc. No more `where("userId" == …)` on shared collections.
2. **Public data is copied into separate public docs** (`pages`, `directory`, `vaccinationShares`, `slotLocks`, `businesses/{id}/public/booking`). They never contain private fields, and private collections are never publicly readable.
3. **Anything that must be trusted** (joining a team, public booking, invoice numbers, slug claim, leave notice) is an **atomic batch/transaction whose every document is validated by security rules** (`getAfter` / `existsAfter`). We stay on the free Spark plan, so there are no Cloud Functions (decision D2). Email is the only exception: it goes through a small Cloudflare Worker (§3.4).
4. Money is stored as **integer minor units + currency** (`amount: 12000, currency: "HUF"`). Times are Firestore `Timestamp` (UTC), shown in the business's `timezone` (`Europe/Budapest`). Dates without times (leave days) are `"YYYY-MM-DD"` strings.

### 3.2 Collections

```
users/{uid}                                   private to the user
  displayName, email, phone, locale ("hu"), theme ("system"|"light"|"dark"),
  businessIds: [bizId…]  (denormalised list, written in the join/create batch), lastBusinessId,
  createdAt

businesses/{bizId}
  name, type ("walker"|"vet"|"groomer"|"trainer"|"sitter"|"kennel"|"shelter"|"other"),
  ownerUid, mode ("solo"|"team"), slug,
  contact { email, phone, address { street, city, zip, country }, geo { lat, lng, geohash } },
  settings { locale: "hu-HU", currency: "HUF", timezone: "Europe/Budapest",
             bookingRequiresConfirmation: true, slotStepMin: 15, bookingLeadHours: 2,
             openingHours: { mon: [{ start:"08:00", end:"17:00" }], … } },
  modules { bookings, clients, dogs, services, invoices, analytics, schedule, leave,
            vaccinations, shelter, adoption, volunteers }  // booleans, defaults per type
  billing { legalName, taxNumber, … }                   // invoice header
  createdAt, updatedAt

businesses/{bizId}/members/{uid}              ONE doc per person; rules read this
  displayName, email, roleId ("owner"|"admin"|"staff"|<customRoleId>),
  status ("active"|"suspended"), workingHours {…}, color, joinedAt, invitedBy

businesses/{bizId}/roles/{roleId}             built-ins seeded + custom
  name, builtIn: bool,
  permissions { dashboard, bookings, clients, dogs, vaccinations, services, invoices,
                analytics, schedule, leave, team, page, settings, shelter }
              // each: "none" | "view" | "edit" | "own"  ("own" = only records assigned to me)

businesses/{bizId}/services/{serviceId}
  name, description, category, priceAmount, currency, durationMin, bufferMin,
  staffUids: [] (empty = anyone), active, publicVisible, sort

businesses/{bizId}/clients/{clientId}
  name, email, phone, address, notes, consentAt, source ("manual"|"booking"), createdAt
  search: [lowercased tokens]  // simple prefix search

businesses/{bizId}/dogs/{dogId}
  clientId (null for shelter dogs), name, breed, sex, birthDate, weightKg,
  microchip, color, neutered, photoUrl, notes, status ("active"|"in_care"|"adoptable"|"adopted"|"deceased")

businesses/{bizId}/vaccinations/{vaxId}       flat (one query for the overview), dogId on each entry
  dogId, kind ("vaccine"|"deworming"|"parasite"), vaccine ("rabies"|"combined"|…|"other"|""),
  product, manufacturer, batchNumber, date, validUntil, vetName, vetLicense, notes,
  auditId (auditLog entry written in the same batch, checked by the rules),
  createdBy, createdAt, updatedBy, updatedAt

businesses/{bizId}/bookings/{bookingId}
  serviceId, serviceSnapshot { name, durationMin, priceAmount, currency },
  staffUid, clientId, dogId, contact { name, phone, email },   // contact = what the client typed
  startAt, endAt (Timestamp), status ("pending"|"confirmed"|"cancelled"|"completed"|"no_show"),
  source ("public"|"console"), notes, lockIds: [], createdAt, decidedBy, decidedAt

businesses/{bizId}/slotLocks/{staffUid}_{yyyy-mm-dd}_{startMin}   one doc per slot cell a booking occupies
  bookingId, staffUid, date, startMin   // PUBLIC read (no PII), create-only → 2nd booking of a cell fails atomically

businesses/{bizId}/receipts/{receiptId}       release 1 = receipts / payment records (D3: invoicing provider decided later)
  seq, number ("WT-2026-000123"), clientId, bookingIds [], lines [{ name, qty, unitAmount, vatRate }],
  netAmount, vatAmount, grossAmount, currency, issueDate, dueDate, paidAt, paymentMethod,
  status ("draft"|"issued"|"paid"|"void"), externalProvider { name, id, pdfUrl }  // filled once a provider is integrated
businesses/{bizId}/counters/receipts          { year, next }  incremented in the same transaction

businesses/{bizId}/shifts/{shiftId}
  staffUid, startAt, endAt, kind ("work"|"oncall"), note, createdBy

businesses/{bizId}/leavePolicies/{policyId}
  name ("Annual leave"), minNoticeDays: 7, enforcement ("block"|"flag"),
  annualAllowanceDays, requiresApproval: true

businesses/{bizId}/leaveRequests/{requestId}
  staffUid, policyId, startDate, endDate, halfDay, reason,
  noticeDays, violatesNotice: bool   (computed by the client, verified by rules),
  status ("pending"|"approved"|"rejected"|"cancelled"), decidedBy, decidedAt, decisionNote,
  coverage [{ date, shiftId, replacementUid }]

businesses/{bizId}/notifications/{id}         replaces "messages"
  type ("booking_new"|"booking_cancelled"|"leave_request"|…), refPath, title, readBy: [uid], createdAt

businesses/{bizId}/auditLog/{id}              append-only, created in the same batch as the change it records
  actorUid, action, refPath, before, after, at

invitations/{token}                           128-bit random id; get-by-id only (no list)
  bizId, roleId, email (optional lock), createdBy, expiresAt, usedAt, usedBy, revokedAt

pages/{slug}                                  PUBLIC read when published
  bizId, published: bool, templateId, theme { accent, font },
  blocks [{ type: "hero"|"about"|"services"|"gallery"|"team"|"contact"|"adoption", … }],
  servicesSnapshot [...], seo { title, description, ogImage }, updatedAt
  // doc id IS the slug → uniqueness is guaranteed by Firestore

directory/{bizId}                             PUBLIC, opt-in
  name, type, slug, city, geohash, lat, lng, logoUrl, servicesSummary [], rating?, updatedAt

vaccinationShares/{token}                     PUBLIC by unguessable token, read-only snapshot (/vax/<token>)
  bizId, dogId, businessName, dog { name, breed, sex, birthDate, microchip }, entries [...], revoked, expiresAt (null = none), createdBy, updatedAt
  // refreshed in the same batch as every entry change; dogs/{id}.vaxShareToken points at it

businesses/{bizId}/bookings/{id}.emailLog    { created?: Timestamp, confirmed?: …, cancelled?: … }  written only by the email Worker
```

### 3.3 Access rules (draft `firestore.rules`)

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {

    function signedIn() { return request.auth != null; }
    function member(biz) {
      return get(/databases/$(db)/documents/businesses/$(biz)/members/$(request.auth.uid)).data;
    }
    function isMember(biz) {
      return signedIn() && exists(/databases/$(db)/documents/businesses/$(biz)/members/$(request.auth.uid))
             && member(biz).status == 'active';
    }
    function roleId(biz) { return member(biz).roleId; }
    function isOwner(biz) { return isMember(biz) && roleId(biz) == 'owner'; }
    function perm(biz, section) {
      return roleId(biz) == 'owner' ? 'edit'
           : get(/databases/$(db)/documents/businesses/$(biz)/roles/$(roleId(biz))).data.permissions[section];
    }
    function canView(biz, s) { return isMember(biz) && perm(biz, s) in ['view', 'edit', 'own']; }
    function canEdit(biz, s) { return isMember(biz) && perm(biz, s) in ['edit', 'own']; }

    match /users/{uid} {
      allow read, update: if signedIn() && request.auth.uid == uid
        && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['businessIds']);
      allow create: if signedIn() && request.auth.uid == uid;
    }

    match /businesses/{biz} {
      allow read:   if isMember(biz);
      allow create: if signedIn() && request.resource.data.ownerUid == request.auth.uid
                 && existsAfter(/databases/$(db)/documents/businesses/$(biz)/members/$(request.auth.uid)); // same batch seeds owner member
      allow update: if canEdit(biz, 'settings')
        && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['ownerUid', 'slug']);

      match /members/{uid} {
        allow read:  if isMember(biz);
        allow write: if canEdit(biz, 'team') && uid != resource.data.get('ownerUid', '')
                     && request.resource.data.roleId != 'owner';
      }
      match /roles/{r}       { allow read: if isMember(biz); allow write: if isOwner(biz); }

      match /services/{id}   { allow read: if isMember(biz); allow write: if canEdit(biz, 'services'); }
      match /clients/{id}    { allow read: if canView(biz, 'clients'); allow write: if canEdit(biz, 'clients'); }
      match /dogs/{id} {
        allow read: if canView(biz, 'dogs'); allow write: if canEdit(biz, 'dogs');
        match /vaccinations/{v} {
          allow read:  if canView(biz, 'vaccinations');
          allow write: if canEdit(biz, 'vaccinations')
                       && request.resource.data.createdBy == request.auth.uid;
        }
      }
      match /bookings/{id} {
        allow read:   if canView(biz, 'bookings')
                     && (perm(biz, 'bookings') != 'own' || resource.data.staffUid == request.auth.uid);
        allow update: if canEdit(biz, 'bookings')
                     && request.resource.data.diff(resource.data).affectedKeys()
                          .hasOnly(['status', 'staffUid', 'notes', 'decidedBy', 'decidedAt']);
        allow create: if validPublicBooking(biz);   // batch with slotLocks, see §3.4
        allow delete: if false;
      }
      match /slotLocks/{id}  { allow read: if true; allow create: if validLock(biz, id); allow delete: if canEdit(biz, 'bookings'); } // no PII
      match /receipts/{id}   { allow read: if canView(biz, 'invoices'); allow create: if canEdit(biz, 'invoices') && validReceiptSeq(biz);
                               allow update: if canEdit(biz, 'invoices') && onlyStatusFields(); }
      match /counters/{id}   { allow read: if isMember(biz); allow update: if canEdit(biz, 'invoices') && counterStep(); }
      match /shifts/{id}     { allow read: if canView(biz, 'schedule'); allow write: if canEdit(biz, 'schedule'); }
      match /leavePolicies/{id} { allow read: if isMember(biz); allow write: if canEdit(biz, 'leave'); }
      match /leaveRequests/{id} {
        allow read: if isMember(biz) && (resource.data.staffUid == request.auth.uid || canView(biz, 'leave'));
        allow create: if validLeaveRequest(biz);           // notice rule, see §3.4
        allow update: if canEdit(biz, 'leave') && onlyDecisionFields()
                      || (resource.data.staffUid == request.auth.uid && request.resource.data.status == 'cancelled');
      }
      match /notifications/{id} { allow read: if isMember(biz); allow update: if isMember(biz)
                                    && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['readBy']); }
      match /auditLog/{id}   { allow read: if isOwner(biz); allow create: if isMember(biz) && request.resource.data.actorUid == request.auth.uid; }
    }

    match /pages/{slug} {
      allow read:  if resource.data.published == true || isMember(resource.data.bizId);
      allow update: if canEdit(resource.data.bizId, 'page')
                    && request.resource.data.bizId == resource.data.bizId;
      allow create: if validSlugClaim(slug);   // reserved words, regex, 1 per biz (§3.4)
      allow delete: if isOwner(resource.data.bizId);
    }
    match /directory/{biz}        { allow read: if true; allow write: if canEdit(biz, 'page'); }
    match /vaccinationShares/{t}  { allow get: if resource.data.revoked == false || canView(resource.data.bizId, 'vaccinations');
                                    allow list: if false; allow create, update: if canEdit(request.resource.data.bizId, 'vaccinations'); }
    match /invitations/{token}    { allow get: if signedIn(); allow list: if false;
                                    allow create, update: if canEdit(request.resource.data.bizId, 'team') || validInviteAccept(token); }
  }
}
```

The draft is checked with `@firebase/rules-unit-testing` against the emulator. Every row in the matrix "role × section × action" gets a test, plus cross-tenant tests ("member of A cannot read B").

Storage rules mirror this: `businesses/{biz}/public/**` (page photos) is publicly readable and member-writable; `businesses/{biz}/private/**` is members only. The file size limit is 5 MB and only image MIME types are allowed.

### 3.4 Trust without a server (Spark plan) + email Worker

Decision D2 is "no Cloud Functions", so every operation the client could tamper with is shaped as **one atomic batch that the rules can fully verify**:

| Operation | Batch contents | What the rules verify |
|---|---|---|
| **Public booking** (no double-booking) | `bookings/{id}` + one `slotLocks/{staff}_{date}_{minute}` per slot cell (max 8 cells) | The booking's `durationMin` and price equal the service doc. For every cell `i < cells`, `existsAfter(lock(startMin + i*step))`. Each lock is **create-only** and `getAfter(booking)` matches it. If any cell is taken, the create becomes an update, gets denied, and the **whole batch fails**. The client must be signed in (anonymous auth is fine) + App Check. |
| Cancel / reschedule | booking update + lock deletes/creates | Only members with `bookings: edit`; the locks deleted belong to that booking. |
| Public availability | — | `slotLocks` is publicly readable but holds no PII (`bookingId`, `staffUid`, `date`, `startMin`). |
| Auto-create client from booking | done in the console when the owner confirms ("link to existing client / create new") | The public can never read `clients`. |
| **Claim slug** | `pages/{slug}` create + `businesses/{biz}.slug` update | The doc id is the slug, so it's unique by construction. Regex `^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$`, not in the reserved list, the business had no slug, `getAfter(biz).slug == slug`. |
| **Accept invitation** | `members/{uid}` create + `invitations/{token}` update | `get(invite)`: not used, not revoked, `expiresAt > request.time`, email matches if locked. `member.roleId == invite.roleId`. `getAfter(invite).usedBy == request.auth.uid`. Tokens are 128-bit random; `list` is denied, so they can't be enumerated. |
| **Receipt/invoice numbering** | `counters/receipts` update + `receipts/{id}` create | `newNext == oldNext + 1` and `receipt.seq == oldNext` (a transaction retries on conflict, so numbers are gapless). |
| **Leave request** | `leaveRequests/{id}` create | Loads the policy. `noticeOk = startAt >= request.time + duration.value(minNoticeDays, 'd')`. `block` → create denied when `!noticeOk`; `flag` → `violatesNotice == !noticeOk` is required. `staffUid == auth.uid`, `status == 'pending'`. |
| Approve/reject leave | update | Only `leave: edit`, and only the status/decision fields. |
| Audit log (vaccinations) | record write + `auditLog/{id}` create | `existsAfter(auditLog entry)` with matching `refPath` / `actorUid`. |
| Vaccination share link | `vaccinationShares/{token}` create | Writer has `vaccinations: edit` on that business; the snapshot belongs to that dog. |

Rules limit: each operation may make at most **10 `get`/`exists` calls** (20 per batch). The booking rule uses 1 (service) + 1 (page/settings) + ≤ 8 (cells), which is why one booking spans at most 8 cells (with a 30-min step that's 4 h). Day-based services (boarding, sitting) use a **nightly capacity** lock (`{date}_{n}` up to the kennel's capacity) instead.

**What rules can't do** (accepted for release 1): rate limiting beyond App Check, sending email or push, server-side scheduled jobs (reminders). Owners see new bookings in realtime through Firestore listeners in the console.

**Email Worker** (`workers/email/`, Cloudflare Workers free tier):
- `POST /booking-email { bizId, bookingId, kind }` → the Worker reads the booking via the Firestore REST API with a **read-only service account** (stored as a Worker secret, never in the browser), checks it was created < 10 min ago (or that its status changed to `kind`), and has not been emailed for that `kind` yet (`emailLog` field set by the Worker). It then sends a **fixed hu/en template** through Resend (API key = Worker secret).
- The caller has to present a Firebase ID token (anonymous users too), which the Worker verifies with Google's public keys. CORS is limited to the app's origins.
- So the Worker can only ever send "your booking X at business Y" mail **about real bookings, to the address on that booking**, once per event. It can't be used as an open relay.

---

## 4. Architecture recommendation

### Option A — keep plain HTML/JS (improve in place)
- **Pros:** no rewrite; you know the code; no build step today; pages already look good.
- **Cons:** 17 pages each re-implement the nav, auth guard, formatting and escaping (S2 exists *because* of hand-written `innerHTML`). There are no types for a model with ~15 entities and a permission matrix. Global `window.*` handlers and event-bus timing hacks (`homepage.js:155`). Hard to share validation between the browser and the email Worker. Each new module (schedule, leave, vaccinations, shelter) multiplies the duplication.

### Option B — React + TypeScript + Vite SPA on Firebase (**recommended**)
- **Pros:** one app shell (nav, auth, permissions, theme, i18n) written once; JSX escapes by default (kills the XSS class); **shared TypeScript types + zod schemas between the web app and the email Worker**; mature libraries for forms (react-hook-form), i18n (i18next with `Intl`), accessible UI (shadcn/ui + Radix, which your Lovable scaffold already contains), calendars, charts; the Vite build lets you drop the CDN scripts and add a CSP.
- **Cons:** a rewrite of the console (about 3–5 weeks of focused work for the first release); you need Node tooling and a build step; React has a learning curve if you haven't used it.
- **Mitigation:** port screen by screen, reusing your existing CSS and visual design (the pages and dark theme are good). The data layer and rules are needed no matter which option you choose.

### Option C — full-stack framework (Next.js / TanStack Start with SSR)
- Best SEO for public business pages, but it needs a server runtime (Cloud Run / App Hosting) and adds complexity now. **Defer:** start with B. Later, render only `/:slug` pages server-side via a prerender step at build time, or a Worker (or Blaze + Functions) when SEO and link previews matter.

**Recommended stack:** Vite + React 19 + TypeScript (strict) · React Router · Firebase JS SDK v12 (modular) · **no Cloud Functions (Spark)**, trust enforced in rules · Firestore in an EU region (`europe-central2` Warsaw) · Firebase Hosting (rewrites `/:slug` → app) · App Check · i18next (default `hu`, fallback `en`) · Tailwind + shadcn/ui · zod · Vitest + rules-unit-testing + Playwright (mobile viewport) · email via a Cloudflare Worker + Resend.

Monorepo layout:

```
apps/web/            React app (console + public pages + directory)
workers/email/       Cloudflare Worker: booking emails (Resend), secrets live here
packages/shared/     types, zod schemas, permission matrix, business-type config, date/money helpers
firestore.rules  storage.rules  firestore.indexes.json  firebase.json
tests/rules/         emulator tests
```

---

## 5. Roadmap

Each task has an acceptance test (✔).

### Phase 0 — Skipped (D4: only test data). Still do immediately: deploy deny-all rules on the old database and restrict the API key; add `.gitignore`.

<details><summary>Original hotfix list (for reference)</summary>

1. Escape all interpolated data (`esc()` everywhere) and stop rendering `m.body` as HTML. ✔ Booking with name `<img src=x onerror=alert(1)>` shows as text in all views.
2. Fix B1 (store `userId` on public bookings or read by `businessId`). ✔ A public booking appears in Bookings/Home within one refresh.
3. Remove `window.testEmailJS`; restrict the EmailJS template to fixed recipients/allowed origin. ✔ Calling `emailjs.send` from another origin fails.
4. Deploy interim rules: owner-only reads; public can only `create` bookings and messages with validated fields. ✔ An unauthenticated `getDocs(collection(db,'clients'))` is denied.
5. Restrict the API key to your domains in Cloud Console; add `.gitignore`; untrack `node_modules`, `firebase-debug.log`, `.DS_Store`. ✔ `git ls-files | grep node_modules` is empty.

</details>

### Phase 1 — First release: "Solo business live in 10 minutes"
1. **Project setup:** monorepo, Vite/React/TS, Firebase emulators, CI (lint, typecheck, tests), Hosting preview channels. ✔ `npm test` runs rules + unit tests green in CI.
2. **Shared core:** types/zod for every entity in §3.2; `formatMoney` / `formatDate` with hu-HU defaults; business-type config (labels + default modules). ✔ Unit tests: `formatMoney(12000,'HUF','hu-HU') === "12 000 Ft"`; the Budapest midnight edge case passes.
3. **Security rules + tests** for §3.3 (solo scope). ✔ Cross-tenant read/write denied; public page readable only when published.
4. **Auth & onboarding wizard:** sign up → choose type → business name → slug (live availability) → first services (pre-filled per type) → opening hours → preview → publish. ✔ A new user reaches a live public page in ≤ 10 steps on a 375 px wide phone.
5. **App shell:** responsive nav (bottom bar on mobile), dark mode (system + toggle), language switch (hu default, en), empty states. ✔ Lighthouse accessibility ≥ 95; every screen is usable at 375 px.
6. **Services:** CRUD with category, price, duration (minutes), buffer, active/public flags. ✔ Editing price updates the public page after re-publish.
7. **Page builder v1:** port the existing editor; save to `pages/{slug}`; image upload to Storage; publish/unpublish; `walktogether.com/<slug>` route with embedded booking. ✔ Two businesses cannot claim the same slug; reserved words are rejected; an unpublished page returns 404 to the public.
8. **Booking engine:** slots from opening hours, duration and buffer; atomic booking + slot-lock batch validated by rules (§3.4); public availability from `slotLocks`. ✔ **Concurrency test:** 20 parallel requests for the same slot → exactly 1 succeeds. A 90-min service blocks the overlapping slots.
9. **Booking management:** list/calendar view, confirm/cancel/complete/no-show, manual booking from the console, owner notification (in-app + email). ✔ Confirming sends the client an hu/en email; cancelling frees the slot.
10. **Clients & dogs:** client with many dogs, dog profile, booking history per client/dog; auto-create from a public booking (match by phone/email). ✔ The same phone booking twice with a different dog → 1 client, 2 dogs.
11. **Receipts / payment records** (D3: invoicing provider later) + mark paid + print/PDF, clearly labelled "not a tax invoice". ✔ Numbers are gapless and sequential per year under concurrent issuing.
12. **Analytics:** revenue over time (paid invoices), top services, upcoming bookings, a date-range picker. ✔ Numbers match a seeded fixture.
13. **Email Worker:** booking created → client confirmation + owner alert; confirmed/cancelled → client email. ✔ Calling the Worker for a non-existent or old booking sends nothing; a second call for the same event sends nothing.
14. **GDPR basics:** privacy page, consent checkbox on booking, export/delete account. ✔ Deleting a business removes its data and its page.

### Phase 2 — Team mode
1. Invitations (create/copy/email/revoke, 7-day expiry, single use). ✔ An expired, used or revoked token is rejected by the rules (emulator test).
2. Roles: owner/admin/staff + custom roles; permission matrix UI ("who sees what" toggles); enforced in rules and navigation. ✔ Staff with `invoices: none` gets no nav item, and the rules deny a direct read.
3. Staff on services/bookings ("any staff" or a specific person); availability = opening hours ∩ shifts − leave − bookings. ✔ Booking a staff member on approved leave is impossible.
4. Weekly schedule & shift planner (port of `upload.html`), copy last week, templates. ✔ Shifts persist and show in staff's own view.
5. Leave policies (min notice, block/flag, allowance) and leave requests with approval. ✔ With a 7-day rule, a request 3 days ahead is blocked (or flagged) with a clear message; an approved request shows on the schedule and lists the uncovered shifts/bookings with a "assign replacement" action.
6. Notifications centre (new booking, leave request, decisions). ✔ The manager sees a badge within 5 s (realtime listener).

### Phase 3 — Vaccinations & business types
1. Vaccination records (vet/authorised roles write; audit log). ✔ A staff role without `vaccinations: edit` cannot write; every edit is logged.
2. Share link + QR (revocable, optional expiry); a print-friendly certificate view. ✔ The link works logged out; it stops working after revoke.
3. Business-type modules: groomer (before/after photos, coat notes), trainer (programs/packages, session counts), sitter (home visits, keys/notes), kennel (stays with check-in/out, capacity per night). ✔ Switching type changes nav labels and modules without data loss.
4. Shelter: dogs in care, adoption listings on the public page, adoption applications, volunteers (shifts reuse the schedule). ✔ An "adoptable" dog appears on the public page with its vaccination summary.

### Phase 4 — Directory & growth
1. Public directory: search by type, city or "near me" (geohash), business cards linking to pages. ✔ Filtering "groomer + Budapest" returns only opted-in groomers.
2. SSR/prerender for `/:slug` and directory pages (SEO, OG images). ✔ Link preview shows the business name and photo.
3. Optional: online payments (Stripe/Barion), reviews, custom domains, SMS reminders, a global dog passport (microchip-keyed, owner app) building the shared record across businesses.

---

## 6. Decisions (answered 2026-11-27)

| # | Question | Decision |
|---|---|---|
| D1 | Framework | **React + TypeScript** (Vite SPA). Port the existing visual design. |
| D2 | Cloud Functions / Blaze | **Stay on the Spark plan.** All trust is in security rules + atomic batches (§3.4). |
| D2b | Email without Functions | **Cloudflare Worker relay** + Resend; keys only in Worker secrets. |
| D3 | Hungarian invoices (NAV) | **Decide later.** Release 1 = receipts/payment records; the model is ready for Számlázz.hu/Billingo. |
| D4 | Existing data | **Test data only.** Fresh schema, no migration, Phase 0 skipped. |
| D5 | Defaults | Flat slugs (`walktogether.com/mydog`); `hu` default + `en`; EU region; slot step 15/30/60 min. |
