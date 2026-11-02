// Reviewing reported reviews and comments. Only the Google accounts listed in the MODERATORS secret can use it.
import { REPORTS_TO_HIDE } from '../shared/policy';
import type { ReportedPost } from '../shared/types';
import { currentUser } from './auth';
import { assertSameOrigin, HttpError, json, readJson, type Env } from './http';

export const isModerator = (env: Env, sub: string | null | undefined) =>
  !!sub && (env.MODERATORS ?? '').split(',').some((m) => m.trim() === sub);

async function requireModerator(req: Request, env: Env) {
  const user = await currentUser(req, env);
  // Same answer as an unknown route, so the page gives nothing away to anyone else.
  if (!user || !isModerator(env, user.sub)) throw new HttpError(404, 'No such API route.');
  return user;
}

/** Every review and comment with open reports: hidden ones first, then the most reported. */
export async function reportQueue(req: Request, env: Env) {
  await requireModerator(req, env);
  const rows = await env.DB.prepare(
    `WITH counts AS (
       SELECT kind, target_id, COUNT(*) AS n, MAX(created_at) AS last,
              SUM(reason = 'fake') AS fake, SUM(reason = 'spam') AS spam, SUM(reason = 'abuse') AS abuse, SUM(reason = 'other') AS other
       FROM reports GROUP BY kind, target_id)
     SELECT 'review' AS kind, r.id, r.game_slug, g.title, u.name, r.text, r.recommended, r.approved, r.created_at, c.n, c.last, c.fake, c.spam, c.abuse, c.other
       FROM counts c JOIN reviews r ON c.kind = 'review' AND r.id = c.target_id JOIN games g ON g.slug = r.game_slug JOIN users u ON u.id = r.user_id
     UNION ALL
     SELECT 'comment', m.id, m.game_slug, g.title, u.name, m.text, NULL, m.approved, m.created_at, c.n, c.last, c.fake, c.spam, c.abuse, c.other
       FROM counts c JOIN comments m ON c.kind = 'comment' AND m.id = c.target_id JOIN games g ON g.slug = m.game_slug JOIN users u ON u.id = m.user_id
       WHERE m.text != ''
     LIMIT 200`,
  ).all<Record<string, unknown>>();
  const list: ReportedPost[] = rows.results.map((r) => ({
    kind: r.kind as 'review' | 'comment',
    id: r.id as number,
    game: { slug: r.game_slug as string, title: r.title as string },
    author: r.name as string,
    text: r.text as string,
    recommended: r.recommended == null ? null : !!r.recommended,
    at: (r.created_at as string).replace(' ', 'T') + 'Z',
    reports: r.n as number,
    reasons: { fake: r.fake as number, spam: r.spam as number, abuse: r.abuse as number, other: r.other as number },
    lastReport: (r.last as string).replace(' ', 'T') + 'Z',
    hidden: !r.approved && (r.n as number) >= REPORTS_TO_HIDE,
  }));
  list.sort((a, b) => Number(b.hidden) - Number(a.hidden) || b.reports - a.reports || b.lastReport.localeCompare(a.lastReport));
  return json(list);
}

/** Keep a reported post (show it again, and later reports no longer hide it) or remove it. */
export async function moderate(req: Request, env: Env, kind: string, id: number) {
  assertSameOrigin(req, env);
  await requireModerator(req, env);
  if (kind !== 'review' && kind !== 'comment') throw new HttpError(400, 'Moderate a review or a comment.');
  const { action } = await readJson<{ action?: string }>(req);
  if (action !== 'keep' && action !== 'remove') throw new HttpError(400, 'Choose keep or remove.');
  const table = kind === 'review' ? 'reviews' : 'comments';
  const post = await env.DB.prepare(`SELECT id FROM ${table} WHERE id = ?`).bind(id).first();
  if (!post) throw new HttpError(404, 'That no longer exists.');

  const clearReports = env.DB.prepare('DELETE FROM reports WHERE kind = ? AND target_id = ?').bind(kind, id);
  if (action === 'keep') {
    await env.DB.batch([env.DB.prepare(`UPDATE ${table} SET approved = 1 WHERE id = ?`).bind(id), clearReports]);
  } else if (kind === 'review') {
    await env.DB.batch([env.DB.prepare('DELETE FROM reviews WHERE id = ?').bind(id), clearReports]);
  } else {
    // Like deleting your own comment: one with replies is blanked so the replies keep their thread.
    await env.DB.batch([
      env.DB.prepare(`UPDATE comments SET text = '' WHERE id = ?1 AND EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = ?1)`).bind(id),
      env.DB.prepare(`DELETE FROM comments WHERE id = ?1 AND text != ''`).bind(id),
      clearReports,
    ]);
  }
  return reportQueue(req, env);
}
