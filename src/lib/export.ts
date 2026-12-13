import { getDb } from "./db";
import { hoursOf } from "./interval";
import { PAID_VIA_LABELS, type PaidVia } from "./types";
import { currencySymbol } from "./region";
import { taxIncluded, taxName } from "./tax";
import { CHANNEL_LABELS, NOT_RECORDED, type BookingChannel } from "./booking-source";

/**
 * A venue's bookings and online payments as spreadsheets (CSV), for the
 * accountant: one row each, opened straight in Excel or Google Sheets.
 *
 * Excel is the reader to please: a byte-order mark so it reads Malay names
 * and "—" right, CRLF line ends, every field quoted, and a text cell that would
 * start a formula (=, +, -, @) given a leading apostrophe, so a customer
 * named "=HYPERLINK(...)" is text, not a link. A number is not text: a credit
 * note's "-40.00" (or a JavaScript number) is written as it is, so a column
 * sums, pivots and imports; only a cell of nothing but a minus sign, digits
 * and one decimal point is read as a number, anything longer is still text.
 */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

function cell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  const number = (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && PLAIN_NUMBER.test(text));
  if (!number && (/^\s*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text))) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** A spreadsheet before it is written out: what each export builds, so all of a business's branches can share one file. */
export interface CsvTable {
  header: string[];
  rows: unknown[][];
}

export const tableCsv = (table: CsvTable): string => toCsv(table.header, table.rows);
const asTable = (header: string[], rows: unknown[][]): CsvTable => ({ header, rows });

/** 24-hour clock for a spreadsheet, half hours included: 10.5 → "10:30". */
const hour = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${h % 1 ? "30" : "00"}`;

/**
 * Every booking played in the period, cancelled ones too, with what was paid and how. A test booking, made before
 * the venue went live (lib/test-bookings.ts), is in it too, marked in the last column: what was paid on one is a
 * record for the accountant whatever the booking was called.
 */
export async function bookingsCsv(venueId: number, from: string, to: string): Promise<string> {
  return tableCsv(await bookingsTable(venueId, from, to));
}

export async function bookingsTable(venueId: number, from: string, to: string): Promise<CsvTable> {
  const rows = (await getDb()
    .prepare(
      `SELECT b.code, b.series_code, b.date, b.start_min, b.end_min, c.name AS court, b.sport,
              b.name, b.phone, b.email, b.status, b.released_unpaid, b.total_price, b.tax_rate, b.payment_status, b.paid_via, b.paid_at,
              (SELECT discount FROM promo_uses u WHERE u.booking_id = b.id) AS discount,
              (SELECT SUM(a.delta) FROM booking_price_adjustments a WHERE a.booking_id = b.id) AS adjusted,
              (SELECT STRING_AGG(a.quantity || ' x ' || a.name, '; ') FROM booking_addons a WHERE a.booking_id = b.id) AS extras,
              ci.checked_in_at, b.no_show, b.class_id, b.created_at, b.test, b.came_from, b.campaign_tag
         FROM bookings b JOIN courts c ON c.id = b.court_id
         LEFT JOIN check_ins ci ON ci.booking_id = b.id
        WHERE c.venue_id = ? AND b.date >= ? AND b.date <= ?
        ORDER BY b.date, b.start_min, b.id`
    )
    .all(venueId, from, to)) as Record<string, unknown>[];
  return asTable(
    [
      "Code", "Series", "Date", "Start", "End", "Court", "Sport", "Customer", "Phone", "Email", "Status",
      `Price (${currencySymbol()})`, `${taxName()} rate (%)`, `${taxName()} included (${currencySymbol()})`, "Payment", "Paid by", "Paid at", `Promo discount (${currencySymbol()})`, "Extras", "Checked in", "No-show", "Class", "Booked at",
      // A manager's adjustment (lib/price-adjustments.ts): the difference it made, before or after payment.
      `Price adjusted (${currencySymbol()})`,
      // Made before the venue went live (lib/test-bookings.ts): in this list, marked, so what was paid on it is on record.
      "Test booking",
      // Where it came from, and the venue's own link's campaign tag (lib/booking-source.ts); none before they were kept.
      "Came from",
      "Campaign tag",
    ],
    rows.map((r) => [
      r.code,
      r.series_code,
      r.date,
      hour(hoursOf(r.start_min as number)),
      hour(hoursOf(r.end_min as number)),
      r.court,
      r.sport,
      r.name,
      r.phone,
      r.email,
      r.status === "cancelled" && Number(r.released_unpaid) === 1 ? "released (unpaid)" : r.status,
      Number(r.total_price).toFixed(2),
      r.tax_rate === null || r.tax_rate === undefined ? "" : Number(r.tax_rate).toFixed(2),
      r.tax_rate === null || r.tax_rate === undefined ? "" : taxIncluded(Number(r.total_price), Number(r.tax_rate)).toFixed(2),
      Number(r.total_price) === 0 ? "free" : r.payment_status,
      r.paid_via ? (PAID_VIA_LABELS[r.paid_via as PaidVia] ?? r.paid_via) : r.payment_status === "paid" ? "not recorded" : "",
      r.paid_at,
      r.discount === null || r.discount === undefined ? "" : Number(r.discount).toFixed(2),
      r.extras,
      r.checked_in_at ?? "",
      Number(r.no_show) === 1 ? "yes" : "",
      r.class_id === null ? "" : "yes",
      r.created_at,
      r.adjusted === null || r.adjusted === undefined ? "" : Number(r.adjusted).toFixed(2),
      r.test === true ? "Yes, before going live" : "",
      r.came_from ? (CHANNEL_LABELS[r.came_from as BookingChannel] ?? r.came_from) : NOT_RECORDED,
      r.campaign_tag ?? "",
    ])
  );
}

/** Money taken online into the venue's own account in the period, and what is owed back. */
export async function paymentsCsv(venueId: number, from: string, to: string): Promise<string> {
  return tableCsv(await paymentsTable(venueId, from, to));
}

export async function paymentsTable(venueId: number, from: string, to: string): Promise<CsvTable> {
  const rows = (await getDb()
    .prepare(
      `SELECT p.bill_id, p.purpose, p.status, p.amount, p.refund_due, p.refunded, p.payer_name, p.payer_phone, p.created_at, p.paid_at,
              (SELECT STRING_AGG(b.code, ' ') FROM online_payment_bookings pb JOIN bookings b ON b.id = pb.booking_id WHERE pb.payment_id = p.id) AS codes
         FROM online_payments p
        WHERE p.venue_id = ? AND p.created_at >= ? AND p.created_at <= ? AND p.purpose <> 'invoice'
        ORDER BY p.id`
    )
    .all(venueId, `${from} 00:00:00`, `${to} 23:59:59`)) as Record<string, unknown>[];
  return asTable(
    ["Bill", "For", "Bookings", "Status", `Amount (${currencySymbol()})`, `Owed back (${currencySymbol()})`, `Refunded (${currencySymbol()})`, "Payer", "Phone", "Opened at", "Paid at"],
    rows.map((r) => [
      r.bill_id,
      r.purpose,
      r.codes,
      r.status,
      Number(r.amount).toFixed(2),
      Number(r.refund_due).toFixed(2),
      Number(r.refunded).toFixed(2),
      r.payer_name,
      r.payer_phone,
      r.created_at,
      r.paid_at,
    ])
  );
}
