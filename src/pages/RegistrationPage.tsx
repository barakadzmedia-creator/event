import { useNavigate, Link } from "react-router-dom";
import { ClipboardList, RotateCw, SearchCheck, Ticket } from "lucide-react";
import { useConfig } from "../hooks/useConfig";
import { EventHeader, Notice, PageShell, Spinner } from "../components/common";
import { RegistrationForm } from "../components/RegistrationForm/RegistrationForm";
import { ReportWizard } from "../components/ReportWizard/ReportWizard";
import { badgePath, savedBadges } from "../utils";
import type { ParticipantBadge } from "../types";

export default function RegistrationPage() {
  const { config, error, reload } = useConfig();
  const navigate = useNavigate();
  const saved = savedBadges.list()[0];

  const done = (badge: ParticipantBadge, failedMessage?: string) => {
    savedBadges.add(badge);
    navigate(badgePath(badge.accessToken), { state: { badge, failedMessage } });
  };

  if (error) {
    return (
      <PageShell>
        <EventHeader name="التسجيل في الملتقى" />
        <div className="mt-8 space-y-4">
          <Notice tone="error">{error.message}</Notice>
          {error.code !== "NOT_CONFIGURED" && (
            <button className="btn-quiet w-full" onClick={reload}><RotateCw className="h-4 w-4" /> إعادة المحاولة</button>
          )}
        </div>
      </PageShell>
    );
  }

  if (!config) {
    return (
      <PageShell>
        <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 text-ink-soft">
          <Spinner className="h-7 w-7 text-pine" />
          <p>جارٍ التحميل…</p>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      <EventHeader name={config.eventName} nameEn={config.eventNameEn} logoUrl={config.eventLogoUrl} />
      {config.welcomeMessage && <p className="mx-auto mt-4 max-w-[34ch] text-center leading-relaxed text-ink-soft">{config.welcomeMessage}</p>}

      {saved && (
        <Link to={badgePath(saved.accessToken)} className="mt-6 flex items-center gap-3 rounded-lg border border-gold/50 bg-white px-4 py-3 text-sm hover:border-gold">
          <Ticket className="h-5 w-5 shrink-0 text-gold" />
          <span>
            لديك بادج على هذا الجهاز: <b dir="auto">{saved.fullName}</b>. <span className="underline">عرضه</span>
          </span>
        </Link>
      )}

      <div className="mt-7">
        {!config.registrationOpen ? (
          <Notice tone="info">التسجيل مغلق حاليًا. تواصل مع المنظمين لمزيد من المعلومات.</Notice>
        ) : config.registrationMode === "form" && config.formPublicUrl ? (
          <div className="space-y-4">
            <a href={config.formPublicUrl} className="btn-primary w-full py-4 text-lg">
              <ClipboardList className="h-5 w-5" /> افتح استمارة التسجيل
            </a>
            <p className="text-center text-sm leading-relaxed text-ink-soft">
              بعد إرسال الاستمارة يصلك بادج المشاركة بصيغة PDF على بريدك الإلكتروني خلال دقيقة تقريبًا.
            </p>
          </div>
        ) : config.reportEnabled ? (
          <ReportWizard config={config} onRegistered={(b) => done(b)} onBadgeFailed={(b, m) => done(b, m)} />
        ) : (
          <RegistrationForm config={config} onRegistered={(b) => done(b)} onBadgeFailed={(b, m) => done(b, m)} />
        )}
      </div>

      {config.registrationMode === "form" && (
        <Link to="/find" className="mt-8 flex items-center justify-center gap-2 text-sm font-bold text-pine underline-offset-4 hover:underline">
          <SearchCheck className="h-4 w-4" /> سجّلت ولم يصلك البادج؟ استرجعه من هنا
        </Link>
      )}
    </PageShell>
  );
}
