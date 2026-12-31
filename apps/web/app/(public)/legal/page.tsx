import type { Metadata } from "next";
import Link from "next/link";
import { DOCUMENTS } from "../../../lib/legal";
import { Draft } from "./draft";
import { Officer } from "./officer";

export const metadata: Metadata = { title: "Terms and policies · Gallery OS" };

export default function LegalPage() {
  return (
    <main id="main" className="public measure" tabIndex={-1}>
      <h1>Terms and policies</h1>
      <Draft />
      <ul className="plain-list">
        {DOCUMENTS.map((d) => (
          <li key={d.slug}>
            <Link href={`/legal/${d.slug}`}>{d.title}</Link>{" "}
            <span className="hint">
              Version {d.versions[0]!.version}, {day(d.versions[0]!.date)}
            </span>
          </li>
        ))}
      </ul>
      <Officer />
      <p>
        <Link href="/help/complaint">Send a complaint or a takedown request</Link>
      </p>
    </main>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" });
