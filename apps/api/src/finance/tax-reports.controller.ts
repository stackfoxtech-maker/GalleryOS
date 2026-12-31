import { Controller, Get, Header, HttpCode, Param, Post, Query, StreamableFile, UseGuards } from "@nestjs/common";
import { AuthGuard, CurrentActor } from "../auth/auth.guard.js";
import { oneOf } from "../common/input.js";
import { invalid } from "../common/problem.js";
import type { Actor } from "../db/db.service.js";
import { validGstin } from "../settings/tax-ids.js";
import { EXPORTS, TaxReportsService } from "./tax-reports.service.js";

function month(value: unknown): string {
  if (typeof value !== "string" || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(value)) invalid("month must be like 2027-01");
  return value;
}
function gstin(value: unknown): string | null {
  if (!value) return null;
  if (typeof value !== "string" || !validGstin(value)) invalid("gstin is not a valid GSTIN");
  return value;
}

/** S-FIN-03 (bible: /v1/reports/tax). */
@Controller("v1/reports/tax")
@UseGuards(AuthGuard)
export class TaxReportsController {
  constructor(private readonly reports: TaxReportsService) {}

  @Get(":month")
  @Header("Cache-Control", "no-store")
  get(@CurrentActor() actor: Actor, @Param("month") m: string, @Query("gstin") g: unknown) {
    return this.reports.month(actor, month(m), gstin(g));
  }

  @Get(":month/:kind")
  @Header("Cache-Control", "no-store")
  async file(@CurrentActor() actor: Actor, @Param("month") m: string, @Param("kind") kind: string, @Query("gstin") g: unknown) {
    const { name, body } = await this.reports.file(actor, oneOf("kind", kind, EXPORTS), month(m), gstin(g));
    return new StreamableFile(body, { type: "application/zip", disposition: `attachment; filename="${name}"`, length: body.length });
  }

  @Post(":month/lock")
  @HttpCode(200)
  lock(@CurrentActor() actor: Actor, @Param("month") m: string) {
    return this.reports.lock(actor, month(m));
  }
}
