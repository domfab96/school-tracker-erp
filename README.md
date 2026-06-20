# 🏫 SchoolTrack

**Nigeria's Smart School Management System** — built for Nigerian public schools, from Primary 1 to SSS 3.

Live app: [schooltrackng.netlify.app](https://schooltrackng.netlify.app)

---

## What SchoolTrack Does

SchoolTrack digitises everything a Nigerian public school principal currently tracks on paper — student records, fingerprint attendance, class arms, curriculum coverage, school fees, exam results, and staff logins — in one application that works on a single cheap Android tablet.

It was built specifically for the realities of Nigerian public schools: most students have no NIN, many teachers don't have smartphones with authenticator apps, connectivity is unreliable, and principals need something they can train staff on in one sitting — not an enterprise system built for private international schools.

**What makes it different from existing school ERPs:**

- **Fingerprint attendance with no NIN required** — every student is enrolled with their own biometric template, independent of any national ID system. One tap at the gate marks attendance automatically.
- **Free AI Tutor for every student** — built into the Learning Hub, powered by Claude. A student with no internet data and no extra lesson money can still get a personal explanation of any topic, in simple Nigerian English.
- **Government-ready hierarchy** — School → LGA → State, designed so a future LGA Education Officer or State Commissioner dashboard can roll up data across every school without rebuilding the data model.
- **Staff logins controlled top-down** — teachers and principals never self-register. Access flows downward: State → LGA → Principal → Staff, matching how Nigerian public education is actually administered.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Single-file HTML/CSS/JS (no build step, no bundler) |
| Auth & Database | Firebase Authentication + Firestore |
| AI Tutor | Anthropic Claude (Haiku) via shared Netlify serverless function |
| Hosting | Netlify (static hosting) |
| Fonts | Plus Jakarta Sans (body) + Instrument Serif (headings) |

The entire app — auth, dashboard, every screen, every modal — lives in **one HTML file** (`schooltrack.html`). This is a deliberate choice: it makes deployment trivial (drag the file into Netlify) and means a school with a single Android tablet and a browser can run the full system with zero installation.

---

## Project Structure

```
SchoolTrack/
└── schooltrack.html      # The entire application — auth, all screens, all logic
```

That's it. No `node_modules`, no build artefacts, no separate CSS/JS files. Firebase config is hardcoded into the file (see Configuration below) so every device goes straight to the login screen with no setup step.

---

## Core Features

### Authentication — two entry points
- **Principal / LGA Officer / State Commissioner** — standard email + password, self-registers their school on first signup
- **Teacher / Staff** — signs in with a **Staff ID** (e.g. `ETT-TCH-0001`) + a **term PIN**. Staff accounts are created exclusively by the principal — teachers never self-register.

### Student Management
- Full enrolment form: personal details, parent/guardian contact, state of origin, religion, medical notes, previous school
- **Fingerprint registration** — 5-finger capture UI (simulated; reads from a real USB scanner via WebUSB when connected), minimum 2 fingers required
- Auto-generated admission numbers (`ST26-0001` format)

### Classes — Levels and Arms
- Class levels (Primary 1–6, JSS 1–3, SSS 1–3) grouped by school section
- **+ Add arm** — splits an oversized class into JSS 1A, JSS 1B, JSS 1C etc., auto-suggesting the next letter
- **Class detail page with 4 tabs:**
  - **Students** — roster with live fee status per student
  - **Curriculum** — full Nigerian NERDC syllabus pre-loaded for Primary/JSS/SSS, topic-level completion tracking per term
  - **Fees** — per-term collection summary, one-click payment recording
  - **Results** — score entry grid per subject, auto-calculated grade (A–F)

### Attendance
- Manual roll call (present/late/absent) per class arm
- **Fingerprint gate scan** — simulates a student tapping the scanner; identifies them and marks attendance automatically
- Daily summary counters, saved per date to Firestore

### Student Profile
Individual page per student with 4 tabs: Overview (personal + parent details), Scores (all three terms with grades), Fees (per-term payment status with progress bars), Attendance (current status, full history planned).

### Staff Login System
- Principal generates a **term PIN** (6-character code) shared via WhatsApp to all staff at once
- Each teacher has a unique, permanent **Staff ID** tied to their assigned class
- **Revoke access instantly** — single staff member (e.g. if terminated) or the entire school PIN (immediate lockout for everyone)
- On login, staff are auto-routed to their assigned class or relevant screen (bursar → Fees, teacher → their class)

### Free Learning Hub
- **AI Tutor** — Claude-powered chat answering any subject question in simple Nigerian English
- Links to Khan Academy, WAEC/NECO past questions, African Storybook digital library, curated video lessons, and math games

### Finance
- **School Fees** — per-term tracking, fee amount configurable per school, payment method logging
- **Expenses** — categorised running cost log (stationery, maintenance, utilities, salaries, etc.)

### Reports
Enrolment by class, attendance percentage, fees collected vs expenses, staff summary — all in one screen.

---

## Configuration

Firebase config is hardcoded directly in the script (search for `FIREBASE_CONFIG` near the top of the `<script>` block) so the app works identically on every device with zero setup:

```js
const FIREBASE_CONFIG = {
  apiKey: "...",
  authDomain: "schooltracker-ad208.firebaseapp.com",
  projectId: "schooltracker-ad208",
  storageBucket: "schooltracker-ad208.firebasestorage.app",
  messagingSenderId: "...",
  appId: "..."
};
```

To point this at a different Firebase project, replace these six values with your own project's config from **Firebase Console → Project Settings → Your Apps**.

### Firestore Security Rules

Each school's data is isolated by `schoolId`. See `firestore.rules` (deployed separately via Firebase Console → Firestore → Rules) for the full rule set — school members can only read/write their own school's data, LGA officers get read-only cross-school access, and a designated super admin email has full access for support.

---

## Deployment

Zero build step — deploys as a single static file.

1. Push to GitHub
2. Connect the repo in Netlify, or drag-and-drop `schooltrack.html` directly for manual deploy
3. No environment variables needed (Firebase config is in the file; AI Tutor calls a shared Netlify function hosted on the FishTrackPro project)

---

## Roadmap

- [x] Auth — admin (email/password) + staff (Staff ID + PIN)
- [x] Student enrolment with fingerprint capture
- [x] Class levels, arms, and 4-tab class detail page
- [x] Pre-loaded NERDC curriculum (Primary/JSS/SSS)
- [x] Per-term fee tracking and payment recording
- [x] Fingerprint gate attendance (simulated)
- [x] Staff login management with revocation
- [x] Free Learning Hub with AI Tutor
- [ ] PDF report card generation
- [ ] Parent SMS alerts (Termii / Africa's Talking)
- [ ] Real WebUSB fingerprint scanner integration
- [ ] LGA Officer and State Commissioner dashboards (cross-school views)
- [ ] Offline-first PWA mode for rural connectivity
- [ ] Real TOTP-based staff authentication (upgrade from term PIN)

---

## About

Built by **Olufemi Dominic Fabian** — Founder, Doha Prime Ventures.

SchoolTrack is being piloted with the goal of digitising public school administration in Akwa Ibom State, starting with a single free pilot school before pursuing LGA-level contracts and UBEC Innovation Fund grant support.

- Contact: olufemidominic@gmail.com

---

## License

Proprietary — © 2026 Olufemi Dominic Fabian. All rights reserved.
