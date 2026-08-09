# 🏫 SchoolTrack

**Nigeria's Smart School Management System** — built for Nigerian public schools, from Primary 1 to SSS 3.

Live app: [schooltrackng.netlify.app](https://schooltrackng.netlify.app)

---

## What SchoolTrack Does

SchoolTrack digitises everything a Nigerian public school principal currently tracks on paper — student records, fingerprint attendance, class arms, curriculum coverage, school fees, exam results, staff logins, and SSS subject/department tracking — in one application that works on a single cheap Android tablet.

It was built specifically for the realities of Nigerian public schools: most students have no NIN, many teachers don't have smartphones with authenticator apps, connectivity is unreliable, and principals need something they can train staff on in one sitting — not an enterprise system built for private international schools.

**What makes it different from existing school ERPs:**

- **Fingerprint attendance with no NIN required** — every student is enrolled with their own biometric template, independent of any national ID system. One tap at the gate marks attendance automatically. (Currently simulated in the UI — see Roadmap.)
- **Free AI Tutor for every student** — built into the Learning Hub, powered by Claude. A student with no internet data and no extra lesson money can still get a personal explanation of any topic, in simple Nigerian English.
- **Multi-tenant by design** — every school's data is isolated by `schoolId` in Firestore, and any Principal can self-register a new school on signup. A Super Admin layer for the platform owner (subscription/billing oversight across every registered school) is in progress — see Roadmap.
- **Staff logins controlled top-down** — teachers never self-register. The Principal creates every staff account, assigns their role(s) and class, and sets an individual PIN for them.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Multi-file HTML/CSS/JS (`index.html` + `styles.css` + `js/*.js`), no build step, no bundler |
| Auth & Database | Firebase Authentication + Firestore |
| Staff auth | Firebase Auth custom tokens minted by a Netlify serverless function (`netlify/functions/staff-auth.js`), so staff PIN logins get a real `request.auth` session Firestore rules can check |
| AI Tutor | Anthropic Claude (Haiku) via shared Netlify serverless function |
| Hosting | Netlify (static hosting) |
| Fonts | Plus Jakarta Sans (body) + Instrument Serif (headings) |

The app was originally a single `schooltrack.html` file; it's since been split into `index.html` (markup) plus `js/*.js` (one file per feature area — students, attendance, classes, subjects, results, teachers, finance, reports, learn, permissions, main, auth, utils) and `styles.css`. `schooltrack.html` still exists in the repo but is legacy/unused — the live app serves from `index.html`.

---

## Project Structure

```
SchoolTrack/
├── index.html                        # Markup for every screen and modal
├── styles.css                        # All styling
├── js/
│   ├── permissions.js                # Firebase config, role/permission matrix, can()/nav visibility
│   ├── utils.js                      # Shared helpers (screen switching, sequences, etc.)
│   ├── auth.js                       # Login/session handling for Principal/LGA/State and Staff
│   ├── students.js                   # Enrolment wizard, student profile, promotion, transfer/withdraw, CSV import
│   ├── attendance.js                 # Roll call + fingerprint gate scan
│   ├── classes.js                    # Class levels/arms, class detail tabs
│   ├── subjects.js                   # Subject lists, SSS departments, elective/skilled pools, curriculum
│   ├── results.js                    # Gradebook (CA1/CA2/Exam), Exam Results screen
│   ├── certificates.js               # Certificate generator
│   ├── teachers.js                   # Teacher directory, staff account creation/roles/PINs
│   ├── finance.js                    # Fees and expenses
│   ├── reports.js                    # School reports + student/parent portal (incl. report card)
│   ├── learn.js                      # Learning Hub (AI Tutor + curated links)
│   └── main.js                       # App bootstrap, role-tailored dashboard
├── netlify/functions/
│   ├── staff-auth.js                 # Verifies Staff ID + individual PIN, mints custom auth token
│   └── (AI Tutor function, shared)
├── firestore.rules                   # Server-side security rules (deploy manually via Firebase Console)
├── storage.rules                     # Firebase Storage rules (photo upload — currently disabled)
└── schooltrack.html                  # Legacy single-file version, unused by the live app
```

Firebase config is hardcoded in `js/permissions.js` (`FIREBASE_CONFIG`) so every device goes straight to the login screen with no setup step.

---

## Core Features

### Authentication
- **Principal / LGA Officer / State Commissioner** — standard email + password, self-registers their school on first signup
- **Staff** — signs in with a permanent **Staff ID** (e.g. `ETT-TCH-0001`) + their own **individual PIN**, set and reset only by the Principal. There is no shared/term-wide PIN — each staff member's PIN is unique to them.
- **Multi-role staff** — a staff member can hold several roles at once (e.g. Subject Teacher + Class Teacher + HOD), following the rule that every teaching staff member is a Subject Teacher, and Year Tutor/HOD are mutually exclusive.

### Student Management
- 4-step enrolment wizard: personal details → class & admission → parent/guardian → fingerprint
- **Fingerprint registration** — 5-finger capture UI (simulated), minimum 2 fingers required
- Auto-generated, school-scoped admission numbers and Student IDs
- **SSS subjects & departments** — SSS students pick a department (Science/Arts/Commercial by default, Principal can add more) plus elective and skilled/vocational subjects at enrolment; core subjects (Math + English + department core) are automatic. Subjects can be reassigned later by the Principal, Class Teacher, or Subject Teacher of that class.
- Class promotion/session rollover, transfer/withdrawal (with reactivation), bulk CSV import, certificate generation

### Classes — Levels and Arms
- Class levels (Primary 1–6, JSS 1–3, SSS 1–3) grouped by school section, with arms (JSS 1A, JSS 1B, …)
- **Class detail page with tabs:** Students (roster + fee status), Curriculum (NERDC syllabus, topic-level tracking), Fees, Results (per-subject gradebook, filtered to each SSS student's actual subjects)

### Attendance
- Manual roll call (present/late/absent) per class arm — Class Teacher/Year Tutor only; plain Subject Teachers have view-only access
- **Fingerprint gate scan** — simulated, identifies a student and marks attendance automatically
- Daily summary counters, saved per date to Firestore

### Staff Roles & Permissions
- Role-tailored dashboards and sidebar nav per role (Principal, VP Academics, VP Admin, Secretary, Bursar, Exam Board, HOD, Year Tutor, Class Teacher, Subject Teacher, LGA, State)
- Class/Subject Teachers are scoped to only their assigned class across Classes, Attendance, and Results
- Subject Teachers are further scoped to only the specific subjects on their "subjects taught" checklist for score entry, and have view-only (not edit) access to medical records and attendance

### Gradebook
- Scores captured as 1st CA (/20) + 2nd CA (/20) + Exam (/60) = Term Total (/100), auto-graded A–F
- Class Results tab and standalone Exam Results screen (for staff without full Classes nav access)

### Free Learning Hub
- **AI Tutor** — Claude-powered chat answering any subject question in simple Nigerian English
- Links to Khan Academy, WAEC/NECO past questions, African Storybook digital library, curated video lessons, and math games
- School/Student Handbook link, shared by the Principal

### Finance
- **School Fees** — per-class, per-term fee structures with itemized fee types, payment recording, WhatsApp invoice/reminder links
- **Expenses** — categorised running cost log

### Reports & Portal
- School reports: enrolment by class, attendance percentage, fees collected vs expenses, staff summary
- Student/Parent portal (separate PIN-based login): report card (print-to-PDF), itemized fees, Learning Hub, Handbook

---

## Configuration

Firebase config is hardcoded in `js/permissions.js` (`FIREBASE_CONFIG`) so the app works identically on every device with zero setup. To point this at a different Firebase project, replace those six values with your own project's config from **Firebase Console → Project Settings → Your Apps**.

### Firestore Security Rules

Each school's data is isolated by `schoolId`. See `firestore.rules` (deployed separately via Firebase Console → Firestore → Rules — never auto-deployed by Netlify) for the full rule set. Staff sign in via a Firebase Auth custom token (minted by `netlify/functions/staff-auth.js`) carrying their roles/school/department/subjects as claims, so rules can check `request.auth.token.roles` etc. directly. The file has several documented `KNOWN GAP` comments for enforcement that's intentionally left client-side for now.

### Netlify Setup

`netlify/functions/staff-auth.js` needs a `FIREBASE_SERVICE_ACCOUNT_KEY` environment variable (the full JSON contents of a Firebase service account key, as one line) set in Netlify → Site settings → Environment variables.

---

## Deployment

Zero build step — deploys as static files.

1. Deploy manually via the Netlify dashboard — Sites → your site → Deploys tab → drag the project folder (or a zip of it, excluding `node_modules` and `.git`) onto the deploy drop zone. Netlify rebuilds `netlify/functions/*` (including dependency installation) as part of that same deploy.
2. Firestore rules changes require a **separate manual step** — republish via Firebase Console → Firestore → Rules (a Netlify deploy never touches this)
3. Note: the repo at `domfab96/school-tracker-erp` is not currently wired up for auto-deploy — its git history predates most of the app and is out of sync with what's actually live. Manual drag-and-drop is the real deployment path until that's reconnected.

---

## Roadmap

- [x] Auth — admin (email/password) + staff (Staff ID + individual PIN)
- [x] Multi-role staff support
- [x] Student enrolment with fingerprint capture (simulated)
- [x] Class levels, arms, and class detail tabs
- [x] Pre-loaded NERDC curriculum (Primary/JSS/SSS)
- [x] Per-term, itemized fee tracking and payment recording
- [x] Fingerprint gate attendance (simulated)
- [x] Staff login management with individual PINs and revocation
- [x] Role-tailored dashboards and class-scoped permissions
- [x] SSS departments, electives, and skilled/vocational subjects (Principal-extensible)
- [x] Gradebook filtered to each SSS student's actual subjects
- [x] Class promotion/rollover, transfer/withdrawal, bulk CSV import, certificates
- [x] Free Learning Hub with AI Tutor + School/Student Handbook
- [x] **Super Admin platform console** — separate login for the software owner to see every registered school, manage monthly subscriptions/billing, and monitor usage across the whole platform (billing itself paused — console and school directory are live)
- [x] Real PDF report card generation — student/parent portal now generates an actual .pdf file client-side via html2pdf.js, instead of relying on the browser's print dialog
- [ ] Parent SMS alerts (Termii / Africa's Talking) — currently WhatsApp deep links only
- [ ] Real WebUSB fingerprint scanner integration (currently simulated)
- [ ] LGA Officer and State Commissioner cross-school rollup dashboards (nav exists, but currently shows single-school data only, not an aggregate view)
- [ ] Offline-first PWA mode for rural connectivity
- [ ] Student photo upload (built, gated behind `PHOTOS_ENABLED` — needs the Firebase project on the Blaze plan for Storage)

---

## About

Built by **Olufemi Dominic Fabian** — Founder, Doha Prime Ventures.

SchoolTrack is being piloted with the goal of digitising public school administration in Akwa Ibom State, starting with a single free pilot school before pursuing LGA-level contracts, UBEC Innovation Fund grant support, and a paid multi-school subscription model.

- Contact: olufemidominic@gmail.com

---

## License

Proprietary — © 2026 Olufemi Dominic Fabian. All rights reserved.
