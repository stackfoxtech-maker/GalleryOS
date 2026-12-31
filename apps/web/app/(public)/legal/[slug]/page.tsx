import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { APPROVED, DOCUMENTS } from "../../../../lib/legal";
import { paragraphs } from "../../../../lib/public";
import { Draft } from "../draft";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ version?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const d = DOCUMENTS.find((x) => x.slug === slug);
  return d ? { title: `${d.title} · Gallery OS`, robots: { index: APPROVED } } : { title: "Not found · Gallery OS", robots: { index: false } };
}

/** S-PUB-23 "versioned documents". */
export default async function DocumentPage({ params, searchParams }: Props) {
  const [{ slug }, { version }] = await Promise.all([params, searchParams]);
  const d = DOCUMENTS.find((x) => x.slug === slug);
  const shown = d && (version ? d.versions.find((v) => v.version === version) : d.versions[0]);
  if (!d || !shown) notFound();
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" });
  return (
    <main id="main" className="public measure" tabIndex={-1}>
      <p className="hint">
        <Link href="/legal">Terms and policies</Link>
      </p>
      <h1>{d.title}</h1>
      <Draft />
      <p className="hint">
        Version {shown.version}, {day(shown.date)}
      </p>
      {shown !== d.versions[0] && (
        <p className="banner">
          This is an older version. <Link href={`/legal/${d.slug}`}>Read the current one</Link>.
        </p>
      )}
      {shown.sections.map(([heading, text]) => (
        <section key={heading}>
          <h2>{heading}</h2>
          {paragraphs(text).map((p, i) =>
            p.startsWith("- ") ? (
              <ul key={i}>
                {p.split("\n").map((item) => (
                  <li key={item}>{item.slice(2)}</li>
                ))}
              </ul>
            ) : (
              <p key={i}>{p}</p>
            ),
          )}
        </section>
      ))}
      {d.versions.length > 1 && (
        <section>
          <h2>All versions</h2>
          <ul className="plain-list">
            {d.versions.map((v) => (
              <li key={v.version}>
                <Link href={`/legal/${d.slug}?version=${v.version}`}>
                  Version {v.version}, {day(v.date)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
