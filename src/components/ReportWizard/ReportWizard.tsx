import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, ArrowRight, RotateCcw, Send } from "lucide-react";
import { BadgePreview } from "../BadgePreview/BadgePreview";
import { Notice, Spinner } from "../common";
import { validate as validateIdentity } from "../RegistrationForm/RegistrationForm";
import { register } from "../../services/registration";
import { ApiError } from "../../services/api";
import { newRequestId } from "../../utils";
import { REPORT_FORM } from "../../data/reportForm";
import type { ParticipantBadge, PublicConfig, RegistrationInput, ReportAnswers, ReportQuestion } from "../../types";

const TEXT_MAX = 5000;
const DRAFT_KEY = "registration_draft_v1";

type Errors = Record<string, string | undefined>;
interface Draft { step: number; identity: RegistrationInput; answers: ReportAnswers }

const draft = {
  load(): Draft | null {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      return d && typeof d === "object" && d.identity && d.answers ? d : null;
    } catch { return null; }
  },
  save(d: Draft) {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); } catch { /* storage unavailable */ }
  },
  clear() {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
  },
};

const toLatinDigits = (s: string) =>
  s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
const today = () => new Date().toISOString().slice(0, 10);

/** Mirrors validateReport_ on the server, so most mistakes are caught before sending. */
function checkQuestion(q: ReportQuestion, raw: string, answers: ReportAnswers): string | undefined {
  const v = raw.trim();
  if (!v) return "هذا السؤال إجباري.";
  if (q.type === "text" && v.length > 120) return "النص طويل جدًا (120 حرفًا كحدّ أقصى).";
  if (q.type === "textarea" && v.length > TEXT_MAX) return `النص طويل جدًا (${TEXT_MAX} حرف كحدّ أقصى).`;
  if (q.type === "number") {
    if (!/^\d{1,6}$/.test(toLatinDigits(v))) return "اكتب عددًا صحيحًا.";
    if (q.id === "membersActive" && /^\d+$/.test(toLatinDigits(answers.membersTotal ?? "")) &&
        Number(toLatinDigits(v)) > Number(toLatinDigits(answers.membersTotal))) return "عدد الناشطين لا يمكن أن يفوق العدد الإجمالي للأعضاء.";
  }
  if (q.type === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < "1950-01-01") return "تاريخ غير صالح.";
    if (v > today()) return "التاريخ لا يمكن أن يكون في المستقبل.";
  }
  return undefined;
}

const sections = REPORT_FORM.sections;
const STEP_COUNT = sections.length + 1; // step 0: participant details
const stepTitle = (i: number) => (i === 0 ? "بيانات المشارك" : sections[i - 1].title);
const stepOfField = (key: string) => {
  if (!key.startsWith("report.")) return 0;
  const id = key.slice(7);
  const i = sections.findIndex((s) => s.questions.some((q) => q.id === id));
  return i < 0 ? 0 : i + 1;
};

interface Props {
  config: PublicConfig;
  onRegistered: (b: ParticipantBadge) => void;
  onBadgeFailed: (b: ParticipantBadge, message: string) => void;
}

export function ReportWizard({ config, onRegistered, onBadgeFailed }: Props) {
  const initial = useMemo(() => draft.load(), []);
  const [step, setStep] = useState(() => Math.min(Math.max(initial?.step ?? 0, 0), STEP_COUNT - 1));
  const [identity, setIdentity] = useState<RegistrationInput>(initial?.identity ?? { fullName: "", email: "", phone: "", organization: "" });
  const [answers, setAnswers] = useState<ReportAnswers>(initial?.answers ?? {});
  const [restored, setRestored] = useState(!!initial && (initial.identity.fullName || Object.keys(initial.answers).length > 0));
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [dir, setDir] = useState(1);
  const requestId = useRef("");
  const topRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const reduce = useReducedMotion();

  // Long answers must survive a closed tab or a dropped connection.
  useEffect(() => {
    const t = setTimeout(() => draft.save({ step, identity, answers }), 400);
    return () => clearTimeout(t);
  }, [step, identity, answers]);
  useEffect(() => { requestId.current = ""; }, [identity, answers]);

  useLayoutEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    topRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    headingRef.current?.focus({ preventScroll: true });
  }, [step, reduce]);

  const setId = (k: keyof RegistrationInput) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setIdentity((v) => ({ ...v, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };
  const setAnswer = (id: string, value: string) => {
    setAnswers((a) => ({ ...a, [id]: value }));
    const key = "report." + id;
    if (errors[key]) setErrors((x) => ({ ...x, [key]: undefined }));
  };

  function stepErrors(i: number): Errors {
    if (i === 0) return validateIdentity(identity, { ...config.fields, organization: "hidden" });
    const e: Errors = {};
    for (const q of sections[i - 1].questions) {
      const m = checkQuestion(q, answers[q.id] ?? "", answers);
      if (m) e["report." + q.id] = m;
    }
    return e;
  }

  function focusField(key: string) {
    requestAnimationFrame(() => document.getElementById(`f-${key}`)?.focus());
  }

  function go(next: number) {
    setDir(next > step ? 1 : -1);
    setFormError("");
    setStep(next);
  }

  function nextStep() {
    const e = stepErrors(step);
    setErrors((x) => ({ ...x, ...e }));
    const first = Object.keys(e).find((k) => e[k]);
    if (first) { focusField(first); return; }
    go(step + 1);
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (submitting) return;
    if (step < STEP_COUNT - 1) { nextStep(); return; }
    // Check every step: a draft restored from an older visit may have gaps.
    for (let i = 0; i < STEP_COUNT; i++) {
      const e = stepErrors(i);
      const first = Object.keys(e).find((k) => e[k]);
      if (first) {
        setErrors((x) => ({ ...x, ...e }));
        if (i !== step) go(i);
        focusField(first);
        return;
      }
    }
    if (!requestId.current) requestId.current = newRequestId();
    setSubmitting(true);
    setFormError("");
    const payload: ReportAnswers = {};
    for (const s of sections) for (const q of s.questions) {
      const v = answers[q.id] ?? "";
      payload[q.id] = q.type === "number" ? toLatinDigits(v.trim()) : v;
    }
    try {
      const badge = await register({ ...identity, organization: "" }, requestId.current, payload);
      draft.clear();
      onRegistered(badge);
    } catch (err) {
      const ae = err instanceof ApiError ? err : new ApiError("ERROR", "حدث خطأ غير متوقع.");
      if (ae.code === "BADGE_FAILED" && ae.details) {
        draft.clear();
        onBadgeFailed(ae.details as unknown as ParticipantBadge, ae.message);
        return;
      }
      if (ae.code === "VALIDATION" && ae.details?.fields) {
        const fe = ae.details.fields as Errors;
        setErrors(fe);
        const first = Object.keys(fe)[0];
        if (first) {
          const s = stepOfField(first);
          if (s !== step) go(s);
          focusField(first);
        }
      } else if (ae.code === "DUPLICATE") {
        if (step !== 0) go(0);
      }
      setFormError(ae.message);
    } finally {
      setSubmitting(false);
    }
  }

  function restart() {
    draft.clear();
    setIdentity({ fullName: "", email: "", phone: "", organization: "" });
    setAnswers({});
    setErrors({});
    setRestored(false);
    go(0);
  }

  const last = step === STEP_COUNT - 1;
  const section = step > 0 ? sections[step - 1] : null;

  return (
    <form onSubmit={submit} noValidate>
      <div ref={topRef} className="scroll-mt-4" />
      {restored && (
        <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-line bg-white px-4 py-3 text-sm">
          <span>استرجعنا ما كتبته سابقًا على هذا الجهاز.</span>
          <button type="button" className="inline-flex shrink-0 items-center gap-1 font-bold text-pine hover:underline" onClick={restart}>
            <RotateCcw className="h-4 w-4" /> ابدأ من جديد
          </button>
        </div>
      )}

      <StepRail step={step} />

      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div
          key={step}
          custom={dir}
          initial={reduce ? false : { opacity: 0, x: -24 * dir }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: 24 * dir }}
          transition={{ duration: 0.18 }}
          className="mt-6"
        >
          <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold leading-snug text-forest outline-none">{stepTitle(step)}</h2>

          {step === 0 ? (
            <div className="mt-5 space-y-5">
              <BadgePreview name={identity.fullName} />
              <IdentityField k="fullName" label="الاسم الكامل (يُطبع على البادج)" required value={identity.fullName} onChange={setId("fullName")}
                error={errors.fullName} hint="يُطبع كما تكتبه، بالعربية أو باللاتينية." autoComplete="name" big disabled={submitting} />
              {config.fields.email !== "hidden" && (
                <IdentityField k="email" label="البريد الإلكتروني" required={config.fields.email === "required"} value={identity.email} onChange={setId("email")}
                  error={errors.email} type="email" inputMode="email" autoComplete="email" ltr disabled={submitting} />
              )}
              {config.fields.phone !== "hidden" && (
                <IdentityField k="phone" label="رقم الهاتف" required={config.fields.phone === "required"} value={identity.phone} onChange={setId("phone")}
                  error={errors.phone} type="tel" inputMode="tel" autoComplete="tel" ltr disabled={submitting} />
              )}
              <div className="rounded-lg border border-gold/40 bg-[#fdf8ec] px-4 py-3 text-sm leading-relaxed">
                <p className="font-bold">بعد هذه الخطوة: {REPORT_FORM.title}</p>
                <ul className="mt-2 list-disc space-y-1 ps-5 text-ink-soft">
                  {REPORT_FORM.instructions.map((t) => <li key={t}>{t}</li>)}
                </ul>
                <p className="mt-2 text-ink-soft">كل الأسئلة إجبارية. ما تكتبه يُحفظ على هذا الجهاز حتى ترسل.</p>
              </div>
            </div>
          ) : (
            <>
              {section!.description && <p className="mt-2 leading-relaxed text-ink-soft">{section!.description}</p>}
              <div className="mt-6 space-y-6">
                {section!.questions.map((q) => (
                  <Question key={q.id} q={q} value={answers[q.id] ?? ""} onChange={(v) => setAnswer(q.id, v)} error={errors["report." + q.id]} disabled={submitting} />
                ))}
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>

      {formError && <div className="mt-6"><Notice tone="error">{formError}</Notice></div>}

      <div className="mt-8 flex gap-3">
        {step > 0 && (
          <button type="button" className="btn-quiet px-4" onClick={() => go(step - 1)} disabled={submitting}>
            <ArrowRight className="h-4 w-4" /> السابق
          </button>
        )}
        <button type="submit" className={`btn-primary flex-1 py-3.5 ${last ? "text-base sm:text-lg" : "text-lg"}`} disabled={submitting}>
          {submitting ? <Spinner /> : last ? <Send className="h-5 w-5 -scale-x-100" /> : null}
          {submitting ? "جارٍ الإرسال وإنشاء البادج…" : last ? "أرسل واحصل على البادج" : "التالي"}
          {!submitting && !last && <ArrowLeft className="h-4 w-4" />}
        </button>
      </div>
      {submitting && <p className="mt-3 text-center text-sm text-ink-soft" aria-live="polite">نحفظ إجاباتك ونجهّز ملف PDF، قد يستغرق ذلك نصف دقيقة.</p>}
    </form>
  );
}

function StepRail({ step }: { step: number }) {
  return (
    <div>
      <p className="text-sm text-ink-soft">
        الخطوة <b className="text-forest">{step + 1}</b> من {STEP_COUNT}
      </p>
      <ol className="mt-2 flex gap-1" aria-hidden="true">
        {Array.from({ length: STEP_COUNT }, (_, i) => (
          <li key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i < step ? "bg-gold" : i === step ? "bg-pine" : "bg-line"}`} />
        ))}
      </ol>
    </div>
  );
}

function FieldLabel({ id, children, required = true }: { id: string; children: React.ReactNode; required?: boolean }) {
  return (
    <label htmlFor={id} className="mb-1.5 block font-bold leading-snug">
      {children}{" "}
      {required ? <span className="text-alert" aria-hidden="true">*</span> : <span className="text-sm font-normal text-ink-soft">(اختياري)</span>}
    </label>
  );
}

function ErrorText({ id, error }: { id: string; error?: string }) {
  return error ? <p id={`e-${id}`} className="mt-1.5 text-sm text-alert">{error}</p> : null;
}

interface IdentityFieldProps {
  k: keyof RegistrationInput; label: string; required: boolean; value: string; error?: string; hint?: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; type?: string; inputMode?: "email" | "tel";
  autoComplete?: string; ltr?: boolean; big?: boolean; disabled?: boolean;
}
function IdentityField({ k, label, required, value, error, hint, onChange, type = "text", inputMode, autoComplete, ltr, big, disabled }: IdentityFieldProps) {
  return (
    <div>
      <FieldLabel id={`f-${k}`} required={required}>{label}</FieldLabel>
      <input id={`f-${k}`} className={`field ${big ? "text-lg" : ""} ${ltr ? "latin text-left" : ""}`} type={type} inputMode={inputMode}
        autoComplete={autoComplete} dir={ltr ? "ltr" : "auto"} value={value} onChange={onChange} maxLength={k === "fullName" ? 90 : 80}
        aria-invalid={!!error} aria-describedby={error ? `e-${k}` : hint ? `h-${k}` : undefined} disabled={disabled} />
      {error ? <ErrorText id={k} error={error} /> : hint ? <p id={`h-${k}`} className="mt-1.5 text-sm text-ink-soft">{hint}</p> : null}
    </div>
  );
}

function Question({ q, value, onChange, error, disabled }: { q: ReportQuestion; value: string; onChange: (v: string) => void; error?: string; disabled?: boolean }) {
  const id = `f-report.${q.id}`;
  const described = error ? `e-report.${q.id}` : undefined;

  if (q.type === "radio") {
    return (
      <fieldset aria-describedby={described}>
        <legend className="mb-2 font-bold leading-snug">{q.label} <span className="text-alert" aria-hidden="true">*</span></legend>
        <div className="grid gap-2">
          {q.options!.map((o, i) => (
            <label key={o} className={`flex cursor-pointer items-center gap-3 rounded-lg border bg-white px-4 py-3 transition-colors has-[:checked]:border-pine has-[:checked]:bg-[#eef8f0] ${error ? "border-alert" : "border-line hover:border-pine/60"}`}>
              <input id={i === 0 ? id : undefined} type="radio" name={q.id} value={o} checked={value === o} onChange={() => onChange(o)} disabled={disabled} className="h-4 w-4 accent-[var(--color-pine)]" />
              <span>{o}</span>
            </label>
          ))}
        </div>
        <ErrorText id={`report.${q.id}`} error={error} />
      </fieldset>
    );
  }

  return (
    <div>
      <FieldLabel id={id}>{q.label}</FieldLabel>
      {q.type === "select" ? (
        <select id={id} className="field" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={described} disabled={disabled}>
          <option value="">اختر…</option>
          {q.options!.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : q.type === "textarea" ? (
        <AutoTextarea id={id} value={value} onChange={onChange} error={error} described={described} disabled={disabled} />
      ) : q.type === "date" ? (
        <input id={id} type="date" className="field latin text-left" dir="ltr" max={today()} min="1950-01-01" value={value}
          onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={described} disabled={disabled} />
      ) : q.type === "number" ? (
        <input id={id} type="text" inputMode="numeric" className="field latin max-w-40 text-left" dir="ltr" maxLength={6} value={value}
          onChange={(e) => onChange(toLatinDigits(e.target.value).replace(/[^\d]/g, ""))} aria-invalid={!!error} aria-describedby={described} disabled={disabled} />
      ) : (
        <input id={id} type="text" className="field" dir="auto" maxLength={120} value={value} onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error} aria-describedby={described} disabled={disabled} />
      )}
      <ErrorText id={`report.${q.id}`} error={error} />
    </div>
  );
}

function AutoTextarea({ id, value, onChange, error, described, disabled }: { id: string; value: string; onChange: (v: string) => void; error?: string; described?: string; disabled?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight + 2, 560) + "px";
  }, [value]);
  const near = value.length > TEXT_MAX * 0.8;
  return (
    <>
      <textarea ref={ref} id={id} rows={4} dir="auto" className="field min-h-28 resize-y leading-relaxed" value={value} maxLength={TEXT_MAX}
        onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} aria-describedby={described} disabled={disabled} />
      {near && <p className="mt-1 text-xs text-ink-soft latin" dir="ltr">{value.length} / {TEXT_MAX}</p>}
    </>
  );
}
