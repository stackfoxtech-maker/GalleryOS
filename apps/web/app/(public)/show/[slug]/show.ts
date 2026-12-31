import { cache } from "react";
import type { PublicLink } from "../../../../lib/links";
import { publicApi } from "../../../../lib/public";
import type { ShowItem } from "../../show-card";
import type { Work } from "../../work-card";

export interface Show extends ShowItem {
  curator: string | null;
  statement: string | null;
  credits: string | null;
  venue: { name: string | null; address: string | null; city: string | null; status: { open: boolean; text: string } | null };
  works_shown: boolean;
  works_from: string;
  works: Work[];
  links: PublicLink[];
  images: { large: string | null; alt: string | null; credit: string | null; width: number | null; height: number | null }[];
}

export const loadShow = cache((slug: string) => publicApi<Show>(`/shows/${encodeURIComponent(slug)}`));
