import { api } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { changeLink, createLink } from "../../payments/actions";
import { day, money } from "../invoice";

interface Link {
  id: string;
  url: string | null;
  amount_minor: number;
  status: "creating" | "open" | "paid" | "cancelled" | "expired";
  email_buyer: boolean;
  expires_at: string;
}
const STATE = { creating: "Being made. Reload in a few minutes.", open: "Waiting for the buyer", paid: "Paid", cancelled: "Cancelled", expired: "Expired" };

/** S-SAL-04 payment link: the buyer pays on Razorpay's page into the gallery's own account. Nothing shows until it is connected. */
export async function PaymentLink({ tenant, invoiceId, owed }: { tenant: string; invoiceId: string; owed: number }) {
  const { connected, test, link } = await api<{ connected: boolean; test: boolean; link: Link | null }>(`/v1/payment-links?invoice_id=${invoiceId}`, { tenant });
  if (!link && (!connected || owed <= 0)) return null;
  const open = link?.status === "open";
  return (
    <section className="card stack" aria-labelledby="link">
      <h2 id="link">Payment link</h2>
      {test && <p className="banner banner-warn">Razorpay is connected with test keys. Links look real, but no money moves. A test payment still gets a receipt here.</p>}
      {link && (
        <>
          <p>
            {money(link.amount_minor)} · {STATE[link.status]}
            {open && ` until ${day(link.expires_at)}`}
            {open && link.email_buyer && " · emailed to the buyer"}
          </p>
          {open && (
            <>
              <div className="field">
                <label htmlFor="url">Send this to the buyer</label>
                <input id="url" readOnly value={link.url!} />
              </div>
              {connected && (
                <div className="row-actions">
                  <ActionForm action={changeLink.bind(null, link.id, "check")}>
                    <button type="submit" className="button-quiet">
                      Check now
                    </button>
                  </ActionForm>
                  <ActionForm action={changeLink.bind(null, link.id, "cancel")}>
                    <button type="submit" className="button-quiet">
                      Cancel the link
                    </button>
                  </ActionForm>
                </div>
              )}
            </>
          )}
        </>
      )}
      {connected && owed > 0 && !open && link?.status !== "creating" && (
        <ActionForm action={createLink.bind(null, invoiceId)}>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="link-amount">Amount (₹)</label>
              <input id="link-amount" name="amount" inputMode="decimal" defaultValue={owed / 100} required />
            </div>
            <div className="field">
              <label htmlFor="days">Days it stays open</label>
              <input id="days" name="days" type="number" min={1} max={180} defaultValue={7} required />
            </div>
          </div>
          <div className="choices field">
            <label>
              <input type="checkbox" name="email_buyer" value="yes" /> Email it to the buyer
            </label>
          </div>
          <button type="submit">Make a payment link</button>
        </ActionForm>
      )}
    </section>
  );
}
