import { hasArabic } from "../../utils";

interface Props {
  name: string;
  placeholder?: string;
  className?: string;
}

/**
 * Screen version of the badge's name panel: brackets, "مشارك", the name, "PARTICIPANT".
 * It previews where the name goes; the PDF itself is drawn by the server from the original artwork.
 */
export function BadgePreview({ name, placeholder = "اسمك الكامل", className = "" }: Props) {
  const shown = name.trim();
  const len = shown.length || placeholder.length;
  const size = len <= 14 ? "text-[1.9rem]" : len <= 22 ? "text-[1.6rem]" : len <= 32 ? "text-[1.3rem]" : "text-[1.1rem]";
  return (
    <div className={`brackets rounded-md bg-white px-[12%] py-[9%] text-center shadow-[0_1px_0_#d6e4d8] ${className}`} aria-hidden="true">
      <i /><i /><i /><i />
      <p className="text-xl font-bold leading-none text-leaf">مشارك</p>
      <p
        className={`${size} my-3 min-h-[2.6rem] font-bold leading-tight break-words transition-[font-size] duration-200 ${shown ? "text-pine" : "text-pine/25"} ${shown && !hasArabic(shown) ? "latin" : ""}`}
        dir="auto"
      >
        {shown || placeholder}
      </p>
      <p className="latin text-[0.8rem] font-normal leading-none tracking-[0.42em] text-gold">PARTICIPANT</p>
    </div>
  );
}
