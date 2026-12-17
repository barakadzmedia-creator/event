import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { BadgeCheck, ShieldX } from "lucide-react";
import { EventHeader, PageShell, Spinner } from "../components/common";
import { verify } from "../services/registration";
import { ApiError } from "../services/api";
import { formatDateTime, hasArabic } from "../utils";
import type { Verification } from "../types";

export default function VerificationPage() {
  const { verifyToken = "" } = useParams();
  const [data, setData] = useState<Verification | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    verify(verifyToken)
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "تعذّر التحقق."));
  }, [verifyToken]);

  return (
    <PageShell>
      {!data && !error && (
        <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 text-ink-soft">
          <Spinner className="h-7 w-7 text-pine" />
          <p>جارٍ التحقق…</p>
        </div>
      )}

      {error && (
        <div className="mt-10 rounded-xl border-2 border-alert/40 bg-white p-6 text-center">
          <ShieldX className="mx-auto h-14 w-14 text-alert" />
          <h1 className="mt-3 text-xl font-bold text-alert">غير مُتحقَّق منه</h1>
          <p className="mt-2 text-ink-soft">{error}</p>
        </div>
      )}

      {data && (
        <>
          <EventHeader name={data.eventName} nameEn={data.eventNameEn} compact />
          <div className="mt-6 rounded-xl border-2 border-pine/50 bg-white p-6 text-center">
            <BadgeCheck className="mx-auto h-14 w-14 text-pine" />
            <p className="mt-2 font-bold text-pine">مشارك مسجّل</p>
            <p className="latin text-xs font-medium text-gold">REGISTERED PARTICIPANT</p>
            <p className={`mt-5 text-2xl font-bold ${hasArabic(data.participantName) ? "" : "latin"}`} dir="auto">{data.participantName}</p>
            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-right text-sm">
              <div className="flex justify-between gap-4"><dt className="text-ink-soft">رقم المشارك</dt><dd className="latin font-bold" dir="ltr">{data.participantId}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-ink-soft">الحدث</dt><dd className="font-bold">{data.eventName}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-ink-soft">حالة التسجيل</dt><dd className="font-bold text-pine">مسجّل</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-ink-soft">تاريخ التسجيل</dt><dd>{formatDateTime(data.registeredAt)}</dd></div>
            </dl>
          </div>
        </>
      )}
    </PageShell>
  );
}
