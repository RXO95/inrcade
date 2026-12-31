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

/** What the quality menu shows: the heights on offer, the one playing, and the one chosen (null: automatic). */
interface Quality {
  heights: number[];
  playing: number | null;
  chosen: number | null;
  choose: (height: number | null) => void;
}

// The choice holds for the next trailer too, until the page is closed.
let chosen: number | null = null;

/** Plays a stream with hls.js, fetched only then: left to itself, a browser starts at the lowest quality and has no menu. */
function Trailer({ src, poster, title, game, onQuality }: { src: string; poster: string | null; title: string; game: string; onQuality: (q: Quality | null) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current!;
    let live = true;
    let stop = () => {};
    const start = () => void video.play().catch(() => {}); // a browser that won't start by itself still shows its controls
    const fail = () => {
      if (!live) return;
      onQuality(null);
      setFailed(true);
    };
    // Older iPhones have no way to run hls.js, but play streams themselves.
    const byItself = () => {
      if (!live) return;
      if (!video.canPlayType(HLS_TYPE)) return fail();
      video.addEventListener('error', fail, { once: true });
      stop = () => video.removeEventListener('error', fail);
      video.src = src;
      start();
    };
    const withLibrary = async () => {
      const { default: Hls } = await import('hls.js');
      if (!live) return;
      if (!Hls.isSupported()) return byItself();
      const phone = matchMedia('(max-width: 640px)').matches;
      const hls = new Hls({
        enableWorker: false, // the site's security policy doesn't allow them
        capLevelToPlayerSize: phone, // no more data than a small screen can show
        abrEwmaDefaultEstimate: 8_000_000, // assume a good connection until measured; a slow one steps down by itself
      });
      let slow = 0;
      stop = () => {
        clearTimeout(slow);
        hls.destroy();
      };
      // Some streams offer a height at two bitrates; the menu means the better one.
      const levelOf = (height: number) => hls.levels.reduce((best, l, i) => (l.height === height && (best < 0 || l.bitrate > hls.levels[best].bitrate) ? i : best), -1);
      const report = () => {
        const heights = [...new Set(hls.levels.map((l) => l.height).filter(Boolean))].sort((x, y) => y - x);
        onQuality(heights.length > 1 ? { heights, playing: hls.levels[hls.currentLevel]?.height ?? null, chosen: chosen !== null && heights.includes(chosen) ? chosen : null, choose } : null);
      };
      const choose = (height: number | null) => {
        chosen = height;
        clearTimeout(slow);
        if (height === null) hls.loadLevel = -1;
        else hls.currentLevel = levelOf(height); // at once, rather than after what is already loaded
        report();
      };
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const heights = hls.levels.map((l) => l.height);
        const wanted = chosen !== null && heights.includes(chosen) ? chosen : null;
        const upTo = (limit: number) => levelOf(Math.max(...heights.filter((h) => h <= limit), Math.min(...heights)));
        const first = wanted !== null ? levelOf(wanted) : upTo(phone ? 720 : Infinity);
        hls.startLevel = first;
        if (wanted !== null) hls.loadLevel = first; // stays there
        else
          // Until something plays, hls.js waits for the first piece however long it takes. On a slow connection, take a
          // small one instead and let it work up from there.
          slow = window.setTimeout(() => {
            if (video.readyState >= 2) return;
            hls.bandwidthEstimate = 1_000_000;
            hls.once(Hls.Events.FRAG_BUFFERED, () => chosen === null && (hls.loadLevel = -1));
            hls.currentLevel = upTo(360);
          }, 4000);
        report();
        start();
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, report);
      hls.on(Hls.Events.ERROR, (_e, d) => d.fatal && fail());
      hls.loadSource(src);
      hls.attachMedia(video);
    };
    withLibrary().catch(byItself);
    return () => {
      live = false;
      stop();
      onQuality(null);
      video.pause();
      video.removeAttribute('src');
      video.load(); // stops the download
    };
  }, [src, onQuality]);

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
  const [quality, setQuality] = useState<Quality | null>(null);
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
    // In a video the arrow keys move through it, and in the quality menu through the choices.
    if (['VIDEO', 'SELECT'].includes((e.target as HTMLElement).tagName)) return;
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
              {at.kind === 'video' ? <Trailer key={at.src} src={at.src} poster={at.poster} title={at.title} game={title} onQuality={setQuality} /> : <img key={at.full} src={at.full} alt={at.title} />}
            </div>
            <div className="viewer-bar">
              <span className="viewer-title">{at.title}</span>
              {at.kind === 'video' && quality && (
                <select className="select quality" aria-label="Video quality" value={quality.chosen ?? 'auto'} onChange={(e) => quality.choose(e.target.value === 'auto' ? null : Number(e.target.value))}>
                  <option value="auto">{quality.chosen === null && quality.playing ? `Auto (${quality.playing}p)` : 'Auto'}</option>
                  {quality.heights.map((h) => (
                    <option key={h} value={h}>
                      {h}p
                    </option>
                  ))}
                </select>
              )}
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
