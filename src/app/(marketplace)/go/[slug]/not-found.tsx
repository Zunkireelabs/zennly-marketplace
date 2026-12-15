import Link from "next/link";
import { SiteNav } from "@/components/layout/site-nav";
import { Footer } from "@/components/layout/footer";
import { pillClass } from "@/components/ui/pill";

export default function GoNotFound() {
  return (
    <>
      <SiteNav />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 py-24 text-center">
        <h1 className="font-serif text-3xl leading-tight sm:text-4xl">Online booking isn&apos;t available for this studio.</h1>
        <p className="mt-3 text-muted-foreground">Please contact them directly.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/" className={pillClass({ selected: true })}>
            Go to Zennly
          </Link>
        </div>
      </main>
      <Footer />
    </>
  );
}
