"use client";

import { useActionState } from "react";
import { signIn, type SignInState } from "./actions";

export function SignInForm({ next, email }: { next: string; email: string | null }) {
  const [state, action, pending] = useActionState(signIn, { step: "email" } as SignInState);
  const onCode = state.step === "code";

  return (
    <form action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      {onCode ? (
        <>
          <input type="hidden" name="email" value={state.email} />
          <p>
            We sent a 6-digit code to <strong>{state.email}</strong>. It works for one hour.
          </p>
          <div className="field">
            <label htmlFor="code">Code</label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              autoFocus
              aria-invalid={Boolean(state.error)}
              aria-describedby={state.error ? "sign-in-error" : undefined}
            />
          </div>
        </>
      ) : (
        <div className="field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={state.email ?? email ?? undefined}
            required
            autoFocus
            aria-invalid={Boolean(state.error)}
            aria-describedby={state.error ? "sign-in-error" : undefined}
          />
        </div>
      )}
      <p id="sign-in-error" className="error" role="alert">
        {state.error}
      </p>
      <button type="submit" disabled={pending}>
        {onCode ? "Sign in" : "Send code"}
      </button>
      {onCode && (
        <p className="hint" style={{ marginTop: "var(--s-4)" }}>
          No email? Check spam, or <a href={`/auth?next=${encodeURIComponent(next)}`}>use a different email</a>.
        </p>
      )}
    </form>
  );
}
