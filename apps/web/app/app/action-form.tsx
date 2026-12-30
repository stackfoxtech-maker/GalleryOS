"use client";

import { startTransition, useActionState, useEffect, useState, type FormEvent, type ReactNode } from "react";

export interface FormState {
  error?: string;
  saved?: string;
}

/**
 * A console form that shows the API's answer next to it. Submitting by hand keeps what was typed when the
 * API refuses it (React resets a form after an action); without JavaScript the form still posts. After a
 * save the fields are rebuilt from the values the page has just reloaded from the API (form.reset() would put
 * a select back to the option it first showed).
 */
export function ActionForm({
  action,
  children,
  className,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children: ReactNode;
  className?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  const [saves, setSaves] = useState(0);
  useEffect(() => {
    if (state.saved) setSaves((n) => n + 1);
  }, [state]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);
    startTransition(() => dispatch(data));
  }
  return (
    <form action={dispatch} onSubmit={submit} className={className} aria-busy={pending}>
      <fieldset key={saves} disabled={pending} className="plain">
        {children}
      </fieldset>
      <p aria-live="polite" className={state.error ? "error" : "hint"}>
        {state.error ?? state.saved}
      </p>
    </form>
  );
}
