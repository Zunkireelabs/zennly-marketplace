import { platformReviews } from "@/lib/placeholder-data";

/**
 * "Reviews" — what customers said about finding studios on Zennly. Title stays plain for SEO.
 */
export function Reviews() {
  return (
    <section className="mx-auto max-w-7xl px-6 pt-16">
      <h2 className="text-2xl font-normal leading-[1.4] text-foreground sm:text-[32px] sm:leading-[45px]">
        Reviews
      </h2>

      <div className="mt-6 flex gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {platformReviews.map((review) => (
          <article
            key={review.reviewerName}
            className="flex w-72 shrink-0 flex-col gap-4 rounded-[var(--radius-lg)] bg-muted p-6"
          >
            <span role="img" aria-label={`${review.rating} out of 5 stars`} className="flex gap-0.5 text-accent">
              {Array.from({ length: 5 }).map((_, i) => (
                <svg
                  key={i}
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill={i + 1 <= review.rating ? "currentColor" : i < review.rating ? "url(#review-half-star)" : "none"}
                  stroke="currentColor"
                  strokeWidth="1.5"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="review-half-star">
                      <stop offset="50%" stopColor="currentColor" />
                      <stop offset="50%" stopColor="currentColor" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d="M12 3l2.6 5.6 6.1.6-4.6 4.2 1.3 6-5.4-3.1-5.4 3.1 1.3-6L3.3 9.2l6.1-.6L12 3Z" />
                </svg>
              ))}
            </span>

            <div>
              <p className="text-sm font-semibold text-foreground">{review.headline}</p>
              <p className="mt-1.5 text-sm leading-[1.6] text-muted-foreground">{review.body}</p>
            </div>

            <div className="mt-auto flex items-center gap-3 pt-2">
              <span
                aria-hidden
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-full)] text-sm font-semibold text-white"
                style={{ background: review.tone }}
              >
                {review.reviewerName[0]}
              </span>
              <span>
                <span className="block text-sm font-semibold text-foreground">
                  {review.reviewerName}
                </span>
                <span className="block text-xs text-muted-foreground">
                  Zennly customer
                </span>
              </span>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
