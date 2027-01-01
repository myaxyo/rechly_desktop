import { MODEL_TIER_IDS, type StoreData } from "./types";
import { getDefaultStore } from "./storeDefaults";
import { MAX_INTRO_TEXT_LENGTH } from "./introText";
import { parseDeliveryLocations, parseEInvoiceData, parseIdentifier } from "./identifiers";
import { T } from "./i18n";
import { validateDunningNotices } from "./dunning";

export const collectionNames = [
  "invoices",
  "clients",
  "products",
  "offers",
  "expenses",
  "projects",
  "tasks",
  "documents",
  "calendar",
  "timeEntries",
] as const;
export type CollectionName = (typeof collectionNames)[number];
export function rowsOf(
  data: StoreData,
  name: CollectionName,
): Array<{ id: string }> {
  if (name === "projects" || name === "tasks" || name === "documents")
    return data.business?.[name] || [];
  return data[name] || [];
}
const object = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
function fail(detail: string): never {
  throw new Error(T("Ungültige Rechly-Daten: ") + detail);
}
function jsonTree(value: unknown, depth = 0): void {
  if (depth > 40) fail(T("zu tief verschachtelt."));
  if (typeof value === "number" && !Number.isFinite(value))
    fail(T("ungültige Zahl."));
  if (
    value === undefined ||
    typeof value === "function" ||
    typeof value === "bigint"
  )
    fail(T("nicht unterstützter Datentyp."));
  if (value && typeof value === "object")
    for (const [key, child] of Object.entries(value)) {
      if (["__proto__", "constructor", "prototype"].includes(key))
        fail(T("unzulässiger Schlüssel."));
      jsonTree(child, depth + 1);
    }
}
/** Optional fields sent as `undefined` mean "absent" (JSON semantics); drop them instead of rejecting the whole store. */
function stripUndefined(value: unknown, depth = 0): unknown {
  if (depth > 40) fail(T("zu tief verschachtelt."));
  if (Array.isArray(value))
    return value.map((child) => stripUndefined(child, depth + 1));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, child]) => child !== undefined)
        .map(([key, child]) => [key, stripUndefined(child, depth + 1)]),
    );
  return value;
}
function fields(
  record: Record<string, any>,
  strings: string[],
  numbers: string[] = [],
): void {
  for (const key of strings)
    if (
      record[key] !== undefined &&
      record[key] !== null &&
      typeof record[key] !== "string"
    )
      fail(T('{0} muss Text sein.', [key]));
  for (const key of numbers)
    if (
      record[key] !== undefined &&
      (typeof record[key] !== "number" || !Number.isFinite(record[key]))
    )
      fail(T('{0} muss eine Zahl sein.', [key]));
}
/** Shape validation accepts historical partial records but never missing core collections. */
export function validateStore(raw: unknown): StoreData {
  if (!object(raw)) fail(T("kein Datenobjekt."));
  const sanitized = stripUndefined(raw) as Record<string, any>;
  jsonTree(sanitized);
  if (sanitized.version !== 1)
    fail(
      T("nicht unterstützte Datenversion. Bitte die passende Rechly-Version verwenden."),
    );
  if (!object(sanitized.company) || typeof sanitized.initialized_at !== "string")
    fail(T("Firmenprofil oder Erstellungsdatum fehlt."));
  for (const key of ["invoices", "clients", "products", "offers", "expenses"])
    if (!Array.isArray(sanitized[key])) fail(T('{0} fehlt oder ist keine Liste.', [key]));
  if (
    sanitized.business !== undefined &&
    (!object(sanitized.business) ||
      ["projects", "tasks", "documents"].some(
        (k) => !Array.isArray(sanitized.business[k]),
      ))
  )
    fail(T("Arbeitsbereich unvollständig."));
  for (const key of ["calendar", "timeEntries", "calendarReminders"])
    if (sanitized[key] !== undefined && !Array.isArray(sanitized[key]))
      fail(T('{0} ist keine Liste.', [key]));
  if (sanitized.calendarReminders?.some((v: unknown) => typeof v !== "string"))
    fail(T("Kalendererinnerungen müssen Text sein."));
  if (sanitized.aiSettings !== undefined && !object(sanitized.aiSettings))
    fail(T("KI-Einstellungen ungültig."));
  const data = structuredClone(sanitized) as StoreData;
  data.aiSettings = { ...getDefaultStore().aiSettings, ...data.aiSettings };
  fields(data.company, [
    "name",
    "legal_form",
    "managing_directors",
    "commercial_register_number",
    "register_court",
    "address_line1",
    "postal_code",
    "city",
    "country",
    "email",
    "phone",
    "fax",
    "website",
    "vat_id",
    "tax_number",
    "bank_name",
    "bank_iban",
    "bank_bic",
    "bank2_name",
    "bank2_iban",
    "bank2_bic",
    "payment_terms_default",
    "invoice_template",
    "logo_base64",
    "logo_size",
    "invoice_number_pattern",
    "customer_number_pattern",
    "invoice_number_prefix",
    "invoiceNumberPrefix",
    "intro_text_invoice",
    "intro_text_offer",
    "closing_text_invoice",
    "closing_text_offer",
    "accent_color",
    "pdf_font_size",
  ], [
    "next_invoice_number",
    "next_customer_number",
    "nextInvoiceNumber",
    "payment_days",
  ]);
  for (const key of ["intro_text_invoice", "intro_text_offer"] as const) {
    const val = data.company[key];
    if (typeof val === "string" && val.replace(/\r\n?/g, "\n").trim().length > MAX_INTRO_TEXT_LENGTH) {
      fail(T('{0} darf maximal {1} Zeichen lang sein.', [key, MAX_INTRO_TEXT_LENGTH]));
    }
  }
  if (
    data.company.is_small_business !== undefined &&
    typeof data.company.is_small_business !== "boolean"
  )
    fail(T("Kleinunternehmer-Einstellung ungültig."));
  fields(data.aiSettings, Object.keys(getDefaultStore().aiSettings));
  if (data.company.show_payment_qr !== undefined && typeof data.company.show_payment_qr !== "boolean")
    fail(T("Zahlungs-QR-Einstellung ungültig."));
  if (data.company.show_rechly_credit !== undefined && typeof data.company.show_rechly_credit !== "boolean")
    fail(T("Rechly-Hinweis-Einstellung ungültig."));
  if (data.company.show_return_address_line !== undefined && typeof data.company.show_return_address_line !== "boolean")
    fail(T("Einstellung zur Absenderzeile ungültig."));
  if (data.company.pdf_font_size !== undefined && !["compact", "normal", "large"].includes(data.company.pdf_font_size))
    fail(T("Schriftgröße für Dokumente ungültig."));
  if (
    data.company.logo_size !== undefined &&
    !["small", "medium", "large"].includes(data.company.logo_size)
  )
    fail(T("Logo-Größe ungültig."));
  if (data.company.seller_identifier !== undefined && data.company.seller_identifier !== null) {
    try {
      const parsed = parseIdentifier(data.company.seller_identifier);
      if (parsed) data.company.seller_identifier = parsed;
      else delete data.company.seller_identifier;
    } catch (err) {
      fail(err instanceof Error ? err.message : T("Verkäuferkennung ungültig."));
    }
  }
  if (
    !["ollama", "openai", "anthropic"].includes(data.aiSettings.active_provider)
  )
    fail(T("KI-Anbieter ungültig."));
  if (
    data.aiSettings.selected_tier !== undefined &&
    !MODEL_TIER_IDS.includes(data.aiSettings.selected_tier)
  )
    fail(T("KI-Modellstufe ungültig."));
  for (const name of collectionNames) {
    const ids = new Set<string>();
    for (const row of rowsOf(data, name)) {
      if (
        !object(row) ||
        typeof row.id !== "string" ||
        !/^[-\w.:]{1,200}$/.test(row.id) ||
        ids.has(row.id)
      )
        fail(T('{0}: ungültige oder doppelte ID.', [name]));
      ids.add(row.id);
      const r = row as Record<string, any>;
      fields(
        r,
        [
          "client_id",
          "project_id",
          "invoice_id",
          "name",
          "description",
          "title",
          "date",
          "status",
          "notes",
          "vendor_name",
          "category",
          "invoice_number",
          "offer_number",
          "issue_date",
          "due_date",
          "valid_until",
          "delivery_date",
          "delivery_date_until",
          "paid_at",
          "payment_terms",
          "intro_text",
          "purchase_order_ref",
          "project_ref",
          "contract_ref",
          "buyer_reference",
          "delivery_note_ref",
          "document_type",
          "price_mode",
          "preceding_invoice_number",
          "preceding_invoice_date",
          "body",
          "recipient",
          "kind",
          "assignee",
          "priority",
          "start",
          "end",
          "until",
          "repeat",
          "location",
        ],
        [
          "created_at",
          "updated_at",
          "price",
          "amount_gross",
          "vat_rate",
          "subtotal",
          "total_vat",
          "total_gross",
          "skonto_percent",
          "skonto_days",
          "skonto_taken",
          "budget",
          "minutes",
          "rate",
          "cost_rate",
          "interval",
          "reminder",
        ],
      );
      if (
        typeof r.intro_text === "string" &&
        r.intro_text.replace(/\r\n?/g, "\n").trim().length > MAX_INTRO_TEXT_LENGTH
      )
        fail(T('intro_text darf maximal {0} Zeichen lang sein.', [MAX_INTRO_TEXT_LENGTH]));
      for (const refKey of ["purchase_order_ref", "project_ref", "contract_ref", "buyer_reference", "delivery_note_ref"]) {
        if (typeof r[refKey] === "string") {
          const val = r[refKey].trim();
          if (val.length > 200) fail(T('{0} darf maximal 200 Zeichen lang sein.', [refKey]));
          if (/[\x00-\x1F\x7F]/.test(val)) fail(T('{0} darf keine Steuerzeichen enthalten.', [refKey]));
        }
      }
      if (name === "clients") {
        // Historical clients may hold a country name or nothing (= DE); new ones store ISO codes.
        fields(r, ["country", "customer_number"]);
        if (r.buyer_identifier !== undefined && r.buyer_identifier !== null) {
          try {
            const parsed = parseIdentifier(r.buyer_identifier);
            if (parsed) r.buyer_identifier = parsed;
            else delete r.buyer_identifier;
          } catch (err) {
            fail(err instanceof Error ? err.message : T("Käuferkennung ungültig."));
          }
        }
        if (r.delivery_locations !== undefined && r.delivery_locations !== null) {
          try {
            const parsed = parseDeliveryLocations(r.delivery_locations);
            if (parsed) r.delivery_locations = parsed;
            else delete r.delivery_locations;
          } catch (err) {
            fail(err instanceof Error ? err.message : T("Lieferorte ungültig."));
          }
        }
      }
      if (name === "invoices" && r.e_invoice !== undefined && r.e_invoice !== null) {
        try {
          const parsed = parseEInvoiceData(r.e_invoice);
          if (Object.keys(parsed).length) r.e_invoice = parsed;
          else delete r.e_invoice;
        } catch (err) {
          fail(err instanceof Error ? err.message : T("E-Rechnungsdaten ungültig."));
        }
      }
      if ((name === "invoices" || name === "offers") && r.price_mode !== undefined && r.price_mode !== "net" && r.price_mode !== "gross") {
        fail(T("Preiseingabe ungültig."));
      }
      if (name === "invoices") {
        if (r.reverse_charge !== undefined && typeof r.reverse_charge !== "boolean")
          fail(T("§ 13b-Kennzeichen muss ein Wahrheitswert sein."));
        if (r.dunning_notices !== undefined && r.dunning_notices !== null) {
          try {
            r.dunning_notices = validateDunningNotices(r.dunning_notices);
          } catch (err) {
            fail(err instanceof Error ? err.message : T("Ungültige Mahnung."));
          }
        }
        if (r.document_type !== undefined && r.document_type !== "invoice" && r.document_type !== "credit_note") {
          fail(T("Dokumenttyp ungültig."));
        }
        if (r.prepayments !== undefined && r.prepayments !== null) {
          if (!Array.isArray(r.prepayments)) fail(T("Anzahlungen sind keine Liste."));
          for (const prep of r.prepayments) {
            if (!object(prep)) fail(T("Ungültige Anzahlung."));
            fields(prep, ["date", "reference", "invoice_number"], ["amount"]);
            if (typeof prep.date !== "string" || typeof prep.amount !== "number" || !Number.isFinite(prep.amount) || prep.amount <= 0) {
              fail(T("Anzahlung unvollständig oder ungültig."));
            }
          }
        }
      }
      if (r.items !== undefined) {
        if (!Array.isArray(r.items))
          fail(T("Rechnungspositionen sind keine Liste."));
        for (const item of r.items) {
          if (!object(item)) fail(T("Ungültige Position."));
          fields(
            item,
            ["id", "description", "long_description", "unit_of_measure", "delivery_date", "delivery_date_until"],
            [
              "quantity",
              "price",
              "tax_rate_percent",
              "discount_percent",
              "total",
            ],
          );
          if (item.is_discount !== undefined && typeof item.is_discount !== "boolean")
            fail(T("is_discount muss ein Wahrheitswert sein."));
        }
      }
      if (name === "calendar") {
        for (const key of [
          "title",
          "start",
          "end",
          "repeat",
          "until",
          "category",
          "location",
          "notes",
        ])
          if (typeof r[key] !== "string") fail(T("Termin unvollständig."));
        if (
          typeof r.allDay !== "boolean" ||
          !Number.isInteger(r.interval) ||
          !Array.isArray(r.exceptions) ||
          r.exceptions.some((v: unknown) => typeof v !== "string")
        )
          fail(T("Terminregeln ungültig."));
      }
      if (
        name === "timeEntries" &&
        (!Number.isInteger(r.minutes) ||
          r.minutes < 1 ||
          r.minutes > 1440 ||
          typeof r.billable !== "boolean" ||
          typeof r.rate !== "number" ||
          r.rate < 0 ||
          typeof r.cost_rate !== "number" ||
          r.cost_rate < 0 ||
          typeof r.date !== "string" ||
          typeof r.description !== "string")
      )
        fail(T("Zeiteintrag ungültig."));
      if (
        name === "projects" &&
        (typeof r.name !== "string" || typeof r.budget !== "number")
      )
        fail(T("Projekt unvollständig."));
      if (
        name === "tasks" &&
        (typeof r.title !== "string" ||
          !["todo", "doing", "done"].includes(r.status))
      )
        fail(T("Aufgabe unvollständig."));
      if (
        name === "documents" &&
        (typeof r.title !== "string" || typeof r.body !== "string")
      )
        fail(T("Dokument unvollständig."));
    }
  }
  if (data.runningTimer !== undefined && data.runningTimer !== null) {
    const t = data.runningTimer;
    if (
      !object(t) ||
      typeof t.project_id !== "string" ||
      typeof t.description !== "string" ||
      typeof t.billable !== "boolean" ||
      ![t.started_at, t.rate, t.cost_rate].every(
        (n) => typeof n === "number" && Number.isFinite(n) && n >= 0,
      )
    )
      fail(T("Laufender Timer ungültig."));
  }
  if (data.onboarding !== undefined) {
    if (
      !object(data.onboarding) ||
      typeof data.onboarding.completed_at !== "string" ||
      typeof data.onboarding.storage_consent_at !== "string" ||
      typeof data.onboarding.cloud_ai_opt_in !== "boolean"
    )
      fail(T("Einrichtung unvollständig."));
  }
  if (data.invoiceTemplates !== undefined) {
    if (!Array.isArray(data.invoiceTemplates))
      fail(T("Rechnungsvorlagen sind keine Liste."));
    for (const tpl of data.invoiceTemplates) {
      if (!object(tpl) || typeof tpl.id !== "string" || typeof tpl.name !== "string")
        fail(T("Rechnungsvorlage ungültig."));
      fields(tpl, ["id", "name", "client_id", "notes", "payment_terms", "intro_text", "purchase_order_ref", "project_ref", "contract_ref", "buyer_reference"], ["created_at", "skonto_percent", "skonto_days"]);
      if (
        typeof tpl.intro_text === "string" &&
        tpl.intro_text.replace(/\r\n?/g, "\n").trim().length > MAX_INTRO_TEXT_LENGTH
      )
        fail(T('intro_text darf maximal {0} Zeichen lang sein.', [MAX_INTRO_TEXT_LENGTH]));
      for (const refKey of ["purchase_order_ref", "project_ref", "contract_ref", "buyer_reference"] as const) {
        const refVal = (tpl as Record<string, any>)[refKey];
        if (typeof refVal === "string") {
          const val = refVal.trim();
          if (val.length > 200) fail(T('{0} darf maximal 200 Zeichen lang sein.', [refKey]));
          if (/[\x00-\x1F\x7F]/.test(val)) fail(T('{0} darf keine Steuerzeichen enthalten.', [refKey]));
        }
      }
      if (!Array.isArray(tpl.items)) fail(T("Vorlage-Positionen sind keine Liste."));
      for (const item of tpl.items) {
        if (!object(item)) fail(T("Ungültige Vorlage-Position."));
        fields(
          item,
          ["id", "description", "long_description", "unit_of_measure", "delivery_date", "delivery_date_until"],
          ["quantity", "price", "tax_rate_percent", "discount_percent", "total"],
        );
        if (item.is_discount !== undefined && typeof item.is_discount !== "boolean")
          fail(T("is_discount muss ein Wahrheitswert sein."));
      }
    }
  }
  const clients = new Set(data.clients.map((r) => r.id)),
    projects = new Set((data.business?.projects || []).map((r) => r.id)),
    invoices = new Set(data.invoices.map((r) => r.id));
  const reference = (id: unknown, ids: Set<string>, label: string) => {
    if (
      id !== undefined &&
      id !== null &&
      id !== "" &&
      (typeof id !== "string" || !ids.has(id))
    )
      fail(label + T(" verweist auf einen fehlenden Datensatz."));
  };
  for (const row of [
    ...data.invoices,
    ...data.offers,
    ...(data.business?.projects || []),
  ])
    reference(row.client_id, clients, T("Kunde"));
  for (const row of [
    ...data.invoices,
    ...data.expenses,
    ...(data.business?.tasks || []),
    ...(data.business?.documents || []),
    ...(data.timeEntries || []),
  ])
    reference(row.project_id, projects, T("Projekt"));
  for (const row of data.timeEntries || []) {
    if (!row.project_id) fail(T("Zeiteintrag ohne Projekt."));
    reference(row.invoice_id, invoices, T("Rechnung"));
  }
  if (data.runningTimer)
    reference(data.runningTimer.project_id, projects, T("Timer-Projekt"));
  return data;
}
