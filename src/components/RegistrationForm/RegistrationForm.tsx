import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BadgePreview } from "../BadgePreview/BadgePreview";
import { Notice, Spinner } from "../common";
import { register } from "../../services/registration";
import { ApiError } from "../../services/api";
import { newRequestId } from "../../utils";
import WILAYAS from "../../../shared/wilayas.json";
import type { ParticipantBadge, RegistrationInput } from "../../types";

const NAME_ALLOWED = /^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF' .-]+$/;
const LETTERS = /[A-Za-z\u00C0-\u024F\u0620-\u064A\u066E-\u06D3\u06FA-\u06FF]/g;

const toLatinDigits = (s: string) =>
  s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

type Errors = Partial<Record<keyof RegistrationInput, string>>;
const ORDER: Array<keyof RegistrationInput> = ["fullName", "role", "wilaya", "phone"];

/** Same rules as validateWebRegistration_ on the server. Every field is required. */
function validate(v: RegistrationInput): Errors {
  const e: Errors = {};
  const name = v.fullName.replace(/\s+/g, " ").trim();
  if (!name) e.fullName = "اكتب اسمك الكامل كما تريده على البادج.";
  else if (name.length > 80) e.fullName = "الاسم طويل جدًا (80 حرفًا كحدّ أقصى).";
  else if (!NAME_ALLOWED.test(name)) e.fullName = "استعمل الحروف العربية أو اللاتينية فقط، بدون أرقام أو رموز.";
  else if (name.replace(/[\s.'-]/g, "").length < 3) e.fullName = "اكتب الاسم واللقب.";

  const role = v.role.replace(/\s+/g, " ").trim();
  if (!role) e.role = "اكتب صفتك.";
  else if (role.length > 80) e.role = "الصفة طويلة جدًا (80 حرفًا كحدّ أقصى).";
  else if ((role.match(LETTERS) || []).length < 2) e.role = "اكتب صفتك بالحروف.";

  if (!v.wilaya) e.wilaya = "اختر ولايتك.";
  else if (!WILAYAS.includes(v.wilaya)) e.wilaya = "اختر الولاية من القائمة.";

  const phone = toLatinDigits(v.phone).replace(/[\s().-]/g, "");
  if (!phone) e.phone = "اكتب رقم هاتفك.";
  else if (!/^\+?\d{8,15}$/.test(phone)) e.phone = "تحقّق من رقم الهاتف (8 إلى 15 رقمًا).";
  return e;
}

interface Props {
  onRegistered: (b: ParticipantBadge) => void;
  onBadgeFailed: (b: ParticipantBadge, message: string) => void;
}

export function RegistrationForm({ onRegistered, onBadgeFailed }: Props) {
  const [values, setValues] = useState<RegistrationInput>({ fullName: "", role: "", wilaya: "", phone: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState(0);
  const [formError, setFormError] = useState("");
  const requestId = useRef<string>("");

  // A new request id whenever the content changes; the same one when re-sending identical data.
  useEffect(() => { requestId.current = ""; }, [values]);

  useEffect(() => {
    if (!submitting) return;
    setStage(0);
    const t1 = setTimeout(() => setStage(1), 2500);
    const t2 = setTimeout(() => setStage(2), 9000);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [submitting]);

  const set = (k: keyof RegistrationInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = k === "phone" ? toLatinDigits(e.target.value) : e.target.value;
    setValues((v) => ({ ...v, [k]: value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const focusFirst = (e: Errors) => {
    const first = ORDER.find((k) => e[k]);
    if (first) document.getElementById(`f-${first}`)?.focus();
  };

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (submitting) return;
    setFormError("");
    const found = validate(values);
    setErrors(found);
    if (Object.keys(found).length) { focusFirst(found); return; }
    if (!requestId.current) requestId.current = newRequestId();
    setSubmitting(true);
    try {
      const badge = await register({ ...values, phone: toLatinDigits(values.phone).trim() }, requestId.current);
      onRegistered(badge);
    } catch (err) {
      const ae = err instanceof ApiError ? err : new ApiError("ERROR", "حدث خطأ غير متوقع.");
      if (ae.code === "BADGE_FAILED" && ae.details) {
        onBadgeFailed(ae.details as unknown as ParticipantBadge, ae.message);
        return;
      }
      if (ae.code === "VALIDATION" && ae.details?.fields) {
        const fe = ae.details.fields as Errors;
        setErrors(fe);
        focusFirst(fe);
      } else if (ae.code === "DUPLICATE" && ae.details?.field === "phone") {
        setErrors({ phone: ae.message });
        focusFirst({ phone: ae.message });
      }
      setFormError(ae.message);
    } finally {
      setSubmitting(false);
    }
  }

  const stageText = ["جارٍ حفظ تسجيلك…", "جارٍ إنشاء البادج الخاص بك…", "لحظات قليلة، نجهّز ملف PDF…"][stage];
  const describe = (k: keyof RegistrationInput, hint?: boolean) => (errors[k] ? `e-${k}` : hint ? `h-${k}` : undefined);
  const err = (k: keyof RegistrationInput) => errors[k] && <p id={`e-${k}`} className="mt-1.5 text-sm text-alert">{errors[k]}</p>;
  const label = (k: keyof RegistrationInput, text: string) => (
    <label htmlFor={`f-${k}`} className="mb-1.5 block font-bold">
      {text} <span className="text-alert" aria-hidden="true">*</span>
    </label>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <BadgePreview name={values.fullName} />

      <div>
        {label("fullName", "الاسم الكامل")}
        <input id="f-fullName" className="field text-lg" value={values.fullName} onChange={set("fullName")} autoComplete="name" dir="auto"
          maxLength={90} required aria-invalid={!!errors.fullName} aria-describedby={describe("fullName", true)} disabled={submitting} />
        {errors.fullName ? err("fullName") : <p id="h-fullName" className="mt-1.5 text-sm text-ink-soft">يُطبع على البادج كما تكتبه، بالعربية أو باللاتينية.</p>}
      </div>

      <div>
        {label("role", "الصفة")}
        <input id="f-role" className="field" value={values.role} onChange={set("role")} dir="auto" maxLength={90} required
          placeholder="مثال: مسؤول لجنة الشباب الولائية" aria-invalid={!!errors.role} aria-describedby={describe("role")} disabled={submitting} />
        {err("role")}
      </div>

      <div>
        {label("wilaya", "الولاية")}
        <select id="f-wilaya" className="field" value={values.wilaya} onChange={set("wilaya")} required
          aria-invalid={!!errors.wilaya} aria-describedby={describe("wilaya")} disabled={submitting}>
          <option value="">اختر ولايتك…</option>
          {WILAYAS.map((w) => <option key={w} value={w}>{w}</option>)}
        </select>
        {err("wilaya")}
      </div>

      <div>
        {label("phone", "رقم الهاتف")}
        <input id="f-phone" className="field latin text-left" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" maxLength={20} required
          placeholder="0X XX XX XX XX" value={values.phone} onChange={set("phone")}
          aria-invalid={!!errors.phone} aria-describedby={describe("phone")} disabled={submitting} />
        {err("phone")}
      </div>

      {formError && <Notice tone="error">{formError}</Notice>}

      <button type="submit" className="btn-primary w-full py-4 text-lg" disabled={submitting}>
        {submitting ? <Spinner /> : null}
        {submitting ? "جارٍ التسجيل…" : "سجّل الآن"}
      </button>
      <AnimatePresence>
        {submitting && (
          <motion.p key={stage} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="text-center text-sm text-ink-soft" aria-live="polite">
            {stageText}
          </motion.p>
        )}
      </AnimatePresence>
    </form>
  );
}
