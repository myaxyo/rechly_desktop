# Design Document: Partial payments for invoices

- **Status:** Plan only. Nothing in this document is implemented.
- **Target product:** Rechly Desktop
- **Issue:** #37, second part. The first part (a payment date for every paid invoice) is done and is the base for this plan.
- **Related:** `docs/PRODUCT_RULE.md`, `src/invoiceRules.ts`, `src/invoiceValidation.ts`, `src/invoicePayment.ts`, `src/dunning.ts`, `ui/skonto.js`, `ui/taxReports.js`, `ui/insights.js`

---

## 1. Goal and scope

A customer pays an invoice in two or more parts. The user wants to record each amount with its date, see what is still open, and remind the customer about the rest only.

In scope: several payments per invoice, the open amount everywhere it is shown, reminders, Skonto, GiroCode and the tax reports.

Not in scope:

- Instalment plans with several due dates.
- Refunds and partial payouts of credit notes.
- Writing off a rest as a bad debt (§ 17 Abs. 2 Nr. 1 UStG).
- Bank import. `docs/PRODUCT_RULE.md` gives bank matching to the web app.

## 2. How it works today

An invoice is `draft`, `sent` or `paid`. Paid means paid in full on `paid_at`, less `skonto_taken` when the customer deducted the Skonto. Two things look similar and must stay separate:

| | `prepayments` (exists) | `payments` (new) |
|---|---|---|
| When | Money received **before** the invoice was issued | Money received **after** it was issued |
| Part of the document | Yes: printed, in the e-invoice (BT-113), locked once issued | No: a record about the invoice, like a reminder |
| Changes the amount due (BT-115) | Yes | No |

An issued invoice must not change. A later payment therefore never goes into `prepayments`, the document totals or the e-invoice file.

## 3. Data model

```ts
/** Money received for an issued invoice. Not part of the document. */
interface InvoicePayment {
    id: string;
    /** Day the money arrived, YYYY-MM-DD, local calendar day. */
    date: string;
    /** Amount received in EUR, more than 0, at most two decimals. */
    amount: number;
    /** Optional note, for example the reference of the transfer. Max. 200 characters. */
    note?: string;
}

interface Invoice {
    payments?: InvoicePayment[]; // oldest first
}
```

`paid_at` and `skonto_taken` stay. `paid_at` becomes the day of the payment that settled the invoice. It is written by the main process and no longer edited on its own once `payments` exists.

Rules, checked in the main process (`src/invoicePayments.ts`, new) and again in `src/storageValidation.ts`:

- Payments are only allowed on issued invoices, not on drafts and not on credit notes.
- The date is a real calendar day and not in the future. It may lie before the invoice date, because a customer can pay on an order confirmation; the window then points to "Anzahlungen".
- The sum of all payments plus `skonto_taken` never exceeds the amount due.
- Sums are calculated in whole cents.

Payments get their own IPC calls (`invoices:addPayment`, `invoices:updatePayment`, `invoices:removePayment`). The general invoice update keeps refusing everything except the status on a locked invoice, so `assertInvoiceUpdateAllowed` does not need to accept a list.

**Alternative considered:** an own table for payments. It would suit one transfer that pays several invoices. It also needs a new collection in the vault, the backup format and the company switch. The list on the invoice is enough for this feature, and each entry has an `id`, so it can move to a table later.

## 4. Open amount

One function replaces the direct uses of the amount due wherever "how much is still missing" is meant:

```
amount due   = total_gross − prepayments            (document, e-invoice: unchanged)
received     = sum of payments
open amount  = amount due − received − skonto_taken  (0 when paid)
```

It belongs in a shared module like `ui/skonto.js` (`ui/payments.js`, used by the main process and the UI), so that there is one implementation.

| Place | Today | With partial payments |
|---|---|---|
| Invoice document, e-invoice XML | amount due | amount due, unchanged |
| Invoice list, dashboard "offen" and "überfällig", customer totals, to-do list (`ui/insights.js`) | amount due of `sent` invoices | open amount |
| Dashboard "bezahlt", monthly chart, project reports (`src/worklog.ts`) | paid invoices only | also the payments on `sent` invoices |
| E-mail text (`src/mailto.ts`) | amount due | open amount |
| Reminder letter and its GiroCode | amount due plus fee | open amount plus fee |
| GiroCode on the invoice | amount due | open amount |

The monthly chart groups by invoice month. It keeps doing so and only moves the received part from "open" to "paid".

## 5. Status

The stored status stays `draft`, `sent` or `paid`. "Teilbezahlt" is **derived**: `sent` with at least one payment and an open amount above 0.

Why not a fourth stored value: the status is checked in the vault, in backups, in the migration to the web app and in every report. An unknown value would be read as a draft in several of these places (`normalizeInvoiceStatus`), which would unlock an issued invoice.

- The payment that brings the open amount to 0 sets `paid` and `paid_at`.
- Removing or lowering a payment on a paid invoice sets it back to `sent`. It stays locked.
- "Als bezahlt markieren" stays one step: it records one payment over the open amount, today preselected.

### Screen

- Payment window: date (today), amount (open amount preselected), optional note. The button reads "Zahlung speichern". With a smaller amount the window shows "Danach offen: 690,00 €" before saving.
- Status in the list: pill "Teilbezahlt" with "500,00 € von 1.190,00 €" below. An overdue invoice still shows as overdue.
- Row menu: "Zahlung erfassen" and "Zahlungen anzeigen", a list where each entry can be corrected or removed after a question.
- The status select offers no "Teilbezahlt", because that state needs an amount.

## 6. Skonto

`skonto_taken` has one meaning today: the full Skonto granted by the invoice. That stays.

- The Skonto is offered for the payment that settles the invoice: the amount equals the open amount less the full Skonto.
- The full Skonto is calculated on the amount due, not on the last part.
- When the settling payment arrives after the Skonto period, the window does not preselect the Skonto. The user can still accept it, as today.
- There is no Skonto for a single part. Whether a customer may deduct a share for a part paid in time depends on the agreement, and the e-invoice states only one rate for the whole amount.

Example, 1,190.00 € with 2 % within 10 days:

| Day | Payment | Skonto | Open |
|---|---|---|---|
| 3 | 500.00 | 0.00 | 690.00 |
| 9 | 666.20 | 23.80 | 0.00 |
| *or* 20 | 690.00 | 0.00 | 0.00 |

If the customer pays 666.20 € on day 20 and the user does not accept the deduction, 23.80 € stay open and can be reminded.

## 7. Reminders (Mahnwesen)

- An invoice with an open amount above 0 can be reminded as before. `isDunnable` needs no change, because the status stays `sent`.
- The letter shows the invoice amount, the payments received with their dates, and the open amount.
- The open amount is stored with the notice (`DunningNotice.open_amount`, optional). A letter printed again after another payment must look like the one that was sent. Notices without the field use the amount due, as today.
- A payment does not reset the reminder level.

Fees need a decision. Under § 367 Abs. 1 BGB a payment that does not cover the whole debt is set against costs first, then interest, then the main debt. Rechly does not book reminder fees: they exist only on the letter. Proposal for the first version: payments count towards the invoice only, and the window says so when a notice with a fee exists. Received fees are then entered outside Rechly, as today.

## 8. GiroCode

- The code uses the open amount, both on the invoice and on the letter. It disappears at 0, as it does today for paid invoices.
- The invoice PDF keeps its original totals. When payments exist, the payment block next to the code gets the lines "Bereits erhalten" and "Offener Betrag". This follows the existing "Bezahlt am" line: information about the payment, outside the totals.
- The e-invoice file and the XML inside a ZUGFeRD PDF stay as issued.

## 9. Tax reports

### Basis of the rule

- Agreed consideration (Sollversteuerung): VAT arises for the period in which the service was performed (§ 13 Abs. 1 Nr. 1 Buchst. a UStG). Partial payments after the invoice change nothing.
- Received consideration (Istversteuerung, § 20 UStG): VAT arises for the period in which the consideration was received (§ 13 Abs. 1 Nr. 1 Buchst. b UStG). Each partial payment counts in its own period.
- A Skonto lowers the consideration in the period in which the change happens (§ 17 Abs. 1 UStG).

### Change in `ui/taxReports.js`

`revenueLines(…, "ist")` and `computeEuer` leave out every invoice that is not `paid` and count a paid one completely on `paid_at`. They must instead create lines per payment, each with the date of that payment. Invoices that are still `sent` are then included with what was received.

### Splitting a payment over VAT rates

A payment carries no VAT rate. It is split in proportion to the gross amount per rate, the way `splitSkonto` already does it. Rounding each payment on its own can miss the invoice total by a cent, so the split is **cumulative**: calculate the share of everything received so far, then subtract what earlier payments already got. The last payment takes the rest, and the sum equals the stored totals exactly.

Example: 1,000.00 € net at 19 % and 200.00 € net at 7 %, together 1,404.00 € gross.

| Payment | Net 19 % | VAT 19 % | Net 7 % | VAT 7 % | Sum |
|---|---|---|---|---|---|
| 500.00 | 356.13 | 67.66 | 71.22 | 4.99 | 500.00 |
| 904.00 | 643.87 | 122.34 | 128.78 | 9.01 | 904.00 |
| **Total** | **1,000.00** | **190.00** | **200.00** | **14.00** | **1,404.00** |

With a Skonto, the received amounts and the Skonto together make up the amount due. The full revenue lines less the Skonto lines must equal the sum of the payment lines.

§ 13b and small-business invoices use the same split with a tax of 0.

`prepayments` on the invoice keep today's treatment: they count together with the payment that settles the invoice. Advance payments are taxed when they are received, so this needs its own check before the implementation (section 13).

## 10. DATEV export

`generateDatevExport` writes invoices and credit notes, not payments. Partial payments change neither the amount nor the date of these rows, so the export stays the same.

A second export with the payments (bank against the customer account, Skonto against its own account) would be useful, but it needs account numbers that differ per chart of accounts and per tax adviser. Proposal: first a plain CSV list of payments (date, invoice number, customer, amount, Skonto), and DATEV rows only after a tax adviser has checked the accounts.

## 11. Migration of existing invoices

No stored record is rewritten. One function reads the payments of an invoice:

| Stored | Read as |
|---|---|
| `payments` present | that list |
| `paid` without `payments` | one payment on `paid_at` (older invoices: invoice date) over the amount due less `skonto_taken` |
| `sent` without `payments` | no payment |

Every report uses this function, so old invoices give the same figures as before. The real list is stored only when the user adds or changes a payment.

- **Backups:** `payments` goes into the encrypted backup, the portable JSON backup (`src/migration.ts`) and the vault check. An invalid list stops a restore, like an invalid reminder does today.
- **Older app versions:** an older version does not know the field and shows the full amount as open. The release notes must say so.

## 12. Web parity

`docs/PRODUCT_RULE.md` splits this feature:

- **Shared domain logic:** open amount, settlement, Skonto on the settling payment and the split per VAT rate. Write it once as a pure module and mirror it in the web app, as was done for Skonto. The mobile app gets it through its copy of the web rules. The test table with exact cents is the same in all three.
- **Web owns:** bank matching and automatic reminders. Matching a bank transaction marks the whole invoice as paid on the web today. With partial payments it should record the amount of the transaction instead.
- **Desktop owns:** the encrypted vault and its format.
- **Order:** the web import of a desktop backup must read `payments` before the desktop writes them, or at least warn. Otherwise a partly paid invoice arrives on the web as completely open.
- The web app needs a place to store payments and a migration. That is a separate task in `rechly_web`.

## 13. Open questions

1. **Prepayments on cash accounting:** should an advance payment listed on a final invoice count on its own date? It may already be counted through its own advance invoice, so this needs a rule against counting it twice.
2. **Reminder fees:** keep them outside (proposal), or set payments against fees first as § 367 BGB describes?
3. **Overpayments:** refuse an amount above the open amount (proposal), or store the extra amount as a credit for the customer?
4. **Partial credit notes:** should a credit note for part of an invoice lower its open amount? Today the two documents are independent.
5. **Payments CSV:** wanted in the first version?

Questions 1 and 2 should be checked with a tax adviser.

## 14. Steps and tests

1. Shared module for open amount, settlement and split per rate, with tests in exact cents. No visible change.
2. Move all readers in section 4 and the tax reports to it. Test that every report gives the same figures for old invoices.
3. Storage, IPC, validation and backups.
4. Payment window, list, status pill and English texts.
5. Reminder letter and GiroCode.
6. Shared module in `rechly_web`, then the web import, before the desktop release.

Tests to write:

- One, two and many payments; the last one settles to exactly 0.00 €.
- Payments in different months and years, on both tax bases, with one rate, mixed rates, § 13b and small business.
- Skonto on the settling payment inside and outside the period; a rest of exactly the Skonto amount.
- Correcting and removing a payment on a paid invoice; the document fields stay locked.
- Refused: zero, negative, three decimals, a future date, more than the open amount, drafts, credit notes.
- A reminder printed again after another payment shows the same amounts.
- Invoice PDF totals and e-invoice files are the same before and after a payment.
- Backup, restore and company switch keep the payments; an old backup still opens.

## Sources

- UStG [§ 13](https://www.gesetze-im-internet.de/ustg_1980/__13.html), [§ 17](https://www.gesetze-im-internet.de/ustg_1980/__17.html), [§ 20](https://www.gesetze-im-internet.de/ustg_1980/__20.html)
- BGB [§ 367](https://www.gesetze-im-internet.de/bgb/__367.html)
