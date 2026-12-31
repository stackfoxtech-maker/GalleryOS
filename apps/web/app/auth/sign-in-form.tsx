"use client";

import { useActionState } from "react";
import { signIn, type SignInState } from "./actions";

export function SignInForm({ next, email, second }: { next: string; email: string | null; second: boolean }) {
  const [state, action, pending] = useActionState(signIn, { step: second ? "second" : "email" } as SignInState);
  const onCode = state.step === "code";

  return (
    <form action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      {state.step === "second" ? (
        <div className="field" key="second">
          <label htmlFor="second">Code from your authenticator app</label>
          <input
            id="second"
            name="second"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            required
            autoFocus
            aria-invalid={Boolean(state.error)}
            aria-describedby={state.error ? "sign-in-error" : undefined}
          />
        </div>
      ) : onCode ? (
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
          {!email && <p className="hint">New here? Enter your email and we will set up your account.</p>}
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
        {state.step === "email" ? "Send code" : onCode ? "Sign in" : "Continue"}
      </button>
      {state.step === "second" && (
        <p className="hint" style={{ marginTop: "var(--s-4)" }}>
          Lost the phone it was on? Use another device you added. Without one, <a href="/help/second-step">ask us to reset it</a>.
        </p>
      )}
      {onCode && (
        <p className="hint" style={{ marginTop: "var(--s-4)" }}>
          No email? Check spam, or <a href={`/auth?next=${encodeURIComponent(next)}`}>use a different email</a>.
        </p>
      )}
    </form>
  );
}
