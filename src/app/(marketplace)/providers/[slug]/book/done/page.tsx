import { DoneStep } from "@/components/booking/done-step";
import { BookingGifts } from "@/components/festive/decorations";

export default function Page() {
  return (
    <>
      <DoneStep />
      {/* The gifts arrive only once the booking is made, above the footer. Clipped so the slide-in adds no sideways scroll. */}
      <div className="-mr-4 overflow-x-clip">
        <BookingGifts className="ml-auto block w-[150px] sm:w-[220px]" />
      </div>
    </>
  );
}
