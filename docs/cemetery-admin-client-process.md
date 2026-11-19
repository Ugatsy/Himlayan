# Cemetery Admin ↔ Client — End-to-End Process

This document describes how a Cemetery Admin works with a client from first contact to a completed burial, using the Himlayan Memorial Park system.

## Roles involved

| Role | Access |
| --- | --- |
| **Public visitor / client** | Public website (`/map`, `/inquiry`, `/inquirer-form`) |
| **Cemetery Admin** | Admin portal — Dashboard, Deceased Records, Contracts (incl. payments), Burial Permits, Reports, Map, Ordinance |
| **Super Admin** | Everything, including User Accounts and Audit Logs |
| **Engineer** | GIS / map editor workspace only |

## 1. Client side (public website)

1. The visitor explores the **Interactive Map** (`/map`) to browse plots, search for a deceased loved one, and get turn-by-turn walking directions from the entrance to a grave.
2. A visitor submits a general **inquiry** at `/inquiry`, or the structured **Inquirer Form** at `/inquirer-form` (cemetery, personal + deceased details, Certificate of Death).

> Notes:
> - Public submissions create an `inquiries` row with `status = pending` and notify the Cemetery Admin role.
> - `id_number` is set to `PENDING` until the Cemetery Admin confirms the client's identity.

## 2. Cemetery Admin intake — reviewing inquiries

1. Log in to the admin portal. The **Dashboard** (Cemetery Admin Workspace) shows contract queues and outstanding balances.
2. Open **Contracts** to pick up the inquiry as a contract draft — the inquiry picker there lists unconverted inquiries, and converting one links `contracts.inquiry_id` and creates the matching `deceased_records` row.

## 3. Contract registration & approval (the core flow)

In **Contracts**:

1. **Create / edit a contract** with the client, choosing one of:
   - a memorial **lot** (`plot_id`),
   - an originating **inquiry** (`inquiry_id`),
   - or **no plot** for a plain service contract.
2. Fill the Cemetery Admin details:
   - contract type (`new` / `renewal`),
   - ordinance period (`pre_2002` / `2002_2013` / `2013_present`),
   - lot type (`individual` / `family`), lot area (sqm), dimension,
   - total amount, payment type (`cash` / `installment`),
   - for installment, the **number of installments** (2–60) — the system generates the monthly schedule,
   - death certificate number (if any),
   - **AF-51** number and date (official receipt reference).
3. The contract list shows plan / niche badges, financial totals, deed status, and **Treasurer ✓ / Mayor ✓** approval badges.
4. **Verify the signatures** in order:
   - **Verify Treasurer** → `POST /api/contracts/{id}/approve-treasurer`
   - **Verify Mayor** → `POST /api/contracts/{id}/approve-mayor`
   - Each approval records the timestamp and **notifies the client** (`ContractApproved`).
5. Use the **detail modal** to print the Himlayan Memorial Park Deed, review the installment schedule, and see approval timestamps.

## 4. Payments & installment collection

In **Payments**:

1. Record each payment with amount, method (`cash` / `installment`), receipt number, and **AF-51 number**.
2. For installment contracts, the payment is **auto-allocated** across the oldest unpaid schedules first (marked `paid` / `partial` with `paid_at`). The clerk sees the installment schedule and remaining balance before saving.
3. Each payment **notifies the client** (`PaymentReceived`) and refreshes the contract totals.

> Automated follow-up: `reminders:installment` (daily 08:00) notifies Cemetery Admin/staff/super admin users via the bell and the client via `InstallmentReminder` when an installment is **due in 3 days**.

## 5. Burial record creation

The standalone Burial Scheduling calendar is retired. A `burials` row is now written automatically by **`POST /api/contracts/{id}/finalize`** (`ContractController::finalize()`), which stamps `burial_status = 'completed'`, `burial_date = now()`, the deceased details, and the plot/section — plot occupancy is contract-driven, never written by hand. The `burials` table is still read by the public Memorial Map and the Reports module.

## 6. Burial permit (AF-58)

In **Burial Permits**:

1. **Issue a permit** against a contract: deceased, date of birth/death, death certificate number, permit fee, notes. The system assigns an `AF58-XXXXXX` permit number and records the issuer.
   - The client is notified with **BurialPermitIssued**.
2. **Compute rental** for renewals using the Cemetery Admin rental computation (new-lot fee vs. ordinance-period renewal rates) before finalizing.
3. **Print** the official AF-58 form (view & print modal).
4. Track the lifecycle: `issued` → `used` / `cancelled`.

## 7. Communicating with clients

In **Client Notifications**:

- Compose a **database** or **mail** notification to any registered client and track its status (`sent` / `failed`).

**Staff notification bell** (top-right of every admin page):

- Polls the Cemetery Admin's own notifications (`/api/user-notifications`).
- Clicking an unread item marks it read and jumps to the linked page (e.g. `/admin/contracts`).

## 8. Recording client feedback

In **Client Feedback**:

- Record feedback against a contract: rating (1–5) and comments. Useful for the Cemetery Admin to log a client's experience for reports.

## 9. Reports

In **Reports**, the Cemetery Admin views summary reports for the memorial services operation.

---

## Client notification timeline (automatic)

| Event | Notification sent to client |
| --- | --- |
| Contract verified by Treasurer | `ContractApproved` (treasurer) |
| Contract verified by Mayor | `ContractApproved` (mayor) |
| Payment recorded | `PaymentReceived` |
| Burial permit issued | `BurialPermitIssued` |
| Installment due in 3 days | `InstallmentReminder` (daily 08:00) |

## Scheduled background jobs

| Command | Schedule | Effect |
| --- | --- | --- |
| `reminders:installment` | daily 08:00 | Staff bell notifications + client reminder for installments due in 3 days |
| `reminders:renewal` | monthly 1st 08:30 | Lease-expiry renewal reminders for plots in the window |
| `reminders:contract-term` | daily 09:00 | Contract term expiry reminders |

---

## Quick reference — key API endpoints (Cemetery Admin workflows)

| Action | Endpoint |
| --- | --- |
| List / create contracts | `GET/POST /api/contracts` |
| Verify Treasurer / Mayor | `POST /api/contracts/{id}/approve-treasurer` / `approve-mayor` |
| List / record payments | `GET/POST /api/payments` |
| Attach / detach a plot on a contract | `POST /api/assign-plot/{contract}/assign` / `unassign` |
| Finalize (writes the burial record) | `POST /api/contracts/{id}/finalize` |
| Convert an inquiry to a contract | `POST /api/contracts` with `inquiry_id` |
| List / drop unconverted inquiries | `GET /api/inquiries`, `DELETE /api/inquiries/{id}` |
| Issue burial permit | `POST /api/contracts/{contract}/burial-permit` |
| Cemetery Admin notifications (bell) | `GET /api/user-notifications`, `POST .../{id}/read`, `POST .../read-all` |
