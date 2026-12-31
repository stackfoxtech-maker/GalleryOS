"use client";

import { startTransition, useActionState, type FormEvent } from "react";
import { enquire, type EnquiryState } from "./actions";

interface Props {
  /** The work asked about, or only the gallery. */
  about: { artwork: string } | { gallery: string };
  gallery: string;
  /** The short link the visitor came through, passed on for attribution. */
  via?: string;
  /** The work is taken, so they can ask to hear when it is free again. */
  waitlist?: boolean;
  /** To start with. */
  message?: string;
  /** Email of the visitor's live session; they then skip the code. */
  signedInAs: string | null;
}

/** Submitting by hand keeps what was typed when React would reset the form; without JavaScript it still posts. */
export function EnquiryForm({ about, gallery, via, waitlist = false, message, signedInAs }: Props) {
  const [state, dispatch, pending] = useActionState(enquire, { step: "details" } as EnquiryState);
  const v = state.values;
  if (state.step === "sent") {
    return (
      <p role="status" className="card">
        Sent. {gallery} will answer in <a href="/me/messages">your messages</a>, and we will email {signedInAs ?? v?.email} when they do.
      </p>
    );
  }
  const onCode = state.step === "code";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(data));
  }

  return (
    <form action={dispatch} onSubmit={submit} aria-busy={pending} noValidate>
      {Object.entries(about).map(([name, slug]) => (
        <input key={name} type="hidden" name={name} value={slug} />
      ))}
      {via && <input type="hidden" name="via" value={via} />}
      {state.sentTo && <input type="hidden" name="sent_to" value={state.sentTo} />}
      <fieldset disabled={pending} className="plain">
        <div hidden={onCode}>
          <div className="field">
            <label htmlFor="enq-name">Your name</label>
            <input id="enq-name" name="name" autoComplete="name" maxLength={200} required defaultValue={v?.name} />
          </div>
          {signedInAs ? (
            <p className="hint">Signed in as {signedInAs}. The gallery gets this email address too.</p>
          ) : (
            <div className="field">
              <label htmlFor="enq-email">Email</label>
              <input id="enq-email" name="email" type="email" autoComplete="email" required defaultValue={v?.email} />
              <span className="hint">We will send a code to check it.</span>
            </div>
          )}
          <div className="field">
            <label htmlFor="enq-phone">Phone (optional)</label>
            <input id="enq-phone" name="phone" type="tel" autoComplete="tel" maxLength={30} defaultValue={v?.phone} />
          </div>
          <div className="field">
            <label htmlFor="enq-message">Message</label>
            <textarea id="enq-message" name="message" rows={4} maxLength={2000} required defaultValue={v?.message ?? message} />
          </div>
          {waitlist && (
            <div className="choices field">
              <label>
                <input type="checkbox" name="waitlist" value="yes" defaultChecked={v?.waitlist} />
                Put me on the waitlist: tell me if this work is free again.
              </label>
            </div>
          )}
          <div className="choices field">
            <label>
              <input type="checkbox" name="consent" value="yes" defaultChecked={v?.consent} required />
              {gallery} will receive my name, email and phone number to answer this enquiry.
            </label>
            {!signedInAs && (
              <label>
                <input type="checkbox" name="adult" value="yes" defaultChecked={v?.adult} required />
                <span>
                  I am 18 or older and accept the <a href="/legal/terms">terms</a>. The <a href="/legal/privacy">privacy notice</a> says what Gallery OS keeps.
                </span>
              </label>
            )}
          </div>
        </div>
        {onCode && (
          <>
            <p>
              We sent a 6-digit code to <strong>{v?.email}</strong>.
            </p>
            <div className="field">
              <label htmlFor="enq-code">Code</label>
              <input id="enq-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required autoFocus />
            </div>
          </>
        )}
        <p id="enquiry-error" className="error" role="alert">
          {state.error}
        </p>
        {state.note && (
          <p className="hint" role="status">
            {state.note}
          </p>
        )}
        <button type="submit">{onCode || signedInAs ? "Send enquiry" : "Continue"}</button>{" "}
        {onCode && (
          <>
            <button type="submit" name="edit" value="1" className="button-quiet" formNoValidate>
              Change details
            </button>{" "}
            <button type="submit" name="resend" value="1" className="button-quiet" formNoValidate>
              Send a new code
            </button>
          </>
        )}
      </fieldset>
    </form>
  );
}
