import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TOPICS } from "../../../../lib/help";
import { paragraphs } from "../../../../lib/public";

type Props = { params: Promise<{ slug: string }> };
const find = async (params: Props["params"]) => {
  const { slug } = await params;
  return TOPICS.find((t) => t.slug === slug);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const topic = await find(params);
  return topic ? { title: `${topic.title} · Help`, description: paragraphs(topic.text)[0] } : { title: "Not found · Gallery OS", robots: { index: false } };
}

export default async function TopicPage({ params }: Props) {
  const topic = await find(params);
  if (!topic) notFound();
  return (
    <main id="main" className="public measure" tabIndex={-1}>
      <p className="hint">
        <Link href="/help">Help</Link>
      </p>
      <h1>{topic.title}</h1>
      {paragraphs(topic.text).map((p, i) => (
        <p key={i}>{p}</p>
      ))}
      <p>
        Did this not answer it? <Link href="/help/complaint">Write to us</Link>.
      </p>
    </main>
  );
}
