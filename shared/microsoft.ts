// Reads products from Microsoft's store catalogue. Shared by the Worker's lookups (worker/fetchers/sources.ts) and the
// daily Xbox list (scripts/xbox-list.mjs), which Node runs as it is: keep this file free of imports.

/** Titles compared without case, marks or punctuation. */
export const normalizeTitle = (t: string) =>
  t
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[’']/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** An Xbox game's address after /xbox/. The id alone finds it, so a changed title doesn't break old links. */
export const xboxPath = (title: string, id: string) => `${normalizeTitle(title).replace(/ /g, '-').slice(0, 60).replace(/-$/, '') || 'game'}-${id.toLowerCase()}`;

interface MsAvailability {
  Actions?: string[];
  RemediationRequired?: boolean; // only for people with a subscription, such as Game Pass
  Conditions?: { StartDate?: string; EndDate?: string; ClientConditions?: { AllowedPlatforms?: { PlatformName: string }[] } };
  OrderManagementData?: { Price?: { CurrencyCode: string; ListPrice: number; MSRP: number } };
}
export interface MsProduct {
  ProductId: string;
  ProductKind: string;
  LocalizedProperties: { ProductTitle: string; DeveloperName?: string; PublisherName?: string; Images?: { ImagePurpose: string; Uri: string; ImagePositionInfo?: string }[]; CMSVideos?: { HLS?: string | null; Caption?: string; PreviewImage?: { Uri?: string } | null }[] }[];
  MarketProperties?: { OriginalReleaseDate?: string; UsageData?: { AggregateTimeSpan: string; AverageRating: number; RatingCount: number }[] }[];
  Properties?: { Category?: string; Attributes?: { Name: string }[]; XboxConsoleGenCompatible?: string[] | null };
  DisplaySkuAvailabilities: { Sku: { Properties?: { Packages?: { PlatformDependencies?: { PlatformName: string }[] }[] } }; Availabilities: MsAvailability[] }[];
}

/** Xbox Play Anywhere: one purchase for Xbox and PC. */
export const msPlayAnywhere = (p: MsProduct) => (p.Properties?.Attributes ?? []).some((a) => a.Name === 'XPA');

export const msRunsOn = (p: MsProduct, platform: string) =>
  p.DisplaySkuAvailabilities.some((s) => (s.Sku.Properties?.Packages ?? []).some((pk) => (pk.PlatformDependencies ?? []).some((d) => d.PlatformName === platform)));

/** Sold for Windows PCs: a desktop package, or Xbox Play Anywhere. */
export const msOnPc = (p: MsProduct) => msPlayAnywhere(p) || msRunsOn(p, 'Windows.Desktop');

/** Sold for Xbox consoles. Editions carry no package of their own, only the list of consoles they play on. */
export const msOnXbox = (p: MsProduct) => (p.Properties?.XboxConsoleGenCompatible ?? []).length > 0 || msPlayAnywhere(p) || msRunsOn(p, 'Windows.Xbox');

/** The price anyone can buy at right now, the regular price, and when a sale ends. `platform` keeps only what is sold for it. */
export function msPrice(p: MsProduct, platform?: string, now = Date.now()) {
  let best: { price: number; base: number; endsAt: string | null } | null = null;
  for (const s of p.DisplaySkuAvailabilities) {
    for (const a of s.Availabilities) {
      const pr = a.OrderManagementData?.Price;
      if (!pr || pr.CurrencyCode !== 'INR' || !a.Actions?.includes('Purchase') || pr.ListPrice <= 0 || a.RemediationRequired) continue;
      if (platform && !a.Conditions?.ClientConditions?.AllowedPlatforms?.some((x) => x.PlatformName === platform)) continue;
      const start = a.Conditions?.StartDate ? Date.parse(a.Conditions.StartDate) : 0;
      const end = a.Conditions?.EndDate ? Date.parse(a.Conditions.EndDate) : Infinity;
      if (start > now || end < now) continue;
      if (!best || pr.ListPrice < best.price) {
        best = { price: pr.ListPrice, base: Math.max(pr.MSRP, pr.ListPrice), endsAt: pr.ListPrice < pr.MSRP && end < Date.parse('9000-01-01') ? new Date(end).toISOString() : null };
      }
    }
  }
  return best;
}
