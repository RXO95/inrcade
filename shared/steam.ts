// Shared by the wishlist import form and the Worker, so both read a pasted profile the same way.

/** A Steam profile link, a 17-digit Steam id, or a custom profile name. */
export function parseSteamProfile(input: string): { id: string } | { name: string } | null {
  const s = input.trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  const id = s.match(/^(?:(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/)?(7656119\d{10})$/);
  if (id) return { id: id[1] };
  const name = s.match(/^(?:(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/id\/)?([A-Za-z0-9_-]{2,32})$/);
  return name ? { name: name[1] } : null;
}

export const PROFILE_HELP = 'Paste your Steam profile link, like steamcommunity.com/id/yourname or steamcommunity.com/profiles/7656119…';
