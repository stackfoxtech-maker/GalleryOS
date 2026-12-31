"use client";

import { useRef, useState } from "react";
import { siteOf, type PublicLink } from "../lib/links";

export interface Words {
  play: string;
  /** Before a tap: what will happen. {site} is replaced. */
  from: string;
  open: string;
  transcript: string;
}
export const ENGLISH: Words = { play: "Play", from: "Plays from {site}, which may set cookies.", open: "Open on {site}", transcript: "Read the transcript" };

/**
 * One video, voice note, post or article. Nothing is asked of another site before a tap: until then this shows the
 * gallery's own cover (§20.7). `code` is the short link the visitor came through; the first start is counted there.
 */
export function MediaLink({ link, words = ENGLISH, code }: { link: PublicLink; words?: Words; code?: string }) {
  const [open, setOpen] = useState(false);
  const counted = useRef(false);
  const site = siteOf(link);
  function started() {
    if (counted.current || !code) return;
    counted.current = true;
    navigator.sendBeacon(`/s/${code}/played?link=${link.id}`);
  }
  return (
    <article className="media-link" lang={link.language ?? undefined}>
      {link.file && link.provider === "own_audio" && <audio controls preload="none" src={link.file} onPlay={started} aria-label={link.title} />}
      {link.file && link.provider === "own_video" && (
        <video controls playsInline preload="none" src={link.file} poster={link.cover ?? undefined} onPlay={started} aria-label={link.title}>
          {link.captions && <track kind="captions" default srcLang={link.language ?? "en"} label={link.language === "hi" ? "हिन्दी" : "English"} src={`data:text/vtt;charset=utf-8,${encodeURIComponent(link.captions)}`} />}
        </video>
      )}
      {link.player &&
        (open ? (
          <iframe
            src={link.player}
            title={link.title}
            className={`player player-${link.provider}`}
            sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
            allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        ) : (
          <button
            type="button"
            className="player player-cover"
            onClick={() => {
              setOpen(true);
              started();
            }}
          >
            {link.cover && <img src={link.cover} alt="" loading="lazy" />}
            <span>
              ▶ {words.play}
              <span className="visually-hidden"> {link.title}</span>
            </span>
          </button>
        ))}
      <h3>{link.title}</h3>
      {link.caption && <p>{link.caption}</p>}
      {link.url && (
        <p className="hint">
          {link.player && !open && `${words.from.replace("{site}", site)} `}
          <a href={link.url} rel="noopener nofollow" target="_blank">
            {words.open.replace("{site}", site)}
          </a>
        </p>
      )}
      {link.transcript && (
        <details>
          <summary>{words.transcript}</summary>
          <p className="prewrap">{link.transcript}</p>
        </details>
      )}
    </article>
  );
}
