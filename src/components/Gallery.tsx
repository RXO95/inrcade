// A game's trailers and screenshots: a strip to scroll through, and each one full size in a dialog.
// Pictures and videos come straight from Steam's and Xbox's servers, and a video only once someone presses play.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Play, X } from 'lucide-react';
import type { Media } from '../../shared/types';
import { api } from '../lib/api';
import { FadeImg } from './bits';

type Item = { kind: 'video'; title: string; poster: string | null; src: string } | { kind: 'shot'; title: string; thumb: string; full: string };

// Matches the one in worker/media.ts: a new number skips answers the browser kept from before a change.
const VERSION = 2;
const HLS_TYPE = 'application/vnd.apple.mpegurl';

/** Plays a stream: by itself where the browser can, otherwise with hls.js, fetched only then. */
function Trailer({ src, poster, title, game }: { src: string; poster: string | null; title: string; game: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current!;
    let live = true;
    let stop = () => {};
    const start = () => void video.play().catch(() => {}); // a browser that won't start by itself still shows its controls
    const withLibrary = async () => {
      const { default: Hls } = await import('hls.js');
      if (!live) return;
      if (!Hls.isSupported()) return setFailed(true);
      // No worker, because the site's security policy doesn't allow them; and no more pixels than the player shows.
      const hls = new Hls({ enableWorker: false, capLevelToPlayerSize: true });
      stop = () => hls.destroy();
      hls.on(Hls.Events.MANIFEST_PARSED, start);
      hls.on(Hls.Events.ERROR, (_e, d) => d.fatal && setFailed(true));
      hls.loadSource(src);
      hls.attachMedia(video);
    };
    const library = () => withLibrary().catch(() => live && setFailed(true));
    if (video.canPlayType(HLS_TYPE)) {
      const retry = () => {
        video.removeAttribute('src');
        library();
      };
      video.addEventListener('error', retry, { once: true });
      stop = () => video.removeEventListener('error', retry);
      video.src = src;
      start();
    } else library();
    return () => {
      live = false;
      stop();
      video.pause();
      video.removeAttribute('src');
      video.load(); // stops the download
    };
  }, [src]);

  if (failed)
    return (
      <div className="viewer-failed">
        <p>This trailer won’t play here.</p>
        <TrailerSearch title={game} />
      </div>
    );
  return <video ref={ref} controls playsInline poster={poster ?? undefined} aria-label={title} />;
}

/** A plain link, not YouTube's player: that would let YouTube store data in the visitor's browser. */
function TrailerSearch({ title }: { title: string }) {
  return (
    <a className="btn btn-sm" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} trailer`)}`} target="_blank" rel="noopener noreferrer" aria-label="Find the trailer on YouTube (opens in a new tab)">
      Find the trailer on YouTube <ExternalLink size={13} aria-hidden />
    </a>
  );
}

export function Gallery({ from, title }: { from: string; title: string }) {
  const [media, setMedia] = useState<Media | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let live = true;
    setMedia(null);
    // Decoration: if it can't be loaded, the page does without.
    api<Media>(`${from}?v=${VERSION}`)
      .then((m) => live && setMedia(m))
      .catch(() => live && setMedia({ videos: [], shots: [] }));
    return () => {
      live = false;
    };
  }, [from]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open !== null && !d.open) d.showModal();
    if (open === null && d.open) d.close();
  }, [open]);

  if (media && media.videos.length + media.shots.length === 0) return null;
  const items: Item[] = media
    ? [
        ...media.videos.map((v): Item => ({ kind: 'video', ...v })),
        ...media.shots.map((s, i): Item => ({ kind: 'shot', title: `${title}, screenshot ${i + 1} of ${media.shots.length}`, ...s })),
      ]
    : [];
  const at = open === null ? null : items[open];
  const step = (by: number) => setOpen((i) => (i === null ? i : (i + by + items.length) % items.length));
  const onKey = (e: KeyboardEvent) => {
    // In a video, the arrow keys move through the video.
    if ((e.target as HTMLElement).tagName === 'VIDEO') return;
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
  };

  return (
    <section className="card span6 gallery" aria-labelledby="media-h">
      <div className="card-head">
        <h2 id="media-h">{!media || media.videos.length ? 'Trailers and screenshots' : 'Screenshots'}</h2>
        {media && media.videos.length === 0 && <TrailerSearch title={title} />}
      </div>
      {media ? (
        <ul className="strip">
          {items.map((it, i) => (
            <li key={it.kind === 'video' ? it.src : it.full}>
              <button type="button" onClick={() => setOpen(i)} aria-label={it.kind === 'video' ? `Play trailer: ${it.title}` : `Open ${it.title}`}>
                {(it.kind === 'video' ? it.poster : it.thumb) && <FadeImg src={(it.kind === 'video' ? it.poster : it.thumb)!} width={600} height={338} />}
                {it.kind === 'video' && (
                  <span className="play" aria-hidden>
                    <Play size={20} fill="currentColor" />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="strip" aria-busy="true" aria-label="Loading screenshots">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="sk" />
          ))}
        </div>
      )}
      <dialog ref={dialog} className="viewer" aria-label={at?.title ?? title} onClose={() => setOpen(null)} onKeyDown={onKey} onClick={(e) => e.target === e.currentTarget && setOpen(null)}>
        {at && (
          <>
            <div className="viewer-stage">
              {at.kind === 'video' ? <Trailer key={at.src} src={at.src} poster={at.poster} title={at.title} game={title} /> : <img key={at.full} src={at.full} alt={at.title} />}
            </div>
            <div className="viewer-bar">
              <span className="viewer-title">{at.title}</span>
              <button type="button" className="btn icon-btn" aria-label="Previous" onClick={() => step(-1)}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              <button type="button" className="btn icon-btn" aria-label="Next" onClick={() => step(1)}>
                <ChevronRight size={18} aria-hidden />
              </button>
              <button type="button" className="btn icon-btn" aria-label="Close" onClick={() => setOpen(null)}>
                <X size={18} aria-hidden />
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
