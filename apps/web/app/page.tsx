import Link from "next/link";

export default function Home() {
  return (
    <main className="narrow">
      <h1>Gallery OS</h1>
      <p>
        <Link href="/auth">Sign in</Link> to your gallery.
      </p>
    </main>
  );
}
