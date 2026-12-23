import type { Provider } from "@/lib/providers";

type Place = Pick<Provider, "name" | "address">;

/**
 * The text Google searches for a studio: name, then address. The map embed and the "Get directions"
 * link both use it, so they always land on the same Google listing.
 */
export function placeQuery(provider: Place): string {
  return `${provider.name}, ${provider.address}`;
}

/** Google Maps search for the studio by name and address: the "Get directions" link. */
export function directionsUrl(provider: Place): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(placeQuery(provider))}`;
}

/** ZMKT-141: bookX's Map link when it is a real http(s) URL; anything else (javascript:, junk, empty) is null. */
export function validMapsUrl(mapsUrl?: string | null): string | null {
  try {
    const u = new URL((mapsUrl ?? "").trim());
    if (u.protocol === "https:" || u.protocol === "http:") return u.href;
  } catch {
    // not a URL
  }
  return null;
}

/** ZMKT-141: the "Get directions" link for one branch: its Map link when valid, otherwise today's name + address search. */
export function branchDirectionsUrl(name: string, address: string, mapsUrl?: string | null): string {
  return validMapsUrl(mapsUrl) ?? directionsUrl({ name, address });
}

/**
 * Google's keyless embed for the Location map, found by the same text search. No API key and no
 * coordinates needed (real studios have none). English labels whatever the visitor's locale.
 */
export function mapEmbedUrl(provider: Place & { branchPin?: string }): string {
  // A chosen outlet's own "lat,lng": a name search can land on the studio's other outlet.
  return `https://www.google.com/maps?q=${encodeURIComponent(provider.branchPin ?? placeQuery(provider))}&hl=en&output=embed`;
}
