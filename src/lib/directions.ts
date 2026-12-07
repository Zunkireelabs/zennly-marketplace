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

/**
 * Google's keyless embed for the Location map, found by the same text search. No API key and no
 * coordinates needed (real studios have none). English labels whatever the visitor's locale.
 */
export function mapEmbedUrl(provider: Place): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(placeQuery(provider))}&hl=en&output=embed`;
}
