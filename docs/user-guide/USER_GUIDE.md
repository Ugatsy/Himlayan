# Himlayan Cemetery Management System — End-User Guide

**Version:** 1.0
**Audience:** Public visitors, RCC Memorial Clerks, Engineers (GIS Editors), Super Administrators
**Last updated:** October 2026

---

## How to use this guide

- **Bold text** always means a UI element you can click or tap — a button, a tab, a menu item, or a field label. Example: Click **Save**.
- Numbered steps are sequential. Follow them in order.
- `[Placeholders]` mark details that depend on your deployment (site URL, contact person, local policy). Replace them before distributing this guide.
- Illustrations are embedded inline, served from `/images/guide/`.
- **Legend for role chapters:** every role chapter follows the same six-part structure — *Role Overview*, *Getting Started*, *Core Workflows*, *System Features*, *Account Management*, *Troubleshooting & FAQs*.

> **Need support?** See [§9 Who to Contact](#9-who-to-contact) for the escalation path for each role.

---

## Table of Contents

1. [System Overview](#1-system-overview)
   - 1.1 [What the system does](#11-what-the-system-does)
   - 1.2 [The five user roles](#12-the-five-user-roles)
   - 1.3 [Feature flags: why a page may show "Not Found"](#13-feature-flags-why-a-page-may-show-not-found)
   - 1.4 [Glossary of terms](#14-glossary-of-terms)
2. [Universal Instructions (all roles)](#2-universal-instructions-all-roles)
   - 2.1 [Logging in](#21-logging-in)
   - 2.2 [Signing in with Google](#22-signing-in-with-google)
   - 2.3 [Resetting a forgotten password](#23-resetting-a-forgotten-password)
   - 2.4 [Accepting your invitation (first-time sign-in)](#24-accepting-your-invitation-first-time-sign-in)
   - 2.5 [Navigating the application](#25-navigating-the-application)
   - 2.6 [Notifications](#26-notifications)
   - 2.7 [Account management](#27-account-management)
   - 2.8 [Logging out safely](#28-logging-out-safely)
3. [Role 1 — Public Visitor / Guest](#3-role-1--public-visitor--guest)
4. [Role 2 — RCC Memorial Clerk](#4-role-2--rcc-memorial-clerk)
5. [Role 3 — Engineer / GIS Editor](#5-role-3--engineer--gis-editor)
6. [Role 4 — Super Administrator](#6-role-4--super-administrator)
7. [Cross-Cutting System Features](#7-cross-cutting-system-features)
   - 7.1 [Search and filters](#71-search-and-filters)
   - 7.2 [Exporting data (CSV / Excel / PDF / GeoJSON)](#72-exporting-data-csv--excel--pdf--geojson)
   - 7.3 [Uploading files](#73-uploading-files)
   - 7.4 [Working offline on the memorial map](#74-working-offline-on-the-memorial-map)
8. [Troubleshooting & FAQs (all roles)](#8-troubleshooting--faqs-all-roles)
9. [Who to Contact](#9-who-to-contact)
10. [Appendices](#10-appendices)
    - [Appendix A — Page and route reference](#appendix-a--page-and-route-reference)
    - [Appendix B — Contract status lifecycle](#appendix-b--contract-status-lifecycle)
    - [Appendix C — Keyboard shortcuts](#appendix-c--keyboard-shortcuts)
    - [Appendix D — Feature flags and access matrix](#appendix-d--feature-flags-and-access-matrix)

---

# 1. System Overview

## 1.1 What the system does

The **Himlayan Cemetery Management System** is the operations platform for **Himlayan Memorial Park** (Solano, Nueva Vizcaya). It replaces paper records for four connected jobs:

| Module | What it handles |
| --- | --- |
| **Memorial Map** | A public GIS map of every lot, walkway and block, with A\* pathfinding directions to a grave. |
| **Contracts & Payments** | The full lot-issuance workflow: client details, lot assignment, rental computation, payment collection, treasurer/mayor approval, release, and 10-year renewal. |
| **Burials & Deceased Records** | The register of deceased persons, interments and burial history. |
| **Inquiries & Inquirer Form** | Public requests for information, triaged by RCC staff and converted into contracts. |
| **Reports Center** | Registers and aggregates (Contracts, Burials, Deceased, Occupancy, Financial) with CSV/Excel/PDF export. |
| **Engineer GIS Workspace** | Drawing and editing lots, blocks, walkways, entrances and boundaries; uploading reference imagery; importing/exporting GeoJSON. |
| **Administration** | Staff accounts, role permissions, feature flags, site settings, and the immutable audit trail. |

## 1.2 The five user roles

Roles are enforced **server-side**. A user who tries to open a page outside their role sees an **Access Denied (403)** error — hiding a button in the interface is never the only protection.

| Role | Account type | Primary purpose | Main areas |
| --- | --- | --- | --- |
| **Public Visitor / Guest** | No account | Explore availability, find a grave, request information | `/`, `/map`, `/inquiry`, `/inquirer-form` |
| **RCC Memorial Clerk** | `rcc` | Process contracts, payments, burials and reports | `/rcc/*` |
| **Engineer / GIS Editor** | `engineer` | Maintain the cemetery map and lot geometry | `/engineer`, `/engineer/workspace` |
| **Super Administrator** | `super_admin` | Full oversight: accounts, settings, flags, audit | `/admin/*` **plus** everything above |

> **Note:** Super Administrators can open every RCC and Engineer area in addition to the `/admin/*` pages. The RCC and Engineer chapters therefore apply to them as well.

## 1.3 Feature flags: why a page may show "Not Found"

The system can switch whole modules on or off without a code deployment. These toggles live in the **Control Panel** (Super Administrators only).

- A **disabled feature returns HTTP 404 ("Not Found")**, not 403. This is deliberate — a feature that is switched off behaves as if it does not exist.
- If a page loads partially, or one widget in a `Promise.all` batch fails, the usual cause is a single disabled feature behind it.
- A **403 ("Access Denied")** always means a *role* problem, not a feature problem.

**Diagnostic checklist when you see 404:**

1. Ask a Super Administrator to open **Control Panel** and confirm the module toggle is on.
2. Confirm your own role is supposed to have that module (Control Panel → **Role Access Matrix**).
3. If both are correct, reload the page; a stale cached flag clears within one hour or on the next save.

## 1.4 Glossary of terms

| Term | Meaning |
| --- | --- |
| **Lot / Plot** | A single burial space on the map, identified by a plot number. |
| **Block** | A named grouping of lots (e.g. `A-1`). A lot's *Section* is its containing block's label. |
| **Section** | The block label that contains a lot; defaults to a lot-type letter (`A`/`B`/`C`) when the lot is outside every block. |
| **Lessee / Informant / Client** | The living person or family holding the contract. |
| **Deceased Record** | The interred person's record (name, birth, death). |
| **Contract** | The legal issuance document for a lot, numbered `HMC-YYYY-####`. |
| **Rental / Ordinance Price** | The fee computed from the municipal ordinance schedule in force. |
| **OR Number** | Official Receipt number recorded against a payment. |
| **Instalment** | A scheduled partial payment toward a contract balance. |
| **Interment / Burial** | The scheduled or completed placement of a deceased person in a lot. |
| **Renewal** | A new 10-year contract term issued on an existing released contract. |
| **GeoJSON** | The map data interchange format used for export/import and CAD workflows. |
| **RCC** | Records, Contracts & Payments officer — the memorial clerk role. |

---

# 2. Universal Instructions (all roles)

*This chapter applies to everyone with an account. Public visitors without an account skip to [§3](#3-role-1--public-visitor--guest).*

## 2.1 Logging in

1. Open the site and click **Login** in the top-right corner (or go directly to `[YOUR-SITE-URL]/login`).
2. You will see the sign-in screen, headed **"Authorized Personnel Only"** / **"Welcome Back"**.
3. Enter your **Email Address** (your `[name@himlayan.gov.ph]` government address).
4. Enter your **Password**. Click the eye icon to reveal it while typing if needed.
5. Click **Access Dashboard**. The button changes to **Authenticating…** while it works.
6. On success you are taken to your role's home page:
   - Engineer → `/engineer`
   - RCC Memorial Clerk → `/rcc/dashboard`
   - Super Administrator → `/admin/dashboard`

![Login screen with the "Access Dashboard" button](/images/guide/login-screen.png)

**"Sign-in failed" panel:** errors appear in a panel headed **Sign-in failed**. See [§8](#8-troubleshooting--faqs-all-roles) for the meaning of each message.

**⚠️ Lockout policy.** After **5 failed attempts** from the same email + IP combination, sign-in is locked for a short window (1–5 minutes). Wait for the countdown in the message, then try again. Repeated lockouts are written to the audit trail.

> There is intentionally **no self-registration**. Accounts are created by a Super Administrator — see [§2.4](#24-accepting-your-invitation-first-time-sign-in).

## 2.2 Signing in with Google

Available only if your organization has configured Google sign-in.

1. On the login screen, click **Sign in with Google** (below the **or** divider).
2. Choose the Google account whose email **exactly matches** the email on your staff account.
3. Approve the prompt. You return to your role home page.

**Common Google errors:**

| Message | What to do |
| --- | --- |
| "Your email isn't authorized to use this system. Contact an administrator to be added." | A Super Administrator must create your account first. |
| "Google sign-in was cancelled." | Re-run the flow and complete the consent screen. |
| "Your Google sign-in session expired or was interrupted. Please try again." | Start over from **Login**. |
| "Google could not verify the email address of this account." | Use a Google account with a verified email matching your staff email. |
| "Google sign-in is not configured." | An administrator must set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. Contact support. |

## 2.3 Resetting a forgotten password

1. On the login screen, click **Forgot?**
2. On the **"Forgot your password?"** screen, enter your **Email Address**.
3. Click **Email Password Reset Link** (it changes to **Sending Reset Link…**).
4. Open your inbox for that address — and check **Spam/Junk**. The subject is a password-reset email from the system.
5. Click the link in the email. It opens **Reset Password**.
6. Enter **Email**, **Password**, and **Confirm Password**, then click **Reset Password**.
7. You are returned to the login screen with a confirmation. Sign in with your new password.

**Rules and limits:**

- Reset links **expire**. If the page says the token is invalid or expired, request a new link from step 1.
- Password reset requests are rate-limited: **5 per minute** per email/IP, **20 per minute** per IP.
- If the screen shows *"We couldn't send the password reset email right now"* the mail server is unavailable — wait a few minutes and retry, or contact support.

## 2.4 Accepting your invitation (first-time sign-in)

New staff accounts are created by a Super Administrator. If your account uses password sign-in, you receive an invite email.

1. Open the email **"You've been invited to Himlayan Cemetery Management"**.
2. Click **Set your password**. (If it has landed in Spam, ask the administrator to resend or copy the link for you.)
3. The page opens with **"Welcome, [your name]"** and shows the address the invite was sent to.
4. Enter a password that satisfies **all four** rules shown in the live checklist:
   - **At least 8 characters**
   - **One uppercase letter**
   - **One lowercase letter**
   - **One number**
5. Re-type it in **Confirm Password**.
6. Click **Set password & sign in**. You are signed in automatically and taken to your role home page.

**Invite rules:**

| Rule | Value |
| --- | --- |
| Expiry | **24 hours** normally; **1 hour** for Super Administrator accounts |
| Reuse | Single use — opening an already-used link shows *"This invite has already been used. Sign in instead."* |
| Lockout | **5 failed password attempts** permanently locks the invite → *"Too many failed attempts. Contact an administrator."* |
| Resend | A new invite **invalidates** the previous link. |

If you see **"Invite expired"** or **"Invalid invite link"**, contact a Super Administrator and ask them to click **Resend** on your row in **User Accounts**.

## 2.5 Navigating the application

Navigation differs by role because the shells differ.

| Role | Primary navigation |
| --- | --- |
| **Public** | Top bar: **Home Page**, **Interactive Map**, **Inquirer Form** — plus **Login**. |
| **RCC Memorial Clerk** | Left sidebar: **Dashboard**, **Contracts**, **Map**, **Reports**, **Ordinance**. Header context reads **"RCC Staff Workspace"**. |
| **Super Administrator** | Left sidebar: **Dashboard**, **Audit Logs**, **User Accounts**, **Control Panel**, **Settings**. Header context reads **"System Administration"**. |
| **Engineer** | Blue top bar (on all `/engineer` pages) with **Undo**, **Redo**, notifications, account menu, **Logout**. The workspace itself uses on-map panels and a bottom toolbar. |

**Sidebar items disappear when their module is switched off.** A missing item means a disabled feature flag, not a permissions bug — see [§1.3](#13-feature-flags-why-a-page-may-show-not-found).

**Account menu:** click your avatar (or the chevron in the Engineer bar) to reveal your name, email, role badge, **My Profile**, and **Sign Out**.

**Mobile:** the sidebar collapses to a bottom icon bar; the Engineer workspace docks become a **Panels** button.

## 2.6 Notifications

There is **no separate notifications page** — use the **bell icon** in the header.

1. Click the **bell**. A dropdown opens (**Notifications** for RCC/Admin, **"Engineer Alerts"** for Engineers).
2. Click **Mark all read** to clear the unread badge, or click a single item to mark it read.
3. In the RCC/Admin shells, clicking an item also follows its link. (Some links point at `/admin/...`; an RCC clerk opening one receives **Access Denied** — that link belongs to another role.)
4. Notifications refresh about **every 60 seconds**.

**Notification types you may receive:**

| Type | Example title | Who receives it |
| --- | --- | --- |
| `installment_due` | **Installment Due Soon** | RCC, Super Admin |
| `system` (lease) | **Lease Expiring Today** / **Lease Renewal Due Soon** / **Lease Renewal Overdue** | RCC, Super Admin |
| `system` (contract) | **Contract Expiration Soon** / **Contract Expiration Overdue** | RCC, Super Admin |
| `inquiry` | **New Memorial Inquiry** / **New Inquirer Form Submission** | RCC |
| `inquiry` / `occupation` / `burial_reminder` | Shown in the Engineer bell | Engineer |

> **"Clear all" does not delete anything** — it only marks notifications as read. There is no notifications history page; anything time-critical is also emailed.

## 2.7 Account management

Open **My Profile** from the account menu (`/profile`). The page has four sections.

### Profile Details

1. Optionally click **Upload Photo** / **Change Photo** (or **Remove** to clear it). Accepted: JPEG, PNG, WebP, GIF — max **2 MB**.
2. Edit **Name**, **Email**, and **Phone Number** (exactly **11 digits**, e.g. `09171234567`).
3. Click **Save**. You will see **Saved.**

> ⚠️ **Changing your email clears email verification.** You must verify the new address before everything works normally again.

### Sign-In & Security

Two cards:

- **Password** — shows a **Set** or **Not set** badge and *Last changed [date]*. Click **Change password** (or **Set a password** if you currently sign in with Google only).
- **Google** — shows **Linked** / **Not linked**. Click **Link Google** to authorize, or **Unlink** to remove it. You **cannot unlink Google unless a password is already set** (the button is disabled with the hint *"Set a password first"*).

**Changing your password (6-digit PIN flow):**

1. In **Update Password**, enter **Current Password** (if you have one), **New Password**, **Confirm Password**.
2. Click **Save** (or **Set password** for a first-time password).
3. A **Confirmation PIN** modal appears: *"We emailed you a 6-digit PIN. Enter it to finish changing your password. The PIN expires in 10 minutes."*
4. Open your email (check **Spam**), enter the **6-digit PIN** — it auto-submits at six digits — and click **Confirm**.
5. On success you see **Password changed.** **All other sessions are signed out.**

| PIN error | Meaning |
| --- | --- |
| "Invalid PIN." | Typo — request a new change. |
| "PIN has expired. Request a new password change." | More than 10 minutes elapsed. |
| "Too many attempts — please wait a few minutes…" | Rate limit: 10 PIN attempts per 10 minutes. |
| "We couldn't send the verification code." | Mail delivery failure — retry or contact support. |

**Secure Account** (also on this page): click **Secure Account** → confirm. This signs out **every other session**, flags your account to require a password reset, emails you a reset link, and returns you to the login screen.

### Danger Zone

**Delete Account** asks *"Are you sure you want to delete your account?"* and requires your **current password**. Deletion is **irreversible**.

## 2.8 Logging out safely

1. Click your avatar → **Sign Out** (Engineer: click the **Logout** button in the blue bar, or **Logout** in the account dropdown).
2. You are returned to the public site. Your session cookie is invalidated and the event is written to the audit trail as `LOGOUT`.

**Before logging out on a shared workstation:**

- Confirm you are back on the public home page.
- Close the browser window (not just the tab).
- Never leave a session unattended — your name is attached to every action in the audit log.

> **Suspension note:** if your account is suspended mid-session, the next action signs you out with *"Your account has been suspended. Please talk to the administrator."*

---

# 3. Role 1 — Public Visitor / Guest

## 3.1 Role Overview

**Primary purpose.** Explore Himlayan Memorial Park before you ever visit the office: see which lots are open, find the resting place of a relative, get walking directions inside the park, and send a request to the RCC office.

**Permissions.**

| Can do | Cannot do |
| --- | --- |
| ✅ Browse the landing page | ❌ Sign in without an account |
| ✅ Open the Interactive Map and view lot status | ❌ Create, edit or delete any record |
| ✅ Search for a deceased person by name | ❌ See staff-only data (contracts, payments, client details) |
| ✅ Get A\* walking directions to a lot | ❌ Change map geometry |
| ✅ Submit an **Inquiry** or an **Inquirer Form** | ❌ Access any `/rcc/*`, `/admin/*` or `/engineer/*` page |
| ✅ Subscribe via **Stay Updated** (if enabled) | |

No account is required. **All four public tools are feature-flagged** — if a menu item is missing, the flag is off ([§1.3](#13-feature-flags-why-a-page-may-show-not-found)).

## 3.2 Getting Started

You do **not** log in. To reach the system:

1. Open `[YOUR-SITE-URL]`.
2. Read the landing page — the hero reads **"Honoring Lives, Preserving Memories"**, followed by live statistics (**Map visits**, **Available lots**, **Public access**).
3. Use the top navigation to move between **Home Page**, **Interactive Map**, and **Inquirer Form**.

![Public landing page with the top navigation bar](/images/guide/public-landing-page.png)

**If you are staff visiting the public site**, click **Login** (top right) to reach your dashboard.

## 3.3 Core Workflows (Step-by-Step)

### Workflow 1 — Browse the memorial map

1. Click **Interactive Map** (or **Explore the map** on the landing page). The map opens at `/map`.
2. The map draws every lot with a status colour:
   - **Available** (green) — open lot you may request
   - **Occupied** (red) — already interred
   - **Apartment** / **Ground** — the two alternative lot types
   - **Route**, **Border**, **Block** — walkway, cemetery boundary and block labels
3. Click any marker to open its popup.
4. Click **Legend** (bottom-right) to expand the colour key at any time; press **Escape** to close it.
5. Use the zoom control, drag to pan, and switch basemaps (OpenStreetMap Standard / Esri World Imagery (Satellite) / OpenTopoMap) in the bottom-right switcher.

> **Privacy note:** which details appear in a popup (prices, deceased names, birth/death dates, burial schedule) is controlled by the Super Administrator's **Map Visibility** settings. A field you expected to see may be deliberately hidden.

### Workflow 2 — Find a loved one by name

1. On the map, use the search box pinned near the top: type into **"Find a loved one (e.g. Maria, Santos)…"**.
2. Results appear as you type, matching the deceased name.
3. Click **Locate on Map** on the result you want.
4. The map flies to that lot and opens its details.

**If nothing matches:** the name may be spelled differently, the lot may be out of view, or **Deceased Names** visibility may be switched off for this site. Try a surname only, or contact the RCC office through **Inquiry**.

Apartment sections are the vertical stacks, separate from the containing block. New apartments start with four sections from bottom to top: **A, B, C, D**. Open **Enter Lot Details** to adjust the stack count, each section name, and each stack's capacity. Existing occupants prevent removing or overfilling their stack.

For example, apartment 1 in block `NMC-NICHES` contains `NMC-NICHES-1A`, `NMC-NICHES-1B`, `NMC-NICHES-1C`, and `NMC-NICHES-1D`. Duplicating creates apartment 2 with `2A`, `2B`, `2C`, and `2D`, preserving stack labels and capacities. Imported lot references match each full stack number automatically.

### Workflow 3 — Get walking directions to a lot

1. Open the **Interactive Map**.
2. Click the lot you want to visit.
3. In the lot popup, click **Get Directions**.
4. The **Pathfinding Navigator** panel opens with three tabs: **Details**, **Directions**, **Offline**.
5. Stay on **Directions**. The route is computed over the cemetery walkway network (A\* pathfinding).
6. Review the step-by-step list, then click **Start walking** to begin.
7. Click **Collapse** to shrink the panel, or the ✕ to **Close panel**, while you walk.

**Why a route may fail:**

| Message shown | Meaning |
| --- | --- |
| "This cemetery has no pathways mapped yet." | The park's walkways have not been drawn by an Engineer yet. |
| "No pathway node is available." | The nearest entrance/walkway node is missing. |
| "No walkway route reaches this lot." | The lot is isolated from the walkway network. |
| "Pathfinding is unavailable right now." | The map feature is switched off or the service is down. |
| "The routing service did not respond." / "Could not compute a walking route." | Transient server error — retry in a moment. |

> You can also deep-link a destination: `/map?toLat=…&toLng=…` opens the navigator already pointed at those coordinates.

### Workflow 4 — Submit an Inquiry (contact form)

1. Go to **`/inquiry`** (link: **Digital Public Inquiry** on the landing page, or **Ask a question** in **Next Steps**).
2. Fill the form:
   - **Inquirer:** **Last Name \***, **First Name \***, **Middle Name**, **Gender \***, contact number (`09171234567`), email (`you@email.com`)
   - **Deceased (if applicable):** **Last Name \***, **First Name \***, **Middle Name**, **Gender \***
3. Mark any required field you skipped — fields marked `*` are mandatory.
4. Submit the form.
5. On success you receive a confirmation addressed to you and a **reference number**. **Write this down** — it identifies your request.
6. Click **Change Choice** if you picked the wrong entry type and need to restart.

**What happens next:** every RCC clerk is notified (**"New Memorial Inquiry"**), and the request appears in the Contracts inquiry list for triage.

### Workflow 5 — Submit the Inquirer Form (lot request)

Use this when you want to **request lots**, not just ask a question.

1. Go to **`/inquirer-form`** (top nav **Inquirer Form** / **Inquire**, or **Submit the Inquirer Form** on the landing page).
2. Complete **your details**:
   - **Last Name \***, **First Name \***, **Middle Name**, **Gender \***
   - **Address No.**, **Street**, **Municipality \***, **Barangay \*** (both selected from a dropdown, loaded per municipality)
3. Complete the **deceased details**:
   - **Last Name \***, **First Name \***, **Middle Name**, **Gender \***, **Date of Birth**, **Date of Death**
4. Choose the cemetery and the number of lots you need. The page quotes the price for your request (lot pricing comes from the **Ordinance** schedule in force).
5. Attach the **Death Certificate** when asked (accepted: image or PDF — see [§7.3](#73-uploading-files)).
6. Review the summary line, then submit.
7. A confirmation appears: *"Please proceed to the **Himlayan office** carrying the **Death Certificate** and payment for your [lots]."* — read it carefully; it lists exactly what to bring.

**What happens next:** RCC clerks receive **"New Inquirer Form Submission"**. An RCC clerk will review your request and assign an available lot against live contract records, then contact you.

> **You cannot reserve or self-select a specific lot.** Lots are assigned by the RCC office after reviewing your request.

## 3.4 System Features

| Feature | How to use it |
| --- | --- |
| **Search** | The **"Find a loved one"** box on the map searches deceased names. |
| **Filters** | Lot colour = status; the **Legend** chip explains each colour. Super Administrators control which colours are shown. |
| **Export** | Not available to guests. Staff exports are described in [§7.2](#72-exporting-data-csv--excel--pdf--geojson). |
| **File upload** | Only on the Inquirer Form (Death Certificate attachment). |
| **Notifications** | None — you are contacted by phone/email using the details you submit. |
| **Offline use** | The navigator's **Offline** tab keeps directions usable — see [§7.4](#74-working-offline-on-the-memorial-map). |

## 3.5 Account Management

Guests have no profile. If you are a staff member browsing the public site, use [§2.7](#27-account-management).

**To request staff access:** submit an **Inquiry** or contact `[OFFICE CONTACT / PHONE / EMAIL]` — accounts are created by a Super Administrator only.

## 3.6 Troubleshooting & FAQs

| Problem | Solution |
| --- | --- |
| The **Inquirer Form** or **Map** link is missing | The corresponding public tool is switched off by an administrator. Use the other channels or contact the office. |
| Map popups don't show prices/names | **Map Visibility** settings hide them. Contact the office for specifics. |
| "No walkway route reaches this lot." | The walkway network doesn't reach that lot yet. Ask the office for directions. |
| Form won't submit | Check every field marked `*`; required fields are highlighted. |
| "Too many login attempts…" | You are a guest — this means repeated sign-in attempts from your network. Wait out the countdown. |
| My reference number was lost | Submit another **Inquiry** and mention the previous one in your message, or call the office. |
| I found wrong information about a lot | Submit an **Inquiry** with the lot number and what looks wrong. |

**Support:** `[OFFICE PHONE]` · `[OFFICE EMAIL]` · walk in at the Himlayan office during `[OFFICE HOURS]`.

---

# 4. Role 2 — RCC Memorial Clerk

**Role key:** `rcc` · **Workspace:** "RCC Staff Workspace" · **Home:** `/rcc/dashboard`

## 4.1 Role Overview

**Primary purpose.** The RCC (Records, Contracts & Payments) Memorial Clerk is the operational heart of the system: you take a member of the public from *inquiry* to *issued, paid, approved and released contract*, then maintain the records, burials and reports around it.

**Permissions.**

| Can do | Cannot do |
| --- | --- |
| ✅ Full contract lifecycle (create, edit, approve steps, release, renew, delete) | ❌ Create, suspend or delete user accounts |
| ✅ Record payments and additional fees | ❌ Change feature flags, site settings, or the ordinance schedule* |
| ✅ Assign and unassign lots to contracts | ❌ Edit map geometry (Engineer-only) |
| ✅ Triage and delete inquiries | ❌ Open the Audit Logs page |
| ✅ View all five report registers and export them | ❌ Grant yourself another role |
| ✅ View the map (read-only) | ❌ Use the Engineer GIS Workspace |
| ✅ Maintain the **Ordinance** rental schedule* | |

\* *Subject to the Role Access Matrix — a Super Administrator can switch these modules off for your role. Items you cannot see are flagged off, not missing ([§1.3](#13-feature-flags-why-a-page-may-show-not-found)).*

**Modules available to you** (sidebar): **Dashboard**, **Contracts**, **Map**, **Reports**, **Ordinance** — plus **Deceased Records** (which opens inside Reports).

## 4.2 Getting Started

1. Go to `/login` and sign in ([§2.1](#21-logging-in)). Use Google if your account is configured for it ([§2.2](#22-signing-in-with-google)).
2. You land on **`/rcc/dashboard`**, titled **"RCC Dashboard"** with the eyebrow *"Today's processing desk"*.

![RCC Dashboard KPI cards and quick actions](/images/guide/rcc-dashboard.png)

**The dashboard shows six KPI cards:**

| Card | Meaning |
| --- | --- |
| **Needs Action** | Contracts not yet finalised |
| **Awaiting Plot** | No cemetery plot assigned |
| **Awaiting Payment** | Balance outstanding |
| **Awaiting Approval** | Treasurer or mayor signature pending |
| **Ready for Release** | Approved, awaiting issue |
| **Renewals Due** | Renewal period available (turns **gold** when greater than zero) |

**Below them:**

- **Needs attention** — expandable queues ranked **urgent** / **today** / **next**. Each row is a direct link into the contract.
- **Quick actions** — **New Contract**, **Contracts**, **Map**, **Reports**, **Ordinance**, **Deceased Records**.
- **Other queues** — chips for *Instalments due* and *Imported backlog*.
- **Most urgent contracts** and a **recent activity** feed.

**Empty state:** *"All contracts are finalised. Great work!"* — there is nothing queued.

**Dashboard errors:**

- *"You do not have permission to view this dashboard."* → your role lost the **Dashboard** module flag.
- *"Could not load dashboard metrics. Check your connection and retry."* → click **Retry**.

## 4.3 Core Workflows (Step-by-Step)

### The contract lifecycle at a glance

Every contract moves through six stages, shown as a stepper in the workspace:

**Contract → Plot → Payment → Print → Approval → Release**

with **Treasurer** and **Mayor** as the two Approval sub-steps.

Each stage card carries a pill: **Complete**, **Needs Action**, **Not Started**, **Waiting**, or **Historical**. The workspace always displays a **Next Action** banner with a single recommended button — following it is usually the correct move.

**Status values** (the Status chip in the list): **Draft**, **For Plot Assignment**, **Permit Issued**, **Rental Computed**, **Paid**, **Pending Approval**, **Approved**, **Released**, **Cancelled**.

**Term status** (renewal tab): **Active**, **Expiring Soon**, **Expired**, **Renewed**.

---

### Workflow 1 — Create a contract (walk-in)

1. Open **Contracts** in the sidebar (`/rcc/contracts`), or click **New Contract** on the dashboard.
2. Click **Create Contract**. The entry dialog offers two origins: **Walk-in** and **From Inquiry**.
3. Choose **Walk-in**. You are taken to `/rcc/contracts/create`.
4. Complete the three form sections:
   - **Informant / Lessee** — "Client details and contact information": full name, contact number(s) (use **+** to add more), address, email(s).
   - **Deceased Record** — "Details of the deceased to be interred": name, gender, date of birth, date of death.
   - **RCC Details** — "Preparer and collection information": preparer, title, collection/contract terms.
5. Click the submit button at the bottom of the form to save.
6. The new contract opens. It starts at **Draft** with the next action **Complete Contract** or **Assign Plot**.

**Validation:** required fields are highlighted. If a save is rejected, the message appears at the failing field — correct it and click save again.

> ⚠️ A contract cannot be created from an inquiry twice — the system blocks duplicate contracts for one inquiry.

---

### Workflow 2 — Create a contract from an Inquiry

1. Click **Create Contract** on the Contracts page.
2. Choose **From Inquiry**.
3. Search the inquiry list using the box **"Search by name, deceased, or contact…"**.
4. Select the inquiry you want to process. Its data is mapped into the contract form (client, deceased, dates).
5. Review every pre-filled field, correct anything stale, and save.

**Where inquiries come from:** every public submission of `/inquiry` or `/inquirer-form` raises **New Memorial Inquiry** / **New Inquirer Form Submission** notifications for all RCC users and appears in this picker.

---

### Workflow 3 — Import legacy contracts from Excel

Used once, to migrate paper/Excel history.

1. Open **Contracts** → the import entry (or **Reports** → **Import Contracts** tab).
2. Click the upload area: **"Click or Drag & Drop Excel File"**.
   - Accepted: `.xls`, `.xlsx`, `.csv`
   - Need the format? Click **Starter CSV** to download a template.
3. The file is parsed **in your browser**. The modal shows a preview of the first rows (deceased / client / amount).
4. Review the preview. Rows without a deceased name are skipped and reported.
5. Click **Confirm & Import**.
6. On completion you receive counts of created and skipped rows plus any errors.
7. Review the batch under **Reports → Import History** (list, status, row counts, errors). A batch can be deleted there.

**What import creates:** a client, a contract numbered `HMC-YYYY-####` in status **For Plot Assignment**, a payment (if an amount was paid), and a deceased record — each logged against the batch.

**Important:** import is **data migration, not workflow replay**. Imported contracts show their Print/Approval/Release stages as **Historical** (read-only) rather than fabricating signatures. Their **next action is Assign Plot**, described as *"Legacy location: … — assign the correct cemetery plot."*

---

### Workflow 4 — Assign a lot to a contract

1. Open the contract (see Workflow 6) and go to the **Plot Assignment** card.
2. If no lot is assigned, the card shows an alert and the button **Assign Plot**; if one is assigned, the button reads **Change Plot**.
3. Click it. The plot picker opens a minimap of the cemetery with available lots.
4. Select a lot. The card refreshes to show lot details plus a read-only minimap.
5. The contract status moves from **For Plot Assignment** to **Draft** automatically.

**Also available from the list:** use the row's assign/verify actions to mark the assignment **Assigned** or **Verified**.

> **Capacity is enforced.** Assigning beyond a lot's capacity is rejected server-side even if the picker allowed the click. If a pick fails, refresh and choose another lot.

---

### Workflow 5 — Record a payment (and additional fees)

1. Open the contract → **Payment** card. It shows **Total Due**, **Amount Paid**, **Balance**, the payment term, OR number, payment history, and any additional fees.
2. Click **Record Payment**.
3. Fill the modal:
   - **Amount (₱) \*** — e.g. `0.00` placeholder; must be greater than zero
   - **Payment Date \***
   - **OR Number** — e.g. `OR-2026-00001`
   - **Payment Method** — select from the dropdown
   - **Notes** — optional
4. To add a charge at the same time, expand **Add Fee** and enter:
   - **Fee Type**
   - **Amount (₱) \***
   - **Description** — "Optional reason for this fee"
5. Click save.

**Effect:** totals refresh, the balance drops, and — when the payment stage completes — the status auto-advances to **Paid**.

**To correct a payment:** open the payment row and use **Edit**/**Delete** on `/api/payments` equivalents in the workspace. Deletions recompute totals and may roll the status back a step.

**Instalments:** scheduled instalments are visible in the **Financial** report and drive the **Installment Due Soon** notification. Mark an instalment paid by recording a payment against the contract.

---

### Workflow 6 — Open and work in the Contract Workspace

The workspace is the slide-in panel where a single contract is processed.

1. On the **Contracts** page, click a row (deep links `?contract=` / `?workspace=` open it directly).
2. The panel slides in showing:
   - **Header** — contract number, status badge, **Import** pill (for legacy rows), client, plot, contract date, the **Next Action** badge, and the six-step **stepper**.
   - **Next Action banner** — a label, a description and one primary button (e.g. **Complete Contract**, **Assign Plot**, **Record Payment**, **Generate Contract**, **Treasurer approval**, **Mayor approval**, **Ready for release**, **Renew contract**).
   - **Section cards** — **Contract**, **Plot Assignment**, **Payment**, **Document**, **Approval**, **Release**, **Renewal**.
3. Work top to bottom, or simply follow the **Next Action** button.
4. Use **Edit** inside the **Contract** card for small changes, or **Full Edit** to open `/rcc/contracts/{id}/edit` for the complete form.
5. Click ✕ (or **Close**) to leave. Click the trash icon to delete (confirmation shows **Cancel** / **Delete**).

![Contract Workspace showing the stepper and Next Action banner](/images/guide/rcc-contract-workspace.png)

**Section card states:** **Complete**, **Needs Action**, **Not Started**, **Waiting**, **Historical**.

---

### Workflow 7 — Print / generate the contract

1. Go to the **Document** card.
2. Available actions depend on the stage:
   - **Print Preview** — opens the printable contract
   - **Download PDF** — saves a copy
   - **Generate Contract** — "Generate the printable contract and submit for approval."
3. Click **Generate Contract** when the card offers it. The status moves to **Pending Approval**.

> Imported (legacy) contracts never generate — their Document card shows a **Historical Contract** note instead. That is expected.

---

### Workflow 8 — Approve / reject (Treasurer and Mayor verification)

Approval is a **two-signature** sequence: **Treasurer first, then Mayor.**

**To approve:**

1. Open the contract → **Approval** card ("Treasurer and Mayor verification").
2. If the contract is not yet in **Pending Approval**, generate it first (Workflow 7).
3. Click the **Treasurer Verify** action. The card shows *"Ready for mayor verification"*.
4. Click the **Mayor Verify** action. Both timestamps are recorded, the card becomes **Complete**, and the status moves to **Approved**.

**States you will see:**

| Display | Meaning |
| --- | --- |
| "Pending verification" | Waiting for the treasurer step. |
| "Requires treasurer approval first" | Mayor attempted before treasurer. |
| "Ready for mayor verification" | Treasurer signed; mayor outstanding. |

**To reject / undo an approval:** there is no destructive "reject" button — use **Full Edit** to return the contract to an earlier status, or **Cancel** the contract from the list. Both actions are written to the audit trail under your account. For policy-level reversals, escalate to `[SUPER ADMIN / OFFICIAL WHO CAN REVERSE APPROVALS]`.

**Imported contracts** show **Historical Approval** with no buttons — approvals were completed in the legacy record.

---

### Workflow 9 — Finalize and release

1. Complete **Approval** (both signatures, or Historical for imports).
2. The **Release** card ("Finalize and release contract") shows a **Finalize & Release** button / the next action **Ready for release**.
3. Click it. The system:
   - moves the status to **Released**
   - **creates the Burial record** for the deceased
4. The card then shows a released note.

**After release** the **Renewal** card becomes eligible when the term allows.

---

### Workflow 10 — Renew a contract (10-year term)

1. Open a **Released** contract whose term has reached its renewal gate.
2. Go to the **Renewal** card ("Contract term renewal").
3. If not yet due, the card reads *"Renewal available on [date]"* or *"Not currently available"*.
4. If due, click **Renew** (or **Process Renewal** from the Renewals tab). Complete the renewal modal — informant/contact fields are reconfirmed.
5. A **new renewal cycle** opens on the same contract; the term dates advance ten years.

**From the list instead:** open the **Renewals** tab, filter by **Expiring Soon**, **Expired**, **Ready to Renew**, **Locked**, **Not Yet Reminded**, or **No Email on File**, then click **Process Renewal** (or **Open Contract** for anything else).

**Send a reminder:** from the renewal panel use **Send Renewal Reminder** to email the client. Rows with no address appear under **No Email on File** — collect an address first.

---

### Workflow 11 — Cancel or delete a contract

- **Cancel (preferred):** open the contract → change **Status** to **Cancelled** in Full Edit. The contract stays on file and is excluded from active occupancy counts.
- **Delete (irreversible):** workspace → trash icon → **Delete** in the confirmation. **Cancelled** contracts only, and every deletion is audited.

---

### Workflow 12 — Triage inquiries

1. Open **Contracts**. Inquiries are reachable from the inquiry surfaces on that page and via **Deceased Records**/picker flows.
2. Review the submission, then either:
   - **Convert** it with **Create Contract → From Inquiry** (Workflow 2), or
   - **Delete** it — the browser asks *"Delete this inquiry?"* → confirm.
3. Inquiries also appear by lot: an inquiry can be fetched for a specific plot to check whether anyone has asked about it.

---

### Workflow 13 — Maintain the Ordinance schedule

Available only when the **Ordinance** module is enabled.

1. Click **Ordinance** (`/rcc/ordinance`). The page is headed **"Cemetery Lot Rental Schedule"** with the eyebrow *Municipal Ordinance*.
2. Each row is a period: **Year From** and **Year To**. The row with an empty ("open-ended") **Year To** — shown as **Present** — is the ordinance **in force**.
3. To add a new ordinance:
   - Click add, then **type the new ordinance's "Year From" first** — the previous Present period closes automatically. You will see: *"Type the new ordinance's 'Year From' first — the previous Present period will then be closed automatically."*
   - Set **Year To** (leave blank for the current one).
4. Edit rates per row as needed.
5. Click **Save Ordinance Schedule** (shows **Saving…**).
6. A **Confirm Ordinance Change** dialog appears — type the confirmation word or press **Enter** to **Confirm & Save** (**Escape** cancels).

**Why it matters:** rental computation buckets are **Before 2002**, **2002 – 2013**, and **2013 – Present**; the schedule drives **Ordinance Price** on every new contract.

> ⚠️ Only **one** period may be open-ended. Selecting **Present** on one row removes it from any other.

---

### Workflow 14 — Export records for reporting

See [§7.2](#72-exporting-data-csv--excel--pdf--geojson) — all five registers live under **Reports** and export as CSV, Excel, or Print/PDF.

## 4.4 System Features

### Reports Center (`/rcc/reports`)

Two tab rows:

- **Center tabs:** **Reports** · **Import Contracts** · **Import History**
- **Report registers:** **Occupancy** · **Financial** · **Burials** · **Deceased** · **Contracts**

**Shared filter model** — the same filters drive the preview, the summary cards, the CSV, the Excel file, and the printout:

| Filter | Applies to |
| --- | --- |
| Search (`Name, number, OR…`) | All registers |
| **Date from** / **Date to** | Contracts, Financial, Burials |
| **Section** | All registers |
| **Status** | Occupancy, Burials, Contracts |
| **Gender** | Deceased |
| **Lot type** | Occupancy |
| **Plot** | All registers |
| **OR #** | Contracts, Financial |

**Buttons (top-right of every register):**

| Button | Action |
| --- | --- |
| **Print / PDF** | Prints the current filtered view |
| **Export CSV** | Downloads the full filtered result as `.csv` |
| **Export Excel** | Downloads the full filtered result as `.xlsx` |

**Summary cards** differ per register — e.g. Contracts shows *Contracts*, *Total amount due*, *Total paid*, *Outstanding balance*; Burials shows *Burials in range*, *Completed*, *Scheduled*, *Sections*; Deceased shows *Matching records*, *With contracts*, *Male*, *Female*.

**Active filters** are shown as chips labelled **Filters:** with an ✕ to clear. Use **Clear Filters** to reset everything. Empty state: *"No records found — No records match the current filters."*

> The table shows a preview page; **CSV and Excel always re-request the complete filtered set**, so exports are complete regardless of pagination.

### Deceased Records

Opened from **Reports → Deceased** (the old `/rcc/records` URL redirects here).

1. Search with **"Search name, contract no., plot…"**.
2. Filter with **All Genders** / **Male** / **Female**.
3. Read the summary cards: **Total Deceased**, **With Contracts**, **Male**, **Female**.
4. Click a row to open the **Deceased Record Card** (name, gender, date of birth, date of death, record created, contract, client).
5. Export with **Export CSV** or **Export Excel (.xlsx)**.

Columns: **Full Name**, **Gender**, **Date of Birth**, **Date of Death**, **Contract #**, **Client**, **Plot**, **Actions**.

### Map (read-only)

Click **Map** (`/rcc/map`) for the view-only cemetery map — useful for answering "which lot is where?" while on the phone. Geometry edits require an Engineer account.

### Notifications relevant to your role

**Installment Due Soon**, **Lease Expiring/Overdue/Due Soon**, **Contract Expiration Soon/Overdue**, **New Memorial Inquiry**, **New Inquirer Form Submission** — see [§2.6](#26-notifications).

### File uploads

You do not upload files in this role; the public uploads the Death Certificate. See [§7.3](#73-uploading-files) for format rules.

## 4.5 Account Management

Use the shared account flows: [§2.7](#27-account-management) for profile, password (6-digit PIN), Google linking, Secure Account, and deletion; [§2.8](#28-logging-out-safely) for sign-out.

**Role badge on your profile** reads **RCC Staff**.

## 4.6 Troubleshooting & FAQs

| Problem | Cause & solution |
| --- | --- |
| A sidebar item is missing | That module is switched off in the **Role Access Matrix**. Ask a Super Administrator. |
| **404 Not Found** on Contracts/Reports/Ordinance | The `feature_for_role` flag for your role is disabled ([§1.3](#13-feature-flags-why-a-page-may-show-not-found)). |
| **403 Access Denied** | You opened a Super-Admin-only page (e.g. an `/admin/...` notification link). Go back to your own sidebar. |
| **Renew** button unavailable | The 10-year gate has not opened, or the contract isn't Released. Check the Renewal card text: *"Renewal available on [date]"*. |
| **Generate Contract** does nothing / missing | Payment stage must be **Complete**, and imported legacy contracts never generate (Historical). |
| Mayor verify says *"Requires treasurer approval first"* | Complete the treasurer step first — approvals are strictly ordered. |
| Plot assignment fails | Lot capacity exceeded, or the plot was just taken. Refresh and pick another. |
| Import skipped rows | Rows without a deceased name are skipped. Review errors in **Import History**. |
| "No payment / balance wrong" | Delete or edit the offending payment; totals recompute automatically. |
| Renewal email never arrived | Check **No Email on File** filter and add a client email, then resend. |
| Dashboard says permission denied | Your **Dashboard** module flag is off. |
| Page loaded but one panel is empty | A single background API call returned 404 — a disabled flag. Report which panel. |
| A PDF/print button is missing | Print is only offered once the contract is in **Pending Approval** or later (or Historical for imports). |

**Escalation:** `[RCC SUPERVISOR]` → Super Administrator (`[ADMIN CONTACT]`).

---

# 5. Role 3 — Engineer / GIS Editor

**Role key:** `engineer` · **Workspace:** "Engineer Editing Workspace" · **Home:** `/engineer` · **Map:** `/engineer/workspace`

## 5.1 Role Overview

**Primary purpose.** You own the *spatial truth* of the cemetery: every lot, block, walkway, entrance and boundary on the map. The public map, the RCC lot picker, pathfinding, and occupancy reporting all read the geometry you draw here.

**Permissions.**

| Can do | Cannot do |
| --- | --- |
| ✅ Create, edit and delete cemeteries | ❌ Create or manage user accounts |
| ✅ Draw and edit lots (Standard, Apartment, Ground) | ❌ Create/edit contracts, payments or burials |
| ✅ Draw blocks, borders and walkway networks | ❌ Change site settings or feature flags |
| ✅ Place entrances and connect path nodes | ❌ Approve or release contracts |
| ✅ Upload, rotate, fade and delete reference images | ❌ See client financial data (read-only panels aside) |
| ✅ Import CAD layouts, export/import GeoJSON backups | ❌ Alter the audit trail |
| ✅ View contracts & deceased records **for context** inside the inspector | |

**Gated by:** `role:engineer` on every `/engineer/*` route (denials are not audit-logged), plus the **Map Editor** (`map_editor`) module flag and the per-tool **Engineer Tools** flags in the Control Panel.

**Hard rule — never edit these by hand:** A lot's assigned block and its *section* are **derived by the server** from lot coordinates and block polygons. A block drawn over existing lots claims them automatically. Do not attempt to set a block or section manually; move the lot or the block and the assignment updates itself.

## 5.2 Getting Started

### Step 1 — Sign in

Go to `/login` ([§2.1](#21-logging-in)) or click **Login** in the public top bar. You land on **`/engineer`**.

### Step 2 — The Engineer Portal (home screen)

Header shows **"Engineer Portal"** and *"Logged in as [your name]"*. The page is headed **"Cemetery GIS Workspaces"** and lists a card for each cemetery.

- **Filter cemeteries…** — type to narrow the cards.
- **Add a cemetery** card (top-left) — create a new site.
- Each card offers **Toggle Photo / GIS Map**, **Edit Cemetery Details**, and **Delete Cemetery**.
- **"Unassigned plots"** is a client-side bucket for lots not yet placed in a cemetery — not a cemetery row.

**Click a cemetery card** to enter the workspace.

![Engineer Portal cemetery cards](/images/guide/engineer-portal.png)

### Step 3 — The workspace layout

The workspace is a full-screen map. Every control lives in a fixed slot so nothing overlaps:

| Slot | Location | Contents |
| --- | --- | --- |
| Header (blue bar) | Top | **Undo**, **Redo**, **Download Cemetery Status**, notification bell, presence avatars, account menu, **Logout** |
| Dock | Top-left | Tabs: **Cemeteries**, **Layers**, **Images** (collapses to a **Panels** button on small screens) |
| Data menu | Top-right | **Export Data** / **Import Data** disclosure |
| HUD | Top-centre | Connection banner, path status, border-node hint, CAD import errors |
| Inspector | Right | Contextual details for the selected lot / block / path / entrance |
| Toolbar | Bottom-centre | Select/Pan and tools **1–7** |
| Map controls | Bottom-right | Basemap switcher + **Legend** |
| Context menu | On right-click | Plot actions |

![Engineer workspace with labelled slots](/images/guide/engineer-workspace.png)

### Step 4 — Choose a basemap and check the legend

1. Use the basemap switcher (bottom-right): **OpenStreetMap Standard**, **Esri World Imagery (Satellite)**, **OpenTopoMap**.
2. Click **Legend** to expand: **Available**, **Occupied**, **Apartment**, **Ground**, **Entrance**, **Path**, **Border**. Press **Escape** to collapse.

## 5.3 Core Workflows (Step-by-Step)

### Keyboard shortcuts (memorise these)

| Key | Action |
| --- | --- |
| **1** | Standard Plot tool |
| **2** | Apartment Type Plot tool |
| **3** | Ground Type Plot tool |
| **4** | Entrance Node tool |
| **5** | Path tool |
| **6** | Block Border tool |
| **7** | Border tool |
| **A** | Select mode |
| **W** | Pan mode |
| **Ctrl / ⌘ + Z** | Undo (also the header **Undo** button) |
| **Ctrl / ⌘ + Y** | Redo (also the header **Redo** button) |
| **Enter** | Finish the walkway you are drawing (2+ points required) |
| **Escape** | Abandon the path in progress → else cancel block drawing → else clear vertex selection |
| **Delete / Backspace** | Delete the selected vertex; otherwise delete selected lot(s) |

Shortcuts are ignored while you are typing in a field. Tools are also **disabled** when their `tool.engineer.*` flag or layer visibility is off — the button simply does not appear.

> **Path** and **Block** are **click-only** (not draggable) on purpose: a dropped Path would strand a vertex with no edges, and a dropped Block would have no polygon vertices. All other tools can be clicked **or** dragged from the palette onto the map.

---

### Workflow 1 — Add a cemetery

1. From the portal, click **Add a cemetery** (or **Add new cemetery map** in the workspace dock).
2. Fill the dialog:
   - **Name** — e.g. `Solano Memorial Park`
   - **Photo** — **Upload Photo** / **Change**
   - **Location** — type into *"Search barangay, municipality or location…"*; the pin can be **Drag or click map to adjust pin**, or **Click to Lock Pin** for a fixed location (**Location Fixed (Locked)**)
   - **Boundary / GeoJSON** as needed
3. Click **Create & Open GIS** to go straight into the workspace.

**Edit an existing cemetery:** dock → cemetery → edit → change fields → **Save Changes** → the confirmation asks you to **type `UPDATE`** → click **Confirm Update** (press **Escape** to cancel).

**Delete a cemetery:** edit dialog → **Delete** → **type `DELETE`** → **Delete Permanently**. *"Could not delete the cemetery. Nothing was removed."* means dependent data blocked the delete — nothing was lost.

---

### Workflow 2 — Draw a Standard, Apartment or Ground lot

1. Press **1**, **2** or **3** (or click the tool in the bottom toolbar — hover for `Shortcut: Key [n]`).
   - **1 Standard Plot** — plain 18×30 outline
   - **2 Apartment Type Plot** — double box marked "2"
   - **3 Ground Type Plot** — box with a diamond
2. **Place it:** click the map where the lot's origin should go, **or** drag the tool icon from the toolbar and drop it on the map.
3. The plot appears immediately with a status colour.
4. Open the **Inspector** (click the lot) to set its details — see [Workflow 7](#workflow-7--edit-a-lot-in-the-inspector).

**Move a lot:** select it (**A**), then drag. Moving a lot can change which block contains it — the server re-derives **section** automatically.

**Delete one or more lots:** select them → press **Delete** or **Backspace**. Locked layers are skipped. Deleting prompts you to **type `DELETE`** → click **Delete**.

---

### Workflow 3 — Draw a Block

Blocks group lots and give them their **Section** label.

1. Press **6** (Block Border Tool).
2. Click the map to drop polygon vertices around the area. Each click adds a vertex; the preview follows your cursor.
3. Finish the polygon (the block is saved when complete).
4. In the Inspector set:
   - **Block Number / Name** — e.g. `A-1`, `B-2`
   - **Block Color Accent**
   - Review **Polygon Vertices:**, **Plots in Block:**, **Inside Border:**
5. Use **Duplicate** to clone it, or **Delete** to remove it.

**What happens automatically:** every lot whose centre falls inside the polygon is claimed by the block — **whether the block was drawn before or after the lots**. Its `section` is set to the block's label. Press **Escape** mid-draw to cancel the polygon.

**Edit a vertex:** select it, move it, or press **Delete/Backspace** to remove just that vertex (priority over lot deletion).

> ⚠️ Changing a block's *label* changes the **Section** name shown on every lot inside it.

---

### Workflow 4 — Draw a Border (cemetery boundary)

1. Press **7** (Border Tool) and click boundary points around the perimeter.
2. The HUD may show **"Please add border node to a location"** — place the missing node to continue.
3. Border nodes can be moved or deleted afterwards; deleting one requires the cemetery context to be selected.

---

### Workflow 5 — Draw the walkway network (pathfinding)

Walkways power the public A\* directions. The **Path** tool has four modes, shown as tabs in the HUD:

| Mode | What it does | How |
| --- | --- | --- |
| **Draw** | Creates a walkway polyline | *"Click to add points, Enter or Finish Path to save the walkway."* |
| **Node** | Drops a standalone walkway node | *"Click anywhere to drop a standalone walkway node. Connect it afterwards."* |
| **Connect** | Joins two nodes with a routing edge | *"Click one node, then click another to join them with a routing edge."* |
| **Insert** | Splits an edge by adding a node on it | *"Hover a line, then click it to insert a node at that exact point."* |

**To draw a walkway:**

1. Press **5** (Path tool) or select **Draw** mode.
2. Click successive points along the path. A tooltip **"Insert Node Here"** appears when hovering an existing line.
3. Press **Enter** (or click **Finish Path**) to save.
4. Press **Escape** to abandon the draft.

**Select a walkway:** the HUD shows **"Walkway segment selected"** with:

- **Drag Connect** — drag an endpoint onto another node to join
- **Delete Pathway** — remove the segment
- **Connect Nodes…** — connect this node to others
- **Delete Node & Connect Neighbours** — remove a node while keeping the route continuous
- **Disconnect**, **Delete Node** — for individual nodes

> A walkway edge is only a pair of node IDs — **no stored geometry**. Moving a node re-measures every route through it instantly.

**Place an entrance:** press **4** (Entrance Node) and click the gate. Label it (e.g. `Main Entrance`) in the Inspector. Entrances are the natural start point for public directions.

---

### Workflow 6 — Reference images (overlay a scanned plan)

1. Open the dock → **Images** tab (**Reference Images**).
2. Click **+ Add / Upload reference image (PNG/JPG/WebP)** and choose the file.
3. The image is overlaid on the map. Adjust:
   - **Opacity** slider — fade it to trace underneath
   - **Rotate Image** — align a skewed scan (**Rotate Image** tooltip on the handle)
4. Toggle it on/off in the layer list; click **Delete Image** to remove it.

All three dock bodies (**Cemeteries**, **Layers**, **Images**) stay mounted and are hidden with CSS, so unsaved panel state (like an image's opacity) survives switching tabs.

---

### Workflow 7 — Edit a lot in the Inspector

1. Press **A** (Select) and click the lot.
2. The Inspector shows:
   - **Section:** — derived from the containing block
   - **Lot Type:** — Standard / Apartment / Ground
   - **Capacity:**, **Price:** (ordinance price)
   - **Status** — read-only chip: **Available** / **Occupied** / **Full** *(occupied status is managed by contracts & burials, not by hand)*
   - Capacity choice: **Single** / **Family**
   - Size fields: **Width (m)**, **Length (m)**, **Area (sq m)**, **Ordinance Price**
   - **Notes** — *"Describe specific features or directions for this plot."*
   - **Occupants**, **Contracts & Deceased Records** — read-only context
3. Use **Duplicate** to clone, **Delete** (type `DELETE`) to remove.
4. Rows are badged **OCCUPIED** (red) or **OPEN** (green); the panel notes *"Managed by contracts & burials"*.

**Right-click a plot** for the context menu (fixed on screen, works over overlays).

**Delete and redraw a lot:** deleting a plot removes its map geometry and clears its links to contracts and deceased records. Those records, payments, and contract statuses are kept. Their saved lot references are preserved (or filled from the deleted plot when missing). Draw the replacement and set its **plot number** to that reference to match the records again. The replacement has a new internal ID; you do not need to reuse the deleted ID. Matching waits when the number is ambiguous or the replacement has insufficient capacity. Apartment records retain their individual stack references.

---

### Workflow 8 — Manage layers and locks

1. Open the dock → **Layers**.
2. Bulk controls: **Show All**, **Hide All**, **Reset Defaults**.
3. Three columns per layer:
   - **vis** (*Component Visibility*) — show/hide the drawing
   - **tool** (*Tool Visibility*) — enable/disable the drawing tool in the toolbar
   - **lock** (*Layer Lock*) — prevent selection, marquee and deletion
4. Sub-toggles group finer items (border nodes, block fill/outline, plot labels/numbers).

> Locked layers cannot be selected or deleted — if **Delete** seems to do nothing, check the lock.

---

### Workflow 9 — Import a CAD layout

1. Use the **CAD import** button (top area of the workspace).
2. Choose the CAD file. Progress shows while it parses.
3. On success the derived shapes are projected onto the map and plots are created with the note *"Imported from CAD layout ([filename])"*.
4. On failure you get a **HUD banner** explaining why:
   - *"No closed plot shapes found in "[file]"."* — the drawing has no closed polylines forming plot outlines.
   - *"Could not project any shapes from the CAD file."* — coordinates could not be mapped to the cemetery.
   - Click **✕** on the banner to dismiss.

**Tip:** closed, clean polylines import best. Clean up the CAD file first if shapes are missing.

---

### Workflow 10 — Export data (two different exports)

| Export | Where | Contents |
| --- | --- | --- |
| **Download Cemetery Status** | Header menu | *"Exports placed assets as GeoJSON"* for the current cemetery → click **Download** |
| **Export Data** | **Data** menu (top-right) | *"Download every plot, node, connection, and cemetery boundary as a JSON backup"* for **everything** |

Use **Download Cemetery Status** for sharing a single site's state; use **Export Data** as a full backup.

---

### Workflow 11 — Restore from a backup (Import Data)

1. Click **Data** (top-right) → **Import Data**.
2. Choose a `.json` backup (`accept="application/json,.json"`).
3. Read the warning carefully: *"Import map data backup? Records with matching IDs are overwritten; connections are replaced with the backup's sets. This cannot be undone."*
4. Confirm.

**Failures:** *"Import failed. See console for details."* — the file is malformed or not a system backup. Do not hand-edit exported JSON.

> Always **Export Data** immediately before a large import so you have a rollback point.

---

### Workflow 12 — Undo / Redo

- Click **Undo** (tooltip `Undo Action (Ctrl+Z)`) or press **Ctrl/⌘ + Z**.
- Click **Redo** (tooltip `Redo Action (Ctrl+Y)`) or press **Ctrl/⌘ + Y**.
- Undo history covers placement, movement and deletion within the session. It does **not** survive a page reload — export first if unsure.

---

### Workflow 13 — Real-time collaboration

- Other engineers editing the same cemetery appear as **presence avatars** in the header.
- The bell shows **"Engineer Alerts"** — *"Inquiries, lot acquisitions & burials"* — refreshed every 60 seconds. **Mark all read** / **Clear all** only marks them read.

## 5.4 System Features

| Feature | Where | Notes |
| --- | --- | --- |
| **Search** | Portal: **Filter cemeteries…**; dock: location search | Lot search happens on the public map |
| **Filters** | **Layers** panel toggles | Filter what is drawn and what is editable |
| **Export** | Header **Download Cemetery Status**; **Data → Export Data** | GeoJSON and full JSON backup |
| **Import** | **Data → Import Data**; **CAD import** | JSON restore; CAD layout parsing |
| **File upload** | **Reference Images**, cemetery photo | PNG/JPG/WebP |
| **Notifications** | Header bell (**Engineer Alerts**) | 60-second refresh |
| **Shortcuts** | See [Appendix C](#appendix-c--keyboard-shortcuts) | Ignored while typing in a field |

## 5.5 Account Management

The Engineer header has its own account controls:

1. Click the **chevron** (account trigger, `aria-label="Account menu"`).
2. The dropdown shows your **Name** and **Email** (editable inline — click the pencil, edit, **Save**/**Cancel**), plus:
   - **Role: [role]**
   - **Access: Full GIS & Lot Management**
   - **Edit Profile** → `/profile`
   - **Change Password** → opens the 6-digit PIN flow in place ([§2.7](#27-account-management))
   - **Logout**
3. Click your avatar and **Change** to upload a profile photo.

Standard flows (Google linking, Secure Account, deletion) live on `/profile` — [§2.7](#27-account-management).

**Logging out:** click **Logout** in the blue bar or in the dropdown — [§2.8](#28-logging-out-safely).

> The blue navbar appears on **all** `/engineer` pages. On public pages the same bar is white/translucent and shows **Login** (signed out) or a green **Portal** button (signed-in staff).

## 5.6 Troubleshooting & FAQs

| Problem | Cause & solution |
| --- | --- |
| A toolbar tool is missing | Its `tool.engineer.*` flag is off (Control Panel → Engineer Tools), or the layer's **tool** toggle is off, or the layer is hidden. |
| **Delete** does nothing | The layer is **locked** (padlock column) — unlock it first. |
| Shortcuts do nothing | Focus is in an input/textarea — click the map first. |
| Block drawn but lots keep the wrong section | Lot or block may be slightly outside the polygon; move it inside. Section and block derive server-side — never type them. |
| Path won't save | At least **2 points** are required before **Enter** / **Finish Path**. |
| **404** on save | The **Map Editor** (`map_editor`) module flag is disabled — ask a Super Administrator. |
| **403** on `/engineer/workspace` | Your account's role is not `engineer` (or `super_admin`). |
| CAD import banner error | See [Workflow 9](#workflow-9--import-a-cad-layout) — clean the CAD file's closed polylines. |
| Import failed / console error | The JSON is not a system backup. Use an untouched **Export Data** file. |
| "Connecting…" banner persists | Real-time connection lost — your edits may still save, but collaboration and presence are degraded. Reload. |
| Reference image won't upload | Use PNG/JPG/WebP; check file size against `[UPLOAD LIMIT]`. |
| Routes look wrong after moving a node | Edges are node pairs with no stored geometry — confirm both nodes are connected (**Connect** mode). |
| Deleted something by accident | **Ctrl/⌘ + Z** immediately; if the page reloaded, restore the **Export Data** backup. |
| Two engineers overwriting each other | Presence avatars show who is active — coordinate before large edits; export before batch operations. |

**Escalation:** `[ENGINEERING LEAD]` → Super Administrator (`[ADMIN CONTACT]`).

---

# 6. Role 4 — Super Administrator

**Role key:** `super_admin` · **Workspace:** "System Administration" · **Home:** `/admin/dashboard`

## 6.1 Role Overview

**Primary purpose.** You own the platform itself: who has access, which modules are switched on, what the public site publishes, and the audit record of everything that happened. You also retain **full operational access** to RCC and Engineer areas.

**Permissions.**

| Can do | Cannot do |
| --- | --- |
| ✅ Everything an RCC Memorial Clerk can do | ❌ Recover data that was permanently deleted |
| ✅ Everything an Engineer can do | ❌ Edit the audit trail (it is append-only by design) |
| ✅ Create, edit, suspend, reactivate and delete staff accounts | ❌ Exceed the laws/policies your organization has set for approvals |
| ✅ Issue, resend, copy and revoke invite links | |
| ✅ Toggle **every** feature flag (Control Panel) | |
| ✅ Edit site-wide **Administrative Settings** | |
| ✅ Read the full **Audit Logs** | |
| ✅ Manage roles/permissions via the **Role Access Matrix** | |

**Sidebar:** **Dashboard**, **Audit Logs**, **User Accounts**, **Control Panel**, **Settings**.

## 6.2 Getting Started

1. Sign in at `/login` ([§2.1](#21-logging-in)) — Google sign-in is available if configured.
2. You land on **`/admin/dashboard`**.

**Dashboard KPI cards (eight):**

| Card | Reads |
| --- | --- |
| **Total Mapped Plots** | Plots drawn on the GIS map |
| **Plot Utilisation** | Occupancy percentage |
| **Total Collections** | Lifetime peso collections |
| **Contracts** | Contract count |
| **Pending Inquiries** | Awaiting triage |
| **Scheduled Interments** | Burials scheduled |
| **Staff Accounts** | Active accounts |
| **Suspended Accounts** | Suspended accounts |

**Below:** a **PlotStatusChart** donut (Available / Occupied / Full), a **CollectionsChart**, an **attention list** (high-risk security events 24h, blocked access 7d, failed logins 24h, suspended accounts, accounts pending first login), a user-role breakdown (including outstanding/expired invites), and recent audit activity.

**Errors:** *"You do not have permission to view this dashboard."* (role issue) or *"Could not load dashboard metrics. Check your connection and retry."* → click **Retry**.

![Admin dashboard with KPI cards and attention list](/images/guide/admin-dashboard.png)

## 6.3 Core Workflows (Step-by-Step)

### Workflow 1 — Create a staff account

1. Go to **User Accounts** (`/admin/users`).
2. Click **Add Staff Account**. The dialog is titled *"Authorize portal personnel and configure their sign-in method"*.
3. **Account details:**
   - **Full Name**
   - **Position / Title**
   - **Email Address** — must match the Google email if Google sign-in will be used
   - **Phone Number**
4. **Access & sign-in:**
   - **Access Role** — `Super Admin`, `RCC Staff`, `Engineer`, …
   - **Authentication Method** — choose one:
     - **Google only** — signs in with Google; no password
     - **Password (invite link)** — *"Receives an invite email to set their own password."*
     - **Both (Google + password)**
   - Hint shown under the field: *"The user sets their own password. You only authorize their email."*
5. Optional: **Location Address** (defaults from Administrative Settings) and **Institution / Department**.
6. Click **Create Account** (shows **Creating…**).

**What happens next:**

- For password methods the user receives *"You've been invited to Himlayan Cemetery Management"* with a **Set your password** button.
- Invite expiry: **24 hours** normally, **1 hour** for Super Administrator accounts.
- The account appears in the directory with an outstanding-invite indicator.

**Directory summary cards:** **Staff Accounts**, **Suspended Accounts**, **Pending First Login** (*"Authorized but never signed in"*), **Outstanding Invites** (*"Unused password links still valid"*).

---

### Workflow 2 — Resend, copy, or revoke an invite

In **User Accounts**, on the user's row:

| Action | Effect |
| --- | --- |
| **Resend invite** | Issues a new token — **invalidates** any previous link. Toast: `Invite sent to {email}.` |
| **Copy invite link** | Copies the existing valid link. Toast: `Invite link copied for {email}.` |
| **Revoke unused invites** | Kills all outstanding tokens for that user. |

**Copy-link outcomes to expect:**

- `Invite email failed for {email} — copy the link manually.` — SMTP failed but the link exists; hand it over manually.
- *"Link copied, but it points at this machine — the invitee cannot open it. Set INVITE_BASE_URL to your public host."* — the link host is a loopback address. **Fix `INVITE_BASE_URL` before distributing links.**
- **409** — the user already set a password; there is nothing to copy.
- **404** — no valid invite exists; use **Resend**.

> Invites are frequently caught by **Spam** filters. Always confirm receipt, and use **Copy link** as the escape hatch.

---

### Workflow 3 — Suspend, reactivate, or delete a user

1. Open **User Accounts**.
2. **Suspend:** click the suspend action on the row. The user is signed out on their next request with *"Your account has been suspended. Please talk to the administrator."*
3. **Reactivate:** click reactivate on the same row.
4. **Delete:** click delete → a confirmation asks you to **type `DELETE`** (labelled *"Confirm Delete"*) → click **Confirm Delete**.
5. **Edit:** click edit → make changes → confirmation asks you to **type `UPDATE`** (labelled *"Confirm Update"*) → click **Confirm Update**.

> ⚠️ Deleting an account does **not** delete the contracts, payments or audit rows that account created. Prefer **Suspend** for anyone who may return or be audited.

---

### Workflow 4 — Toggle features (Control Panel)

1. Go to **Control Panel** (`/admin/control-panel`), eyebrow *"System Configuration"*, title **"Control Panel"**.
2. Choose a tab:
   - **Role Access Matrix** — per-role permission switches for RCC modules
   - **Public Tools** — *"Toggle which features are available on the public website."*
   - **Map Visibility** — what the public map reveals
3. Flip switches as needed.
4. Click **Save Changes**. If something is pending you will see: *"Unsaved changes will not take effect until you save."*
5. Errors surface as **Error:** *"Failed to load feature configuration."* or *"Failed to save feature configuration."*

**Header stats:** **Public Tools Live** (*Visible on the public website*), **RCC Modules Granted** (*Super Admin always has full access*), **Engineer Tools** (*GIS tools available to engineers*), **Map Layers Shown** (*Details rendered on the public map*).

**Available toggles** (full list in [Appendix D](#appendix-d--feature-flags-and-access-matrix)):

- **Public Tools:** Interactive Map, Inquiry Form, Inquirer Form, Stay Updated / Request Info
- **Map Visibility:** Prices, Deceased Names, Born / Died Dates, Burial Schedule Dates, Available Plots (Green), Occupied Plots (Red)
- **Role Access Matrix (RCC):** Dashboard, Deceased Records, Contracts, Reports, Map (View), Map Editor, Plots Inventory, Pathways Graph, Audit Logs, Ordinance
- **Engineer Tools:** Standard Plot, Apartment Type Plot, Ground Type Plot, Block Border, Entrance Node, Path / Point, Border Point, Select Tool, Pan Tool

> **Disabling a feature makes its pages return 404.** That is intentional. Notify affected staff when you change a flag — a missing sidebar item is the visible symptom.

---

### Workflow 5 — Edit Administrative Settings

1. Go to **Settings** (`/admin/settings`), title **"Administrative Settings"**.
2. The **Cemetery profile** panel holds the public identity: name, address, contact number, opening hours, coordinates — *"Saved to system settings and published to the public site."*
3. The right-hand panel **"Where these values appear"** is a read-only map of each field's effect on the public site and structured metadata.
4. Edit, then save.
5. Use **geocode** (location lookup) if coordinates are needed.

> Blank contact fields are **omitted** rather than printed empty on the public site — leaving a field blank is valid.

These values feed page titles, descriptions, and the contact block on the public website. Clear the application cache (`php artisan cache:clear` in `[TERMINAL/DEPLOY PROCESS]`) if edits don't appear.

---

### Workflow 6 — Review the Audit Logs

1. Go to **Audit Logs** (`/admin/audit`).
2. Read the summary cards: **Total audit events**, **Super admin logins**, **Blocked access**, **Failed logins**.
3. Filter:
   - Search: **"Email, action, module or description…"**
   - **Account:** *All accounts* / *Super Admin* / …
   - **Action:** *All actions* / *User logins only* / *Failed logins* / *Blocked access* / *System & operations*
   - Date range (**from / to**)
   - **Clear Filters** to reset; active filters appear as chips under **Filters:**
4. Read the table: **Timestamp**, **Module**, **Action**, **User Account**, **Description**, **Attempted URL**, **Risk**.
5. Paginate with the pager row, or omit paging for the full listing.

**Empty state:** *"No audit logs match the current filters."*

**Important semantics:**

- The summary cards describe the **whole archive**, not your filtered view.
- The audit trail is **append-only**. Every mutation writes a row — contracts, payments, plots, blocks, path nodes, reference images, settings, logins, profile changes.
- Denied role access writes a **HIGH-risk `ACCESS_DENIED`** row (Engineer denials are deliberately silent).
- Logins are audited once per lockout window, not once per attempt, so a brute-force burst cannot flood the table.

**Investigating a suspected compromise:** filter **Action → Failed logins**, then **Blocked access**, then search the suspect email. Cross-reference **Attempted URL** and **Risk**.

---

### Workflow 7 — Operate the RCC and Engineer areas

Because you hold every role, the workflows in [§4](#4-role-2--rcc-memorial-clerk) and [§5](#5-role-3--engineer--gis-editor) apply to you unchanged. Use them for break-glass fixes (e.g. releasing a contract the clerk cannot complete).

**Two cautions:**

1. Your actions are audited under **Super Admin**, which is more visible than a clerk's — annotate context with the description fields where available.
2. Opening an Engineer tool requires the Engineer Tools flags to be on; they are visible in the Control Panel.

## 6.4 System Features

| Feature | How |
| --- | --- |
| **Search** | Audit search box; directory search on User Accounts; all RCC searches |
| **Filters** | Audit (account/action/date), Reports (all registers), Contracts (status/renewal) |
| **Export** | Reports → **Export CSV** / **Export Excel** / **Print / PDF**; Engineer → GeoJSON/JSON |
| **File upload** | Invite flow has none; Engineer reference images and public Death Certificate use [§7.3](#73-uploading-files) |
| **Notifications** | Header bell — **Notifications** with **Mark all read** ([§2.6](#26-notifications)) |
| **Feature flags** | Control Panel → **Save Changes** |
| **Site settings** | Administrative Settings → save |

## 6.5 Account Management

Shared flows: [§2.7](#27-account-management) (profile, password with 6-digit PIN, Google link/unlink, Secure Account, Danger Zone) and [§2.8](#28-logging-out-safely).

**Super Admin specifics:**

- Your invite/password emails are the most sensitive in the system — treat any "your account" email as phishing-adjacent unless you initiated it.
- **Secure Account** is the fastest way to evict other sessions if you suspect misuse.
- Because Super Admin invite links expire in **1 hour**, always keep **Copy link** ready rather than relying on the email.

## 6.6 Troubleshooting & FAQs

| Problem | Cause & solution |
| --- | --- |
| "Failed to save feature configuration." | A validation conflict (e.g. duplicate Present period elsewhere). Correct and retry; check `storage/logs/laravel.log` via `[ADMIN/DEV CONTACT]`. |
| A staff member sees 404 | Their **Role Access Matrix** entry is off, or the public tool flag is off. |
| A staff member sees 403 | They opened an admin-only URL. Confirm their **Access Role**. |
| Invite email never arrived | Check Spam, then **Resend**. If still failing, **Copy link**. If the copy warns about a loopback host, fix `INVITE_BASE_URL`. |
| "Invite expired" complaints | Links last 24h (1h for admins) — resend. |
| "Too many failed attempts. Contact an administrator." | Invite locked after 5 wrong passwords → **Resend** to reissue. |
| Settings edits don't show publicly | Cache hasn't cleared — run `php artisan cache:clear` or wait up to 1 hour. |
| Audit page is slow / huge | Narrow with date range and filters; use pagination. |
| Dashboard metric looks stale | Reload; if it persists, check `[ADMIN/DEV CONTACT]` for queue/scheduler health. |
| A scheduled reminder didn't send | Verify the scheduler is running (`php artisan schedule:work`) — see the internal runbook at `[RUNBOOK URL]`. |
| Login lockouts piling up | Expected after 5 failures per email+IP; review **Failed logins** in Audit Logs. |
| Account suspended message in error | The user was suspended mid-session — reactivate in **User Accounts**. |

**Escalation:** `[YOUR ORGANIZATION'S IT / DEVELOPMENT CONTACT]` for infrastructure, mail delivery, and database issues.

---

# 7. Cross-Cutting System Features

*Behaviour shared by every role. Role-specific notes are in the role chapters.*

## 7.1 Search and filters

**The pattern is identical everywhere:** a search box, one or more dropdown filters, an active-filter chip row, and a **Clear Filters** button.

**Standard behaviour:**

1. Type in the search box — results update as you refine (a short pause avoids re-querying on every keystroke).
2. Choose filter values from the dropdowns. Multiple filters combine (AND).
3. Active filters render as chips under **Filters:** — click the **✕** on a chip to remove just that one, or **Clear Filters** to reset everything.
4. **Changing any filter returns you to page 1.**
5. Empty state: *"No records match the current filters."* with a **Clear Filters** shortcut.

**Where it applies:**

| Area | Search box | Filters |
| --- | --- | --- |
| Contracts | client/deceased/contract search | Status chips, renewal filter chips, tabs |
| Reports (all 5 registers) | `Name, number, OR…` | Date from/to, Section, Status, Gender, Lot type, Plot, OR # |
| Deceased Records | `Search name, contract no., plot…` | Gender |
| Audit Logs | `Email, action, module or description…` | Account, Action, date range |
| User Accounts | directory search | Role / status `[if present]` |
| Engineer portal | `Filter cemeteries…` | — |
| Public map | `Find a loved one (e.g. Maria, Santos)…` | Status via legend/colours |

> **Remember:** exports use the *same* filter state. Always verify the chip row before exporting.

## 7.2 Exporting data (CSV / Excel / PDF / GeoJSON)

| Button | Format | Where |
| --- | --- | --- |
| **Export CSV** | `.csv` | Reports registers, Deceased Records |
| **Export Excel** / **Export Excel (.xlsx)** | `.xlsx` | Reports registers, Deceased Records |
| **Print / PDF** | Browser print dialog → "Save as PDF" | Reports registers |
| **Starter CSV** | `.csv` template | Contract import modal |
| **Download Cemetery Status** | `.geojson` | Engineer header menu |
| **Export Data** | `.json` full backup | Engineer **Data** menu |
| **Generate Contract** → **Download PDF** | `.pdf` contract | Contract Workspace → Document |

**How to export a filtered dataset correctly:**

1. Apply your filters and confirm the **Filters:** chips.
2. Confirm the record count/summary cards look right.
3. Click **Export CSV** or **Export Excel**.
4. **The preview shows one page; the file contains every matching row** — exports re-request the complete filtered set server-side.
5. Open the download from your browser's download bar.

**Print/PDF:**

1. Click **Print / PDF**.
2. In the browser dialog choose destination **Save as PDF** (or a printer).
3. The printout reflects the **current filtered view only**.

**GeoJSON (Engineer):** header → **Download Cemetery Status** → **Download** for one cemetery; **Data → Export Data** for the whole dataset.

> ⚠️ **Export before any import.** The JSON import overwrites matching records and cannot be undone.

## 7.3 Uploading files

| Upload | Where | Accepted | Limit |
| --- | --- | --- | --- |
| Death Certificate | Public Inquirer Form | Image or PDF | `[10 MB]` * |
| Profile photo | `/profile`, Engineer account menu | JPEG, PNG, JPG, WebP, GIF | **2 MB** |
| Reference image | Engineer workspace → **Images** | PNG, JPG, WebP | `[10 MB]` * |
| Cemetery photo | Engineer portal / Add Cemetery | Image | `[10 MB]` * |
| Legacy contract sheet | Reports → Import Contracts | `.xls`, `.xlsx`, `.csv` | `[5 MB]` * |
| GeoJSON backup | Engineer **Data → Import Data** | `.json` | `[10 MB]` * |

\* *Limits marked `[ ]` are deployment-specific — confirm against your installation.*

**General rules:**

1. Click the upload area or drag a file onto it. The control usually shows **"Click or Drag & Drop…"**.
2. Wait for the preview/thumbnail before saving.
3. Files are rejected with a message if the type or size is wrong — adjust and retry.
4. Never upload a file containing personal data you are not authorized to process.

> `POST /invite/{token}` and broadcast endpoints are deliberately outside the API rate limiter; most `/api` calls allow `[N]` requests per minute per account. If you see **429**, wait a moment and try again — the app does not auto-retry rate-limited requests.

## 7.4 Working offline on the memorial map

The public **Pathfinding Navigator** has an **Offline** tab designed for use inside the park where connectivity is poor.

1. Open `/map` while you still have signal.
2. Select your destination lot → **Get Directions**.
3. Open the **Offline** tab and save/print the instructions before entering a dead zone.
4. The **Details** tab keeps lot information visible without further requests.

**If a route fails**, see the reason table in [Workflow 3 of §3.3](#workflow-3--get-walking-directions-to-a-lot).

---

# 8. Troubleshooting & FAQs (all roles)

## 8.1 Error message reference

| You see | Meaning | What to do |
| --- | --- | --- |
| **These credentials do not match our records.** | Wrong email or password | Retry carefully, or reset via **Forgot?** |
| **Too many login attempts. Please try again in N seconds.** | 5 failed attempts per email+IP | Wait for the countdown, then retry |
| **Sign-in failed** (panel) | Any login rejection — read the line beneath it | Follow the specific message |
| **Your account has been suspended. Please talk to the administrator.** | The account is marked inactive | Contact a Super Administrator |
| **Your email isn't authorized to use this system.** | No staff account for that Google email | Ask an admin to create your account |
| **Google sign-in was cancelled.** | Consent screen dismissed | Start over |
| **Google sign-in is not configured.** | Missing `GOOGLE_CLIENT_ID`/`SECRET` | Report to `[ADMIN/DEV CONTACT]` |
| **Access Denied (403)** | Role violation | You opened another role's page — use your own sidebar |
| **Not Found (404)** on a known page | Feature flag disabled | Ask a Super Administrator to check the Control Panel |
| **429 Too Many Requests** | Rate limit | Wait a few seconds, then try again |
| **Invalid invite link / expired / already used / locked** | Invite problem | Ask an admin to **Resend** |
| **Invalid PIN. / PIN has expired.** | Password-change PIN wrong or >10 min old | Request a new password change |
| **We couldn't send the … email right now.** | SMTP failure | Retry in a few minutes; report if persistent |
| **Saved. / Password changed. / Password set.** | Success (not an error) | Continue |
| **Unsaved changes will not take effect until you save.** | Pending flag edit | Click **Save Changes** |
| **Link copied, but it points at this machine…** | Invite host is loopback | Admin must fix `INVITE_BASE_URL` |
| **Could not load … metrics. Check your connection and retry.** | Transient API failure | Click **Retry** |

## 8.2 Frequently asked questions

**Q — I can't find a page that used to be there.**
The sidebar is generated from feature flags. A missing entry means a module was switched off (Control Panel), not that you lost permissions — unless you also get 403, which is role-related.

**Q — Why does export show more rows than the screen?**
The table is paginated; exports always fetch **all** matching rows. That is correct behaviour.

**Q — Where did a deleted contract/burial go?**
Deletion is permanent. The audit trail records *who* deleted *what* and when — an administrator can search **Audit Logs** for it.

**Q — Can I undo an action?**
Only the Engineer workspace has **Undo** (Ctrl/⌘ + Z). Everywhere else, corrections are made by editing the record.

**Q — Someone else's changes appeared on my screen.**
Engineer presence is real-time by design; check the header avatars. Otherwise reload.

**Q — Why do I get a 404 on a link from a notification?**
Notification links can point at another role's area, or at a disabled feature. Navigate via your own sidebar instead.

**Q — Is my activity monitored?**
Yes. Every mutation, login, denial and export is written to an append-only audit log with your account name, timestamp, URL and risk level.

**Q — How do I report a bug?**
Email `[BUG REPORT ADDRESS]` with: page URL, exact error text, time, screenshot, and your role. Attach the browser console if you can.

**Q — Which browser should I use?**
Current **Chrome**, **Edge**, **Firefox** or **Safari**. Clear the cache if the UI looks stale after a deployment.

---

# 9. Who to Contact

| Need | First contact | Escalates to |
| --- | --- | --- |
| Public questions, lot requests, visits | Himlayan office — `[OFFICE PHONE]` · `[OFFICE EMAIL]` · `[OFFICE HOURS]` | RCC Supervisor `[NAME]` |
| Contract / payment / burial issue | RCC Supervisor `[NAME / CONTACT]` | Super Administrator `[NAME]` |
| Map geometry, wrong lot position, missing walkway | Engineering Lead `[NAME]` | Super Administrator `[NAME]` |
| Password reset, invite, locked account | Super Administrator `[NAME]` | `[IT / DEV CONTACT]` |
| Feature switched off, settings change | Super Administrator `[NAME]` | `[IT / DEV CONTACT]` |
| Bug, outage, slow performance | `[BUG REPORT ADDRESS]` | `[IT / DEV CONTACT]` |
| Suspected account compromise | Super Administrator — **immediately** | `[SECURITY CONTACT]` |
| Data protection / record removal request | `[DATA PROTECTION OFFICER / ROLE]` | `[LEGAL / LGU CONTACT]` |

**Include in every report:** your role, the exact page URL, the exact error text, the time (with time zone), and a screenshot.

---

# 10. Appendices

## Appendix A — Page and route reference

### Public (no account)

| URL | Page |
| --- | --- |
| `/` | Landing page |
| `/map` | Interactive Memorial Map |
| `/inquiry` | Inquiry contact form |
| `/inquirer-form` | Inquirer Form (lot request) |
| `/login` | Sign in |
| `/forgot-password` | Request a password reset |
| `/reset-password/{token}` | Set a new password |
| `/invite/{token}` | Accept an account invitation |
| `/robots.txt`, `/sitemap.xml` | SEO files |

### RCC Memorial Clerk (`role:rcc`)

| URL | Page |
| --- | --- |
| `/rcc/dashboard` | RCC Dashboard |
| `/rcc/contracts` | Contracts (list, renewals, deceased records) |
| `/rcc/contracts/create` | Create contract (Walk-in / From Inquiry) |
| `/rcc/contracts/{id}/edit` | Full edit |
| `/rcc/reports` | Reports Center |
| `/rcc/map` | Map (view-only) |
| `/rcc/ordinance` | Cemetery Lot Rental Schedule |
| `/rcc/records` | *redirects to* Reports → Deceased |
| `/rcc/documents` | *redirects to* Reports → Contracts |

### Engineer (`role:engineer`)

| URL | Page |
| --- | --- |
| `/engineer` | Engineer Portal (cemetery list) |
| `/engineer/workspace` | GIS Editing Workspace |

### Super Administrator (`role:super_admin`)

| URL | Page |
| --- | --- |
| `/admin/dashboard` | Administration dashboard |
| `/admin/audit` | Audit Logs |
| `/admin/users` | Staff User Accounts |
| `/admin/control-panel` | Control Panel (feature flags) |
| `/admin/settings` | Administrative Settings |
| `/profile` | My Profile (all roles) |

> Legacy short URLs (`/contracts`, `/reports`, `/audit`, `/users`, `/settings`, `/ordinance`, …) redirect to their `/rcc/…` or `/admin/…` equivalents.

## Appendix B — Contract status lifecycle

```
For Plot Assignment ──(plot assigned)──► Draft
Draft ──(contract + plot complete)──► Rental Computed
Rental Computed ──(payment recorded)──► Paid
Paid ──(Generate Contract)──► Pending Approval
Pending Approval ──(Treasurer, then Mayor verify)──► Approved
Approved ──(Finalize & Release)──► Released
Released ──(after 10-year term, Renew)──► new cycle (Paid)

Any status ──(Full Edit)──► Cancelled
```

**Automatic advances:** assigning a plot, completing contract+plot data, and recording a payment each advance the status one step. Generating and approving are explicit button clicks.

**Separate renewal status** (for renewals): active → expiring soon (≤ 5 months) → expired → renewed.

**Stage pills in the workspace:** **Complete** · **Needs Action** · **Not Started** · **Waiting** · **Historical**.

**Next-action priority (first match wins):** Complete Contract → Assign Plot → Record Payment → Generate Contract → Treasurer approval → Mayor approval → Ready for release → Renew contract.

**Legacy imports** skip Generate/Approval entirely and display those stages as *Historical*.

## Appendix C — Keyboard shortcuts

### Engineer GIS Workspace

| Key | Action |
| --- | --- |
| `1` | Standard Plot tool |
| `2` | Apartment Type Plot tool |
| `3` | Ground Type Plot tool |
| `4` | Entrance Node tool |
| `5` | Path tool (Draw / Node / Connect / Insert modes) |
| `6` | Block Border tool |
| `7` | Border tool |
| `A` | Select mode |
| `W` | Pan mode |
| `Ctrl` / `⌘` + `Z` | Undo |
| `Ctrl` / `⌘` + `Y` | Redo |
| `Enter` | Finish the current walkway (≥ 2 points) |
| `Escape` | Cancel path draft → cancel block drawing → clear vertex |
| `Delete` / `Backspace` | Delete selected vertex, else selected lot(s) |

### Everywhere

| Key / gesture | Action |
| --- | --- |
| `Enter` in a confirm dialog | Confirm (e.g. Ordinance **Confirm & Save**) |
| `Escape` in a modal | Cancel / close |
| Click outside a dropdown | Close it |
| Drag & drop onto an upload zone | Attach the file |

> Shortcut numbers match the badge printed on each toolbar button and its tooltip (`Shortcut: Key [n]`).

## Appendix D — Feature flags and access matrix

### Public tools (`feature.*`)

| Key | Label | Effect when off |
| --- | --- | --- |
| `feature.map` | Interactive Map | `/map` and public map APIs return 404 |
| `feature.inquiry` | Inquiry Form | `/inquiry` unavailable |
| `feature.inquirer_form` | Inquirer Form | `/inquirer-form` unavailable |
| `feature.stay_updated` | Stay Updated / Request Info | Newsletter/request-info box hidden |

### Map visibility (`map.show_*`)

| Key | Label |
| --- | --- |
| `map.show_prices` | Prices |
| `map.show_deceased_names` | Deceased Names |
| `map.show_dates` | Born / Died Dates |
| `map.show_burial_schedule` | Burial Schedule Dates |
| `map.show_available` | Available Plots (Green) |
| `map.show_occupied` | Occupied Plots (Red) |

### RCC role modules (`role.rcc.*`)

| Key | Label |
| --- | --- |
| `role.rcc.dashboard` | Dashboard |
| `role.rcc.records` | Deceased Records |
| `role.rcc.contracts` | Contracts |
| `role.rcc.reports` | Reports |
| `role.rcc.map` | Map (View) |
| `role.rcc.map_editor` | Map Editor |
| `role.rcc.plots` | Plots Inventory |
| `role.rcc.pathways` | Pathways Graph |
| `role.rcc.audit` | Audit Logs |
| `role.rcc.ordinance` | Ordinance |

*Super Administrators always have every module.*

### Engineer tools (`tool.engineer.*`)

| Key | Label | Description |
| --- | --- | --- |
| `tool.engineer.standard` | Standard Plot | Draw a standard burial plot |
| `tool.engineer.apartment` | Apartment Type Plot | Multi-level plot |
| `tool.engineer.ground` | Ground Type Plot | Ground-type plot |
| `tool.engineer.block` | Block Border | Cemetery block polygon |
| `tool.engineer.entrance` | Entrance Node | Cemetery entrance |
| `tool.engineer.point` | Path / Point | Walkway node |
| `tool.engineer.border` | Border Point | Boundary point |
| `tool.engineer.select` | Select Tool | Select and inspect |
| `tool.engineer.pan` | Pan Tool | Navigate the map |

### Semantics

- **Missing row = enabled.** Only an explicit disabled row turns a feature off.
- **Disabled feature → 404.** **Wrong role → 403.**
- Changes are cached for up to one hour; saving a flag clears the cache immediately.

---

*End of guide. Found an error or something unclear? Email `[FEEDBACK ADDRESS]` with the section heading and we will correct it.*

