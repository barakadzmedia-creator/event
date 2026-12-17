import { AlertTriangle, CheckCircle2, Info, Loader2 } from "lucide-react";
import type { ReactNode } from "react";

export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden="true" />;
}

type Tone = "error" | "success" | "info";
const toneStyle: Record<Tone, string> = {
  error: "border-alert/30 bg-[#fdf1f1] text-alert",
  success: "border-pine/30 bg-[#eef8f0] text-pine",
  info: "border-gold/40 bg-[#fdf8ec] text-forest",
};
const toneIcon: Record<Tone, ReactNode> = {
  error: <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />,
  success: <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />,
  info: <Info className="mt-0.5 h-5 w-5 shrink-0" />,
};

export function Notice({ tone = "info", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-3 rounded-lg border px-4 py-3 text-sm leading-relaxed ${toneStyle[tone]}`}>
      {toneIcon[tone]}
      <div>{children}</div>
    </div>
  );
}

export function EventHeader({ name, nameEn, logoUrl, compact = false }: { name: string; nameEn?: string; logoUrl?: string; compact?: boolean }) {
  return (
    <header className="text-center">
      <img
        src={logoUrl || "/assets/event-emblem.png"}
        alt=""
        className={`mx-auto object-contain ${compact ? "h-16" : "h-28 sm:h-32"}`}
        onError={(e) => { (e.currentTarget as HTMLImageElement).src = "/assets/event-emblem.png"; }}
      />
      <h1 className={`mt-3 font-bold leading-snug text-forest ${compact ? "text-lg" : "text-2xl sm:text-[1.75rem]"}`}>{name}</h1>
      {nameEn && <p className="latin mt-1 text-[0.8rem] font-medium text-alert/90">{nameEn}</p>}
    </header>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="lattice flex min-h-dvh flex-col">
      <main className="mx-auto w-full max-w-md flex-1 px-5 pt-8 pb-10 sm:pt-12">{children}</main>
      <footer className="pb-6 text-center">
        <img src="/assets/association-logo.png" alt="جمعية البركة الجزائرية للعمل الخيري والإنساني" className="mx-auto h-9 opacity-80" />
      </footer>
    </div>
  );
}
