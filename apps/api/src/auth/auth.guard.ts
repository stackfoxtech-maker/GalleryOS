import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from "@nestjs/common";
import type { Request } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { config } from "../config.js";
import type { Actor } from "../db/db.service.js";
import { Problem } from "../common/problem.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type AuthedRequest = Request & { actor?: Actor };

const issuer = `${config.supabaseUrl}/auth/v1`;
const keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

/** The gallery the request names in X-Tenant-Id, if any. It is only a choice: access checks confirm membership. */
function tenantHeader(req: Request): string | undefined {
  const value = req.headers["x-tenant-id"];
  return typeof value === "string" && UUID.test(value) ? value.toLowerCase() : undefined;
}

/** Verifies the Supabase access token. For routes that act for the user, not inside a gallery. */
@Injectable()
export class UserGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) throw new Problem(401, "unauthorized", "Sign in again");
    let claims: JWTPayload & { session_id?: string; amr?: { timestamp: number }[] };
    try {
      claims = (await jwtVerify(token, keys, { issuer, audience: "authenticated" })).payload;
    } catch {
      throw new Problem(401, "unauthorized", "Sign in again");
    }
    if (!claims.sub || !claims.session_id) throw new Problem(401, "unauthorized", "Sign in again");
    req.actor = {
      userId: claims.sub,
      tenantId: tenantHeader(req),
      sessionId: claims.session_id,
      signedInAt: Math.max(0, ...(claims.amr ?? []).map((a) => a.timestamp)),
      request: { method: req.method, path: req.originalUrl.split("?")[0]!.slice(0, 500) },
    };
    return true;
  }
}

/** For public pages that show a little more to someone signed in. Without a token the actor is empty. */
@Injectable()
export class VisitorGuard extends UserGuard {
  override async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (req.headers.authorization) await super.canActivate(ctx);
    // Never in a gallery: these pages show everyone the same records.
    req.actor = { userId: req.actor?.userId, sessionId: req.actor?.sessionId };
    return true;
  }
}

/** As UserGuard, and the request must name a gallery in X-Tenant-Id (bible §27.1). */
@Injectable()
export class AuthGuard extends UserGuard {
  override async canActivate(ctx: ExecutionContext): Promise<boolean> {
    await super.canActivate(ctx);
    if (!ctx.switchToHttp().getRequest<AuthedRequest>().actor?.tenantId) {
      throw new Problem(400, "tenant_required", "Choose a gallery", "Send the gallery id in X-Tenant-Id");
    }
    return true;
  }
}

export const CurrentActor = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().actor!,
);
