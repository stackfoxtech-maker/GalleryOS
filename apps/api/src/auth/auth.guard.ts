import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from "@nestjs/common";
import type { Request } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { config } from "../config.js";
import type { Actor } from "../db/db.service.js";
import { Problem } from "../common/problem.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type AuthedRequest = Request & { actor?: Required<Actor> };

/**
 * Verifies the Supabase access token and reads the gallery from X-Tenant-Id. The tenant is only a choice:
 * access checks confirm the user's membership in it (bible §27.1).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly issuer = `${config.supabaseUrl}/auth/v1`;
  private readonly keys = createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`));

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) throw new Problem(401, "unauthorized", "Sign in again");
    let userId: string | undefined;
    try {
      ({ sub: userId } = (await jwtVerify(token, this.keys, { issuer: this.issuer, audience: "authenticated" })).payload);
    } catch {
      throw new Problem(401, "unauthorized", "Sign in again");
    }
    const tenantId = req.headers["x-tenant-id"];
    if (!userId || typeof tenantId !== "string" || !UUID.test(tenantId)) {
      throw new Problem(400, "tenant_required", "Choose a gallery", "Send the gallery id in X-Tenant-Id");
    }
    req.actor = { userId, tenantId };
    return true;
  }
}

export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().actor!,
);
