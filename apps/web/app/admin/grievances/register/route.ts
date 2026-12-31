import { apiFile } from "../../../../lib/console";

export async function GET(request: Request) {
  const month = new URL(request.url).searchParams.get("month") ?? "";
  return apiFile(`/v1/admin/grievances/register?month=${encodeURIComponent(month)}`, "/admin/grievances", `grievances-${month.replace(/[^\d-]/g, "")}.csv`);
}
