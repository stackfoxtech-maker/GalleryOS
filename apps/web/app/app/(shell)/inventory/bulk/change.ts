export interface BulkQuery {
  id?: string | string[];
  status?: string;
  price?: string;
  price_visibility?: string;
  published?: string;
  archive?: string;
}

/** The preview's address, as the API takes it. */
export function bulkBody(q: BulkQuery): { body: Record<string, unknown>; any: boolean; error?: string } {
  const body: Record<string, unknown> = { ids: [q.id ?? []].flat() };
  if (q.status) body.status = q.status;
  if (q.price_visibility) body.price_visibility = q.price_visibility;
  if (q.published) body.published = q.published === "yes";
  if (q.archive) body.archive = true;
  const price = q.price?.replace(/[,₹\s]/g, "");
  if (price) {
    const percent = /^([+-]?\d{1,3})%$/.exec(price);
    if (percent) body.price_percent = Number(percent[1]);
    else if (/^\d+(\.\d{1,2})?$/.test(price)) body.price_minor = Math.round(Number(price) * 100);
    else return { body, any: true, error: "Write the price as +10%, -5% or an amount" };
  }
  return { body, any: Object.keys(body).length > 1 };
}
