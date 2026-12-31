"use client";

import { useActionState } from "react";
import { setUp, type SetUpState } from "./actions";

export function SetUpForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(setUp, {} as SetUpState);
  const { factor } = state;
  return (
    <form action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      {factor ? (
        <>
          <input type="hidden" name="factor" value={factor.id} />
          <p>Scan this with your authenticator app:</p>
          <img src={factor.qr} alt="QR code for your authenticator app" width={200} height={200} style={{ background: "#fff" }} />
          <details>
            <summary>I cannot scan it</summary>
            <p>
              Type this key into the app instead: <strong style={{ overflowWrap: "anywhere" }}>{factor.secret}</strong>
            </p>
          </details>
          <div className="field">
            <label htmlFor="code">The 6 digits the app shows now</label>
            <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus aria-invalid={Boolean(state.error)} aria-describedby={state.error ? "set-up-error" : undefined} />
          </div>
        </>
      ) : (
        <div className="field">
          <label htmlFor="name">A name for this device</label>
          <input id="name" name="name" defaultValue="My phone" maxLength={60} required aria-describedby={state.error ? "set-up-error" : undefined} />
        </div>
      )}
      <p id="set-up-error" className="error" role="alert">
        {state.error}
      </p>
      <button type="submit" disabled={pending}>
        {factor ? "Switch it on" : "Next"}
      </button>
    </form>
  );
}
