import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NfcWriter } from "./nfc-writer";

export const metadata: Metadata = { title: "Write an NFC tag", robots: { index: false } };

const CODE = /^[0-9A-HJKMNP-TV-Z]{8}$/; // the API's short link code format

/**
 * Writes a story link to a plain NFC tag from a phone (ADR 0003). The tag gets the site's address, never
 * this page's origin, so a tag written from a preview deployment still works.
 * shortcut: lives on the public site until the console exists; move it there with the labels screen (S-INV-08).
 */
export default async function WriteTagPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  if (!CODE.test(code)) notFound();
  const site = process.env.SITE_URL;
  if (!site) throw new Error("SITE_URL is not set");
  return <NfcWriter url={`${site.replace(/\/$/, "")}/s/${code}?src=nfc`} />;
}
