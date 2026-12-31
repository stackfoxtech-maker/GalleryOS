"use client";

import { useState } from "react";
import type { PublicLink } from "../../../lib/links";
import { ENGLISH, MediaLink, type Words } from "../../media-link";

type Verdict = "genuine" | "replayed" | "retired" | "unregistered" | "invalid";
export interface Story {
  code: string;
  gallery: { name: string; slug: string | null; phone: string | null };
  target: { type: "artwork" | "artist" | "show" | "gallery"; id: string };
  /** The public page of what the link is to, while it has one. */
  page: string | null;
  channel: string | null;
  placement: string | null;
  tag?: { verdict: Verdict };
  /** Present when the link is to a published work. */
  artwork?: {
    slug: string;
    title: string;
    artist: string;
    artist_slug: string | null;
    year_made: number | null;
    medium: string | null;
    about: string | null;
    status: string;
    price: { minor: number; currency: string } | null;
    image: string | null;
    /** Pictures of the work being made. */
    process: { url: string; alt: string | null }[];
    links: PublicLink[];
  };
}
export type Lang = "en" | "hi";

const TEXT: Record<
  Lang,
  { status: Record<string, string>; onRequest: string; ask: string; artist: string; about: string; process: string; thanks: string; askGallery: string; gallery: string; page: string; call: string; media: Words; tags: Record<Verdict, string> }
> = {
  en: {
    status: { on_hold: "On hold", reserved: "Reserved", sold: "Sold", on_loan: "On loan", not_for_sale: "Not for sale" },
    onRequest: "Price on request",
    ask: "Ask about this work or save it",
    artist: "More from {artist}",
    about: "About the work",
    process: "How it was made",
    thanks: "Thank you for scanning",
    askGallery: "This has no page yet. The gallery can tell you more.",
    gallery: "See the gallery",
    page: "Open the page",
    call: "Call {phone}",
    media: ENGLISH,
    // The bible (§16.8) requires saying that a tag proves the tag, not the artwork.
    tags: {
      genuine: "Genuine tag. The gallery's server checked this tap. It confirms the tag, not the artwork itself.",
      replayed: "This tap was already checked. Tap the tag again to check it.",
      retired: "The gallery has retired this tag. Ask the gallery before relying on it.",
      unregistered: "This tag is not registered with the gallery. It may be a copy.",
      invalid: "This tag failed the gallery's check. It may be a copy.",
    },
  },
  hi: {
    status: { on_hold: "होल्ड पर", reserved: "आरक्षित", sold: "बिक चुकी है", on_loan: "उधार पर", not_for_sale: "बिक्री के लिए नहीं" },
    onRequest: "कीमत पूछने पर",
    ask: "इस कृति के बारे में पूछें या सहेजें",
    artist: "{artist} की और कृतियाँ",
    about: "कृति के बारे में",
    process: "यह कैसे बनी",
    thanks: "स्कैन करने के लिए धन्यवाद",
    askGallery: "इसका पेज अभी नहीं है। गैलरी आपको और बता सकती है।",
    gallery: "गैलरी देखें",
    page: "पेज खोलें",
    call: "{phone} पर कॉल करें",
    media: { play: "चलाएँ", from: "यह {site} से चलता है, जो कुकी लगा सकता है।", open: "{site} पर खोलें", transcript: "लिखित रूप पढ़ें" },
    tags: {
      genuine: "असली टैग। गैलरी के सर्वर ने इस टैप की जाँच की। यह टैग की पुष्टि करता है, कृति की नहीं।",
      replayed: "इस टैप की जाँच पहले हो चुकी है। जाँच के लिए टैग को फिर से टैप करें।",
      retired: "गैलरी ने यह टैग बंद कर दिया है। इस पर भरोसा करने से पहले गैलरी से पूछें।",
      unregistered: "यह टैग गैलरी में दर्ज नहीं है। यह नकल हो सकता है।",
      invalid: "यह टैग गैलरी की जाँच में सही नहीं निकला। यह नकल हो सकता है।",
    },
  },
};

/** A voice note in the language chosen replaces the one in the other; what exists in one language only always shows. */
export const inLanguage = (links: PublicLink[], lang: Lang) => links.filter((l) => !l.language || l.language === lang || !links.some((o) => o.role === l.role && o.language === lang));

/** S-PUB-18. The language changes here, in the browser: loading the page again would count as another scan. */
export function StoryView({ story, first }: { story: Story; first: Lang }) {
  const [lang, setLang] = useState(first);
  const t = TEXT[lang];
  const w = story.artwork;
  const price = w?.price && new Intl.NumberFormat("en-IN", { style: "currency", currency: w.price.currency, maximumFractionDigits: 0 }).format(w.price.minor / 100);
  return (
    <main className="story" lang={lang}>
      <div className="row-actions story-top">
        <p>{story.gallery.slug ? <a href={`/g/${story.gallery.slug}`}>{story.gallery.name}</a> : story.gallery.name}</p>
        <button type="button" className="button-quiet" lang={lang === "en" ? "hi" : "en"} onClick={() => setLang(lang === "en" ? "hi" : "en")}>
          {lang === "en" ? "हिन्दी" : "English"}
        </button>
      </div>
      {story.tag && (
        <p role="status" className="banner">
          {t.tags[story.tag.verdict]}
        </p>
      )}
      {w ? (
        <>
          {w.image && <img src={w.image} alt="" className="story-image" />}
          <h1 className="serif">{w.title}</h1>
          <p>
            <strong>{w.artist}</strong>
            {w.year_made && `, ${w.year_made}`}
            {w.medium && (
              <>
                <br />
                <span className="hint">{w.medium}</span>
              </>
            )}
          </p>
          <p className="availability">{w.status === "available" ? (price ?? t.onRequest) : t.status[w.status]}</p>
          {inLanguage(w.links, lang).map((l) => (
            <MediaLink key={l.id} link={l} words={t.media} code={story.code} />
          ))}
          {w.process.length > 0 && (
            <section aria-labelledby="process">
              <h2 id="process">{t.process}</h2>
              {w.process.map((p, i) => (
                <img key={p.url} src={p.url} alt={p.alt || `${t.process}, ${i + 1}`} loading="lazy" className="story-image" />
              ))}
            </section>
          )}
          {w.about && (
            <section aria-labelledby="about">
              <h2 id="about">{t.about}</h2>
              <p className="prewrap">{w.about}</p>
            </section>
          )}
          <p>
            <a href={`/artwork/${w.slug}?via=${encodeURIComponent(story.code)}#enquire`} className="button">
              {t.ask}
            </a>
          </p>
          {w.artist_slug && (
            <p>
              <a href={`/artist/${w.artist_slug}`}>{t.artist.replace("{artist}", w.artist)}</a>
            </p>
          )}
        </>
      ) : (
        <>
          <h1>{t.thanks}</h1>
          {story.page ? (
            <p>
              <a href={story.page} className="button">
                {t.page}
              </a>
            </p>
          ) : (
            <p>{t.askGallery}</p>
          )}
          {story.gallery.slug && (
            <p>
              <a href={`/g/${story.gallery.slug}`} className="button">
                {t.gallery}
              </a>
            </p>
          )}
          {story.gallery.phone && (
            <p>
              <a href={`tel:${story.gallery.phone.replace(/[^+\d]/g, "")}`}>{t.call.replace("{phone}", story.gallery.phone)}</a>
            </p>
          )}
        </>
      )}
    </main>
  );
}
