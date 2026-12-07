import type { Provider } from "@/lib/providers";

/** Google Maps search for the studio by name and address: the "Get directions" link. */
export function directionsUrl(provider: Pick<Provider, "name" | "address">): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${provider.name} ${provider.address}`)}`;
}
