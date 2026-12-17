import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Copy, Download, ExternalLink, RefreshCw } from "lucide-react";
import { BadgePreview } from "../BadgePreview/BadgePreview";
import { QRCodeGenerator } from "../QRCodeGenerator/QRCodeGenerator";
import { Notice, Spinner } from "../common";
import { getBadgePdf } from "../../services/badge";
import { ApiError } from "../../services/api";
import { badgePath, openBlob, saveBlob, verifyUrl } from "../../utils";
import type { ParticipantBadge } from "../../types";

export function SuccessScreen({ badge }: { badge: ParticipantBadge }) {
  const reduce = useReducedMotion();
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [loadError, setLoadError] = useState("");
  const [copied, setCopied] = useState(false);

  // Fetch the PDF right away so the download button works instantly (and inside the tap, which iOS needs).
  const load = useCallback(() => {
    setLoadError("");
    setPdf(null);
    getBadgePdf(badge.accessToken)
      .then(setPdf)
      .catch((e) => setLoadError(e instanceof ApiError ? e.message : "تعذّر تحميل الملف."));
  }, [badge.accessToken]);
  useEffect(load, [load]);

  const link = `${window.location.origin}${badgePath(badge.accessToken)}`;
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* clipboard blocked: the link stays visible in the address bar */ }
  }

  return (
    <div className="text-center">
      <motion.div
        initial={reduce ? false : { scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 18 }}
        className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-pine text-white"
      >
        <Check className="h-9 w-9" strokeWidth={3} aria-hidden="true" />
      </motion.div>

      <h1 className="mt-5 text-2xl font-bold">تم التسجيل بنجاح!</h1>
      <p className="latin mt-1 text-sm font-bold tracking-wide text-gold" dir="ltr">REGISTRATION SUCCESSFUL!</p>
      <p className="mt-3 text-ink-soft">البادج الخاص بك جاهز.<span className="latin block text-sm" dir="ltr">Your personalized participant badge is ready.</span></p>

      <motion.div
        initial={reduce ? false : { y: 24, opacity: 0, rotate: -1.5 }}
        animate={{ y: 0, opacity: 1, rotate: 0 }}
        transition={{ delay: 0.25, duration: 0.5, ease: [0.2, 0.8, 0.2, 1] }}
        className="mt-6"
      >
        <BadgePreview name={badge.fullName} />
      </motion.div>

      <dl className="mt-5 grid grid-cols-2 gap-3 text-right">
        <div className="rounded-lg bg-white px-4 py-3">
          <dt className="text-xs text-ink-soft">الاسم</dt>
          <dd className="mt-0.5 font-bold break-words" dir="auto">{badge.fullName}</dd>
        </div>
        <div className="rounded-lg bg-white px-4 py-3">
          <dt className="text-xs text-ink-soft">رقم المشارك</dt>
          <dd className="latin mt-0.5 font-bold" dir="ltr">{badge.participantId}</dd>
        </div>
      </dl>

      <div className="mt-6 space-y-3">
        <button
          type="button"
          className="btn-gold w-full py-4 text-lg"
          disabled={!pdf}
          onClick={() => pdf && saveBlob(pdf, badge.fileName)}
        >
          {pdf ? <Download className="h-5 w-5" /> : <Spinner />}
          {pdf ? "تحميل البادج (PDF)" : "جارٍ تجهيز الملف…"}
        </button>
        {pdf && (
          <button type="button" className="btn-quiet w-full" onClick={() => openBlob(pdf)}>
            <ExternalLink className="h-4 w-4" /> فتح البادج في المتصفح
          </button>
        )}
        {loadError && (
          <Notice tone="error">
            {loadError}{" "}
            <button type="button" className="inline-flex items-center gap-1 font-bold underline" onClick={load}>
              <RefreshCw className="h-3.5 w-3.5" /> إعادة المحاولة
            </button>
          </Notice>
        )}
      </div>

      <section className="mt-8 rounded-lg bg-white p-5 text-right">
        <h2 className="font-bold">لاسترجاع البادج لاحقًا</h2>
        <p className="mt-1 text-sm text-ink-soft">احتفظ بهذا الرابط. يفتح صفحتك هذه من أي جهاز.</p>
        <button type="button" onClick={copyLink} className="btn-quiet btn-sm mt-3 w-full">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? "تم نسخ الرابط" : "نسخ رابط البادج"}
        </button>
      </section>

      <section className="mt-4 flex items-center gap-4 rounded-lg bg-white p-5 text-right">
        <QRCodeGenerator value={verifyUrl(badge.verifyToken)} fileBase={`verify_${badge.participantId}`} className="w-24 shrink-0" label="رمز التحقق من التسجيل" />
        <div>
          <h2 className="font-bold">رمز التحقق</h2>
          <p className="mt-1 text-sm text-ink-soft">يستطيع المنظمون مسحه للتأكد من تسجيلك. لا يحتوي على بياناتك الشخصية.</p>
        </div>
      </section>
    </div>
  );
}
