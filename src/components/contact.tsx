import { phoneDigits } from "@/lib/format";

// One-tap WhatsApp and Call buttons for a phone number.
export function ContactButtons({ phone, text, small = false }: { phone: string | null | undefined; text?: string; small?: boolean }) {
  const d = phoneDigits(phone);
  if (d.length < 6) return null;
  const cls = small ? "rounded-md border border-neutral-300 bg-white px-2 py-1 text-xs font-semibold hover:bg-neutral-100" : "btn-outline !px-3 !py-1.5 text-xs";
  const wa = `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
  return (
    <>
      <a href={wa} target="_blank" rel="noopener noreferrer" className={cls}>✆ WhatsApp</a>
      <a href={`tel:+${d}`} className={cls}>Call</a>
    </>
  );
}
