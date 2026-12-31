/** What a gallery can let support see; support_scopes in the database says which permissions each one shows. */
export const SCOPES = {
  inventory: "Works, artists and shows",
  people: "Contacts, enquiries, holds and offers",
  sales: "Invoices, payments and reports",
  consignments: "Consignments, challans and payouts",
  publicity: "Public profile, posts and price lists",
  settings: "Settings, people and connections",
} as const;
export type SupportScope = keyof typeof SCOPES;

/** How long an agent can ask for. The database allows up to 24 hours. */
export const MINUTES = [30, 60, 240, 480, 1440];
export const hours = (minutes: number) => (minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`);
