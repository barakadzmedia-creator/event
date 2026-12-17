import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BadgePreview } from "../BadgePreview/BadgePreview";
import { Notice, Spinner } from "../common";
import { register } from "../../services/registration";
import { ApiError } from "../../services/api";
import { newRequestId } from "../../utils";
import type { OptionalField, ParticipantBadge, PublicConfig, RegistrationInput } from "../../types";

const NAME_ALLOWED = /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF' .-]+$/;

const LABELS: Record<OptionalField, { label: string; type: string; autoComplete: string; inputMode?: "email" | "tel"; dir?: "ltr" }> = {
  email: { label: "البريد الإلكتروني", type: "email", autoComplete: "email", inputMode: "email", dir: "ltr" },
  phone: { label: "رقم الهاتف", type: "tel", autoComplete: "tel", inputMode: "tel", dir: "ltr" },
  organization: { label: "المؤسسة / الجامعة", type: "text", autoComplete: "organization" },
};

type Errors = Partial<Record<keyof RegistrationInput, string>>;

export function validate(v: RegistrationInput, fields: PublicConfig["fields"]): Errors {
  const e: Errors = {};
  const name = v.fullName.replace(/\s+/g, " ").trim();
  if (!name) e.fullName = "اكتب اسمك الكامل كما تريده على البادج.";
  else if (name.length > 80) e.fullName = "الاسم طويل جدًا (80 حرفًا كحدّ أقصى).";
  else if (!NAME_ALLOWED.test(name)) e.fullName = "استعمل الحروف العربية أو اللاتينية فقط، بدون أرقام أو رموز.";
  else if (name.replace(/[\s.'-]/g, "").length < 3) e.fullName = "اكتب الاسم واللقب.";

  const email = v.email.trim();
  if (fields.email !== "hidden") {
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) e.email = "تحقّق من البريد الإلكتروني.";
    else if (!email && fields.email === "required") e.email = "البريد الإلكتروني مطلوب.";
  }
  const phone = v.phone.replace(/[\s().-]/g, "");
  if (fields.phone !== "hidden") {
    if (phone && !/^\+?\d{8,15}$/.test(phone)) e.phone = "تحقّق من رقم الهاتف (8 إلى 15 رقمًا).";
    else if (!phone && fields.phone === "required") e.phone = "رقم الهاتف مطلوب.";
  }
  if (fields.organization === "required" && !v.organization.trim()) e.organization = "هذا الحقل مطلوب.";
  return e;
}

interface Props {
  config: PublicConfig;
  onRegistered: (b: ParticipantBadge) => void;
  onBadgeFailed: (b: ParticipantBadge, message: string) => void;
}

export function RegistrationForm({ config, onRegistered, onBadgeFailed }: Props) {
  const [values, setValues] = useState<RegistrationInput>({ fullName: "", email: "", phone: "", organization: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState(0);
  const [formError, setFormError] = useState("");
  const requestId = useRef<string>("");
  const nameRef = useRef<HTMLInputElement>(null);

  // A new request id whenever the content changes; the same one when re-sending identical data.
  useEffect(() => { requestId.current = ""; }, [values]);

  useEffect(() => {
    if (!submitting) return;
    setStage(0);
    const t1 = setTimeout(() => setStage(1), 2500);
    const t2 = setTimeout(() => setStage(2), 9000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [submitting]);

  const set = (k: keyof RegistrationInput) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setValues((v) => ({ ...v, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    const found = validate(values, config.fields);
    setErrors(found);
    if (Object.keys(found).length) {
      (document.getElementById(`f-${Object.keys(found)[0]}`) as HTMLInputElement | null)?.focus();
      return;
    }
    if (!requestId.current) requestId.current = newRequestId();
    setSubmitting(true);
    try {
      const badge = await register(values, requestId.current);
      onRegistered(badge);
    } catch (err) {
      const ae = err instanceof ApiError ? err : new ApiError("ERROR", "حدث خطأ غير متوقع.");
      if (ae.code === "BADGE_FAILED" && ae.details) {
        onBadgeFailed(ae.details as unknown as ParticipantBadge, ae.message);
        return;
      }
      if (ae.code === "VALIDATION" && ae.details?.fields) setErrors(ae.details.fields as Errors);
      setFormError(ae.message);
    } finally {
      setSubmitting(false);
    }
  }

  const optional = (Object.keys(LABELS) as OptionalField[]).filter((k) => config.fields[k] !== "hidden");
  const stageText = ["جارٍ حفظ تسجيلك…", "جارٍ إنشاء البادج الخاص بك…", "لحظات قليلة، نجهّز ملف PDF…"][stage];

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <BadgePreview name={values.fullName} />

      <div>
        <label htmlFor="f-fullName" className="mb-1.5 block font-bold">
          الاسم الكامل <span className="text-alert" aria-hidden="true">*</span>
        </label>
        <input
          ref={nameRef}
          id="f-fullName"
          className="field text-lg"
          value={values.fullName}
          onChange={set("fullName")}
          autoComplete="name"
          dir="auto"
          maxLength={90}
          required
          aria-invalid={!!errors.fullName}
          aria-describedby={errors.fullName ? "e-fullName" : "h-fullName"}
          disabled={submitting}
        />
        {errors.fullName ? (
          <p id="e-fullName" className="mt-1.5 text-sm text-alert">{errors.fullName}</p>
        ) : (
          <p id="h-fullName" className="mt-1.5 text-sm text-ink-soft">يُطبع كما تكتبه، بالعربية أو باللاتينية.</p>
        )}
      </div>

      {optional.map((k) => {
        const f = LABELS[k];
        const req = config.fields[k] === "required";
        return (
          <div key={k}>
            <label htmlFor={`f-${k}`} className="mb-1.5 block font-bold">
              {f.label}{" "}
              {req ? <span className="text-alert" aria-hidden="true">*</span> : <span className="text-sm font-normal text-ink-soft">(اختياري)</span>}
            </label>
            <input
              id={`f-${k}`}
              className={`field ${f.dir ? "latin text-left" : ""}`}
              type={f.type}
              inputMode={f.inputMode}
              autoComplete={f.autoComplete}
              dir={f.dir ?? "auto"}
              value={values[k]}
              onChange={set(k)}
              maxLength={k === "organization" ? 120 : 80}
              required={req}
              aria-invalid={!!errors[k]}
              aria-describedby={errors[k] ? `e-${k}` : undefined}
              disabled={submitting}
            />
            {errors[k] && <p id={`e-${k}`} className="mt-1.5 text-sm text-alert">{errors[k]}</p>}
          </div>
        );
      })}

      {formError && <Notice tone="error">{formError}</Notice>}

      <button type="submit" className="btn-primary w-full py-4 text-lg" disabled={submitting}>
        {submitting ? <Spinner /> : null}
        {submitting ? "جارٍ التسجيل…" : "سجّل الآن"}
      </button>
      <AnimatePresence>
        {submitting && (
          <motion.p
            key={stage}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="text-center text-sm text-ink-soft"
            aria-live="polite"
          >
            {stageText}
          </motion.p>
        )}
      </AnimatePresence>
    </form>
  );
}
