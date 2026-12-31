"use client";

import { useActionState } from "react";
import { createGallery, type CreateGalleryState } from "../actions";

export function CreateGalleryForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(createGallery, {} as CreateGalleryState);
  return (
    <form action={action} noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="field">
        <label htmlFor="name">Gallery name</label>
        <input
          id="name"
          name="name"
          defaultValue={state.name}
          minLength={2}
          maxLength={100}
          required
          autoFocus
          aria-invalid={Boolean(state.error)}
          aria-describedby="name-hint"
        />
        <p id="name-hint" className={state.error ? "error" : "hint"} role={state.error ? "alert" : undefined}>
          {state.error ?? "As visitors know it. You can add the legal name and tax details later."}
        </p>
      </div>
      <button type="submit" disabled={pending}>
        Create gallery
      </button>
    </form>
  );
}
