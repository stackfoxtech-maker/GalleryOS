import { Injectable } from "@nestjs/common";
import { requirePermission } from "../access/access.js";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { financialYear, today } from "../finance/tax.js";

export interface TaxSettings {
  gst_unregistered: boolean;
  discount_limit_bps: number;
  payment_terms_days: number;
  payment_details: string | null;
  lut_number: string | null;
  remind_buyers: boolean;
  /** FIN-013: the accountant has agreed that second-hand works may be sold with GST on the margin only. */
  margin_scheme: boolean;
}

export interface NewRate {
  hsn: string;
  description: string;
  rate_bps: number;
  effective_from: string;
}

/**
 * S-SET-03 tax, numbering and finance setup.
 * shortcut: one fixed number format per kind of document; no per-person approval limits.
 */
@Injectable()
export class TaxSettingsService {
  constructor(private readonly db: Db) {}

  get(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.tax.configure");
      const settings = (await tx.query("SELECT gst_unregistered, discount_limit_bps, payment_terms_days, payment_details, lut_number, lut_fy, remind_buyers, margin_scheme FROM tax_settings")).rows[0];
      const rates = (await tx.query("SELECT id, hsn, description, rate_bps, effective_from::text FROM tax_rates WHERE tenant_id = app_tenant() ORDER BY hsn, effective_from DESC")).rows;
      const suggested = (
        await tx.query(
          // The newest one of each HSN, unless the gallery has that rate or a later word of its own.
          `SELECT s.hsn, s.description, s.rate_bps, s.effective_from::text FROM (SELECT DISTINCT ON (hsn) * FROM tax_rates WHERE tenant_id IS NULL ORDER BY hsn, effective_from DESC) s
             LEFT JOIN LATERAL (SELECT o.rate_bps, o.effective_from FROM tax_rates o WHERE o.tenant_id = app_tenant() AND o.hsn = s.hsn ORDER BY o.effective_from DESC LIMIT 1) own ON true
            WHERE own.rate_bps IS NULL OR (own.rate_bps <> s.rate_bps AND own.effective_from < s.effective_from) ORDER BY s.hsn`,
        )
      ).rows;
      const registrations = (await tx.query("SELECT id, name, gstin FROM locations WHERE kind = 'gallery' ORDER BY name, id")).rows;
      const series = (await tx.query("SELECT gstin, fy, kind, next_no FROM invoice_series ORDER BY fy DESC, gstin, kind")).rows;
      const limits = (await tx.query("SELECT DISTINCT ON (code) code, value_minor, source FROM legal_limits WHERE effective_from <= (now() AT TIME ZONE 'Asia/Kolkata')::date ORDER BY code, effective_from DESC")).rows;
      return { settings: settings ?? null, fy: financialYear(today()), rates, suggested, registrations, series, limits };
    });
  }

  save(actor: Actor, input: TaxSettings) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.tax.configure");
      await tx.query(
        `INSERT INTO tax_settings (tenant_id, gst_unregistered, discount_limit_bps, payment_terms_days, payment_details, lut_number, lut_fy, remind_buyers, margin_scheme)
         VALUES (app_tenant(), $1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (tenant_id) DO UPDATE SET gst_unregistered = EXCLUDED.gst_unregistered, discount_limit_bps = EXCLUDED.discount_limit_bps,
            payment_terms_days = EXCLUDED.payment_terms_days, payment_details = EXCLUDED.payment_details, lut_number = EXCLUDED.lut_number, remind_buyers = EXCLUDED.remind_buyers, margin_scheme = EXCLUDED.margin_scheme,
            -- An unchanged number keeps its year: last year's undertaking does not cover this year's exports.
            lut_fy = CASE WHEN EXCLUDED.lut_number IS NOT DISTINCT FROM tax_settings.lut_number THEN tax_settings.lut_fy ELSE EXCLUDED.lut_fy END`,
        [input.gst_unregistered, input.discount_limit_bps, input.payment_terms_days, input.payment_details, input.lut_number, input.lut_number && financialYear(today()), input.remind_buyers, input.margin_scheme],
      );
      await audit(tx, "tax_settings.update", "tenant", actor.tenantId!, input);
      return input;
    });
  }

  /** "Rate changes are never retroactive": after an HSN's first rate, a new one starts today or later. */
  addRate(actor: Actor, input: NewRate) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.tax.configure");
      const last = (
        await tx.query<{ day: string | null }>("SELECT max(effective_from)::text AS day FROM tax_rates WHERE tenant_id = app_tenant() AND hsn = $1", [input.hsn])
      ).rows[0]!.day;
      if (last && (input.effective_from < today() || input.effective_from <= last)) {
        throw new Problem(409, "retroactive_rate", "A new rate cannot reach back", `Start it today or later, and after ${last}`);
      }
      const id = uuidv7();
      await tx.query(
        `INSERT INTO tax_rates (id, tenant_id, hsn, description, rate_bps, effective_from, confirmed_by) VALUES ($1, app_tenant(), $2, $3, $4, $5, app_user())`,
        [id, input.hsn, input.description, input.rate_bps, input.effective_from],
      );
      await audit(tx, "tax_rate.create", "tax_rate", id, input);
      return { id };
    });
  }

  /** For typing mistakes: only a rate that no issued document could have used. */
  removeRate(actor: Actor, id: string) {
    return this.db.tx(actor, async (tx) => {
      await requirePermission(tx, "finance.tax.configure");
      const rate = (await tx.query("SELECT hsn, rate_bps, effective_from::text FROM tax_rates WHERE id = $1 AND tenant_id = app_tenant()", [id])).rows[0];
      if (!rate) throw new Problem(404, "not_found", "Not found");
      const { rowCount } = await tx.query(
        `SELECT 1 FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
          WHERE l.hsn = $1 AND i.status <> 'draft' AND (i.issued_at AT TIME ZONE 'Asia/Kolkata')::date >= $2::date LIMIT 1`,
        [rate.hsn, rate.effective_from],
      );
      if (rowCount) throw new Problem(409, "rate_in_use", "This rate is on issued documents", "Add a new rate that starts today or later instead");
      await tx.query("DELETE FROM tax_rates WHERE id = $1", [id]);
      await audit(tx, "tax_rate.delete", "tax_rate", id, rate);
      return { id };
    });
  }
}
