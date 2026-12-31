import type { ReactNode } from "react";
import { ActionForm } from "../../action-form";
import { askApproval } from "./actions";

export type Action = "credit_note" | "refund" | "discount" | "offer" | "price" | "publish" | "archive" | "inventory_export" | "contact_export";

/** For what someone may not do alone: the same form, but it asks a person who may (§6.7). */
export function AskApproval({
  action,
  entityId,
  payload = {},
  label = "Ask for approval",
  children,
}: {
  action: Action;
  entityId: string;
  payload?: Record<string, unknown>;
  label?: string;
  children?: ReactNode;
}) {
  return (
    <ActionForm action={askApproval.bind(null, action, entityId, payload)}>
      {children}
      <div className="field">
        <label htmlFor={`ask-${action}`}>Reason</label>
        <input id={`ask-${action}`} name="reason" maxLength={500} required />
      </div>
      <button type="submit" className="button-quiet">
        {label}
      </button>
    </ActionForm>
  );
}
