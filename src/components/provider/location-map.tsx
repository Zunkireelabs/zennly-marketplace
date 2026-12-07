"use client";

import { useEffect, useState } from "react";

/**
 * The Location map iframe. Its src is set only after hydration: while the page streams in, Location
 * briefly sits inside the viewport (the sections above haven't arrived), so a src in the HTML made
 * Chrome start the Google request at page load, then abort it when React moved the node. From the
 * mount on, native lazy loading waits until Location nears the viewport.
 */
export function LocationMap({ src, title }: { src: string; title: string }) {
  const [live, setLive] = useState<string | undefined>(undefined);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- deliberately post-hydration
  useEffect(() => setLive(src), [src]);

  return (
    <iframe
      src={live}
      title={title}
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      className="absolute inset-0 h-full w-full border-0"
    />
  );
}
