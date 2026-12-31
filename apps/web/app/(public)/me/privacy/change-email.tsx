"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { changeEmail, type ChangeEmailState } from "./email-actions";

const CODE = { inputMode: "numeric", autoComplete: "off", maxLength: 7, required: true } as const;

/** The email somebody signs in with: a new address, then one code from each of the two. */
export function ChangeEmail({ now }: { now: string }) {
  const [state, dispatch, pending] = useActionState(changeEmail, { step: "email" } as ChangeEmailState);
  // By hand, because React empties a form after an action: a code typed right should not have to be typed again.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(data));
  }
  const wrong = { "aria-invalid": Boolean(state.error), "aria-describedby": "change-email-said" };
  return (
    <form action={dispatch} onSubmit={submit} aria-busy={pending} noValidate>
      <fieldset key={state.step + now} disabled={pending} className="plain">
        <p>
          You sign in as <strong>{now}</strong>.
        </p>
        {state.step === "email" ? (
          <div className="field">
            <label htmlFor="new_email">My new email</label>
            <input id="new_email" name="new_email" type="email" autoComplete="email" maxLength={254} defaultValue={state.email} required {...wrong} />
            <span className="hint">Works, saves and messages stay as they are. Galleries that have your old address keep it until you ask them to correct it.</span>
          </div>
        ) : (
          <>
            <p>
              We sent a code to each address. Both show that the change comes from you. If none arrives in a few minutes, {state.email} may already have an account: sign in with it instead.
            </p>
            {!state.old && (
              <div className="field">
                <label htmlFor="old_code">Code sent to {now}</label>
                <input id="old_code" name="old_code" {...CODE} {...wrong} />
              </div>
            )}
            {!state.new && (
              <div className="field">
                <label htmlFor="new_code">Code sent to {state.email}</label>
                <input id="new_code" name="new_code" {...CODE} {...wrong} />
              </div>
            )}
          </>
        )}
        <div className="row-actions">
          <button className="button-quiet">{state.step === "email" ? "Change my email" : "Confirm"}</button>
          {state.step === "codes" && (
            <button className="button-quiet" name="stop" value="yes">
              Keep the old one
            </button>
          )}
        </div>
      </fieldset>
      <p id="change-email-said" aria-live="polite" className={state.error ? "error" : "hint"}>
        {state.error ?? state.saved}
      </p>
      <p className="hint">
        No longer able to open the old mailbox? <a href="/help/complaint">Write to us</a> and choose &quot;My personal data&quot;.
      </p>
    </form>
  );
}
