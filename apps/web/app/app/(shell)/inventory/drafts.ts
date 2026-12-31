import type { Context } from "../../../../lib/console";

/** Whether this person may change this work's details, pictures or links: as mayChangeWork in the API. */
export const openTo = (gallery: NonNullable<Context["gallery"]>, key: string, work: { status: string; public: boolean }) =>
  gallery.permissions.includes(key) || (gallery.may_draft_works && work.status === "draft" && !work.public);
