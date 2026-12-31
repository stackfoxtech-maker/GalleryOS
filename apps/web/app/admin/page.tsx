import { redirect } from "next/navigation";
import { staff } from "../../lib/admin";

export default async function AdminPage() {
  const { roles } = await staff();
  if (roles.includes("VER") && !roles.includes("PSA")) redirect("/admin/verification");
  if (roles.some((r) => ["PSA", "SUP", "PFIN"].includes(r))) redirect("/admin/tenants");
  if (roles.includes("TNS")) redirect("/admin/moderation");
  if (roles.includes("PCUR")) redirect("/admin/curation");
  return <p>There is nothing for your role here yet.</p>;
}
