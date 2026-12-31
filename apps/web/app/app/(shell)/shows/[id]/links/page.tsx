import type { Metadata } from "next";
import { Links } from "../../../inventory/[id]/links/links";

export const metadata: Metadata = { title: "Videos and links · Gallery OS" };

export default function LinksPage({ params }: { params: Promise<{ id: string }> }) {
  return <Links kind="exhibitions" params={params} />;
}
