import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { RotateCw } from "lucide-react";
import { Notice, PageShell, Spinner } from "../components/common";
import { SuccessScreen } from "../components/SuccessScreen/SuccessScreen";
import { BadgePreview } from "../components/BadgePreview/BadgePreview";
import { getBadgeInfo, retryBadge } from "../services/badge";
import { ApiError } from "../services/api";
import { savedBadges } from "../utils";
import type { ParticipantBadge } from "../types";

export default function SuccessPage() {
  const { accessToken = "" } = useParams();
  const location = useLocation() as { state?: { badge?: ParticipantBadge; failedMessage?: string } };
  const fromState = location.state?.badge?.accessToken === accessToken ? location.state.badge : undefined;

  const [badge, setBadge] = useState<ParticipantBadge | undefined>(fromState);
  const [error, setError] = useState("");
  const [retryMsg, setRetryMsg] = useState(location.state?.failedMessage ?? "");
  const [retrying, setRetrying] = useState(false);

  // After a refresh (no navigation state) the badge is looked up again from its private link.
  useEffect(() => {
    if (fromState) return;
    getBadgeInfo(accessToken)
      .then((b) => { setBadge(b); savedBadges.add(b); })
      .catch((e) => setError(e instanceof ApiError ? e.message : "تعذّر العثور على البادج."));
  }, [accessToken, fromState]);

  async function retry() {
    setRetrying(true);
    setRetryMsg("");
    try {
      const b = await retryBadge(accessToken);
      setBadge(b);
      savedBadges.add(b);
    } catch (e) {
      setRetryMsg(e instanceof ApiError ? e.message : "تعذّر إنشاء البادج.");
    } finally {
      setRetrying(false);
    }
  }

  let body;
  if (error) {
    body = (
      <div className="space-y-4">
        <Notice tone="error">{error}</Notice>
        <Link to="/" className="btn-quiet w-full">العودة إلى صفحة التسجيل</Link>
      </div>
    );
  } else if (!badge) {
    body = (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 text-ink-soft">
        <Spinner className="h-7 w-7 text-pine" />
        <p>جارٍ استرجاع البادج…</p>
      </div>
    );
  } else if (badge.badgeStatus === "Generated") {
    body = <SuccessScreen badge={badge} />;
  } else {
    body = (
      <div className="space-y-5 text-center">
        <h1 className="text-2xl font-bold">تم حفظ تسجيلك</h1>
        <p className="text-ink-soft">
          رقم المشارك: <b className="latin" dir="ltr">{badge.participantId}</b>
          <br />
          البادج لم يُنشأ بعد. أعد المحاولة الآن، أو لاحقًا من هذا الرابط نفسه.
        </p>
        <BadgePreview name={badge.fullName} />
        {retryMsg && <Notice tone="error">{retryMsg}</Notice>}
        <button className="btn-primary w-full py-4" onClick={retry} disabled={retrying}>
          {retrying ? <Spinner /> : <RotateCw className="h-5 w-5" />}
          {retrying ? "جارٍ إنشاء البادج…" : "إعادة إنشاء البادج"}
        </button>
      </div>
    );
  }

  return <PageShell>{body}</PageShell>;
}
