import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";

/** An error the client may act on, sent as RFC 9457 problem details with a stable code (bible §27.1). */
export class Problem extends HttpException {
  constructor(status: number, code: string, title: string, detail?: string) {
    super({ code, title, detail }, status);
  }
}

export function invalid(detail: string): never {
  throw new Problem(400, "invalid_request", "The request is not valid", detail);
}

const GENERIC: Record<number, [string, string]> = {
  400: ["bad_request", "The request is not valid"],
  401: ["unauthorized", "Sign in again"],
  403: ["forbidden", "You do not have access to this"],
  404: ["not_found", "Not found"],
};

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly log = new Logger("http");

  catch(err: unknown, host: ArgumentsHost) {
    const status = err instanceof HttpException ? err.getStatus() : 500;
    const body = err instanceof Problem ? (err.getResponse() as { code: string; title: string; detail?: string }) : undefined;
    const [code, title] = body ? [body.code, body.title] : (GENERIC[status] ?? ["internal_error", "Something went wrong"]);
    if (status >= 500) this.log.error(err);
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .type("application/problem+json")
      .json({ type: `/errors/${code}`, code, title, status, detail: body?.detail });
  }
}
