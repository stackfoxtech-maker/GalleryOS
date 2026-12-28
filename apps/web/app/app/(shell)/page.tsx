import type { Metadata } from "next";
import { getContext } from "../../../lib/console";

export const metadata: Metadata = { title: "Dashboard · Gallery OS" };

/**
 * S-DSH-02 dashboard. A new gallery sees the setup checklist in place of KPIs.
 * shortcut: only the checklist so far, and only its first step is checked; each module links and checks its
 * step, and the role presets and KPIs (GET /v1/dashboard) come once there are sales, enquiries and payouts.
 */
export default async function DashboardPage() {
  const { user, gallery } = await getContext();
  const steps = [
    { label: "Create your gallery", done: true },
    { label: "Add your gallery's details and locations", done: false },
    { label: "Set up tax and invoice numbering", done: false },
    { label: "Invite your staff", done: false },
    { label: "Add or import your works", done: false },
  ];

  return (
    <>
      <h1>Welcome, {user.display_name}</h1>
      <p className="hint">
        {gallery?.name} · {gallery?.roles.map((r) => r.name).join(", ")}
      </p>
      <section className="card" aria-labelledby="setup">
        <h2 id="setup">Set up your gallery</h2>
        <ol className="checklist">
          {steps.map((step) => (
            <li key={step.label} className={step.done ? "done" : undefined}>
              <span className="status">{step.done ? "Done" : "To do"}</span>
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
