export interface ChallanItem {
  edition_id: string;
  artwork_id: string;
  description: string;
  hsn: string | null;
  /** Only for people who see prices. */
  value_minor?: number | null;
  condition: string | null;
  awaited: boolean;
  returned_on: string | null;
  return_condition: string | null;
  invoice: string | null;
}

export interface Challan {
  id: string;
  direction: "inward" | "outward";
  number: string;
  reason: string;
  status: keyof typeof STATUS;
  issued_on: string;
  due_back_on: string | null;
  consignment_id: string | null;
  agreement: string | null;
  party_name: string;
  party_address: string | null;
  party_gstin: string | null;
  place: string;
  location_id: string;
  gallery_name: string;
  gallery_address: string | null;
  gstin: string | null;
  their_reference: string | null;
  e_way_bill: string | null;
  transport: string | null;
  note: string | null;
  created_by: string;
  items: ChallanItem[];
}

export const STATUS = { open: "Open", part_returned: "Partly back or sold", closed: "Closed", converted: "Sold", cancelled: "Cancelled" } as const;

/** What a challan can be for, by direction:reason. */
export const PURPOSES: Record<string, string> = {
  "inward:consignment": "On consignment, to sell for the owner",
  "inward:loan": "On loan, for a show",
  "inward:approval": "On approval, for us to decide",
  "inward:other": "Another reason, and they stay",
  "outward:approval": "On approval, for a buyer to decide",
  "outward:fair": "To a fair or a show elsewhere",
  "outward:consignment": "On consignment, for another gallery to sell",
  "outward:loan": "On loan",
  "outward:return": "Back to the owner, for good",
  "outward:other": "Another reason, like framing, and they come back",
};
export const purpose = (c: { direction: string; reason: string }) => PURPOSES[`${c.direction}:${c.reason}`]!;
