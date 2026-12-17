import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileUp, ImageUp, RotateCcw, Save, Eye } from "lucide-react";
import { Notice, Spinner } from "../common";
import { changePassword, getSettings, resetTemplate, saveSettings, testRender, uploadLogo, uploadTemplate } from "../../services/admin";
import { ApiError } from "../../services/api";
import { fileToBase64, openBlob } from "../../utils";
import type { FieldMode, OptionalField, Settings, SystemInfo } from "../../types";

const FIELD_NAMES: Record<OptionalField, string> = { email: "البريد الإلكتروني", phone: "رقم الهاتف", organization: "المؤسسة / الجامعة" };
const MODE_NAMES: Record<FieldMode, string> = { hidden: "مخفي", optional: "اختياري", required: "إلزامي" };
const DUP_NAMES = { email: "البريد الإلكتروني", phone: "رقم الهاتف", name: "الاسم الكامل" } as const;

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-6 first:border-t-0 first:pt-0">
      <h3 className="font-bold">{title}</h3>
      {hint && <p className="mt-1 text-sm text-ink-soft">{hint}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg bg-[#f7faf7] px-4 py-3">
      <span>{label}</span>
      <span className="relative inline-flex">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-line transition-colors peer-checked:bg-pine peer-focus-visible:outline-3 peer-focus-visible:outline-gold" />
        <span className="absolute top-0.5 right-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:-translate-x-5" />
      </span>
    </label>
  );
}

export function SettingsPanel({ onError }: { onError: (e: unknown) => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [previewName, setPreviewName] = useState("Tahar Touhami");
  const [busy, setBusy] = useState<"" | "preview" | "template" | "logo" | "reset" | "pw">("");
  const [pw, setPw] = useState({ current: "", next: "" });
  const logoInput = useRef<HTMLInputElement>(null);
  const tplInput = useRef<HTMLInputElement>(null);

  const load = () => getSettings().then((r) => { setS(r.settings); setSys(r.system); }).catch(onError);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  if (!s || !sys) return <div className="flex justify-center py-16"><Spinner className="h-7 w-7 text-pine" /></div>;

  const patch = (p: Partial<Settings>) => setS({ ...s, ...p });
  const say = (tone: "success" | "error", text: string) => { setMsg({ tone, text }); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const fail = (e: unknown) => {
    if (e instanceof ApiError && e.code === "UNAUTHORIZED") return onError(e);
    say("error", e instanceof ApiError ? e.message : "حدث خطأ.");
  };

  async function save() {
    if (!s) return;
    setSaving(true);
    setMsg(null);
    try {
      const r = await saveSettings(s);
      setS(r.settings);
      if (r.warning) say("error", `تم حفظ الإعدادات، لكن ${r.warning}`);
      else say("success", "تم حفظ الإعدادات.");
    } catch (e) { fail(e); } finally { setSaving(false); }
  }

  async function run(kind: typeof busy, fn: () => Promise<void>) {
    setBusy(kind);
    setMsg(null);
    try { await fn(); } catch (e) { fail(e); } finally { setBusy(""); }
  }

  return (
    <div className="rounded-xl bg-white p-6">
      {msg && <div className="mb-6"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
      {!sys.renderConfigured && <div className="mb-6"><Notice tone="error">خدمة إنشاء البادج غير مُهيّأة (RENDER_URL / RENDER_SECRET). راجع دليل النشر.</Notice></div>}

      <Section title="التسجيل">
        <Toggle label="التسجيل مفتوح" checked={s.registrationOpen} onChange={(v) => patch({ registrationOpen: v })} />
        <Toggle label="استمارة تقرير اللجنة ضمن صفحة التسجيل" checked={s.reportEnabled} onChange={(v) => patch({ reportEnabled: v })} />
        <Toggle label="منع التسجيل المكرر" checked={s.duplicatePrevention} onChange={(v) => patch({ duplicatePrevention: v })} />
        {s.duplicatePrevention && (
          <fieldset className="rounded-lg border border-line px-4 py-3">
            <legend className="px-1 text-sm text-ink-soft">يُعتبر التسجيل مكررًا إذا تطابق:</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {(Object.keys(DUP_NAMES) as Array<keyof typeof DUP_NAMES>).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-pine"
                    checked={s.duplicateKeys.includes(k)}
                    onChange={(e) => patch({ duplicateKeys: e.target.checked ? [...s.duplicateKeys, k] : s.duplicateKeys.filter((x) => x !== k) })}
                  />
                  {DUP_NAMES[k]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </Section>

      <Section
        title="التسجيل عبر Google Forms"
        hint={sys.formConnected ? "الاستمارة مربوطة. كل إرسال يُنشئ تسجيلًا وبادجًا تلقائيًا." : "لم تُربط استمارة بعد: ضع FORM_ID في إعدادات السكربت ثم شغّل connectForm()."}
      >
        {sys.formConnected && (
          <>
            <div className="flex items-center justify-between gap-4">
              <span>طريقة التسجيل</span>
              <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label="طريقة التسجيل">
                {([["form", "استمارة Google"], ["web", "صفحة التسجيل"]] as const).map(([m, label]) => (
                  <button key={m} type="button" role="radio" aria-checked={s.registrationMode === m} onClick={() => patch({ registrationMode: m })}
                    className={`px-3 py-1.5 text-sm ${s.registrationMode === m ? "bg-pine text-white" : "bg-white text-forest hover:bg-mist"}`}>{label}</button>
                ))}
              </div>
            </div>
            <Toggle label="إرسال البادج بالبريد الإلكتروني بعد التسجيل" checked={s.emailBadge} onChange={(v) => patch({ emailBadge: v })} />
            <p className="text-sm text-ink-soft">
              رسائل متبقية اليوم: <b className="latin">{sys.emailQuota >= 0 ? sys.emailQuota : "—"}</b>
              {sys.emailQuota >= 0 && sys.emailQuota < 50 && " — عند نفادها يُنشأ البادج ويسترجعه المشارك من صفحة الاسترجاع."}
            </p>
            {!sys.publicAppUrlSet && <Notice tone="error">PUBLIC_APP_URL غير مضبوط في إعدادات السكربت: لن تحتوي الرسائل على رابط صفحة البادج.</Notice>}
            <details className="rounded-lg border border-line px-4 py-3">
              <summary className="cursor-pointer text-sm font-bold">عناوين الأسئلة في الاستمارة</summary>
              <p className="mt-2 text-sm text-ink-soft">اتركها فارغة ليتعرّف النظام عليها تلقائيًا. اكتب العنوان كما هو في الاستمارة حرفيًا إن لم يُتعرّف عليه.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {([["fullName", "الاسم الكامل"], ["firstName", "الاسم (إن كان منفصلًا)"], ["lastName", "اللقب (إن كان منفصلًا)"], ["email", "البريد الإلكتروني"], ["phone", "رقم الهاتف"], ["organization", "المؤسسة / الجامعة"]] as const).map(([k, label]) => (
                  <label key={k} className="block text-sm"><span className="mb-1 block text-ink-soft">{label}</span>
                    <input className="field py-2" dir="auto" value={s.formQuestions[k]} onChange={(e) => patch({ formQuestions: { ...s.formQuestions, [k]: e.target.value } })} /></label>
                ))}
              </div>
            </details>
          </>
        )}
      </Section>

      <Section title="حقول صفحة التسجيل" hint="تخص صفحة التسجيل على الموقع فقط. الاسم الكامل إلزامي دائمًا.">
        {(Object.keys(FIELD_NAMES) as OptionalField[]).map((f) => (
          <div key={f} className="flex items-center justify-between gap-4">
            <span>{FIELD_NAMES[f]}</span>
            <div className="inline-flex overflow-hidden rounded-lg border border-line" role="radiogroup" aria-label={FIELD_NAMES[f]}>
              {(Object.keys(MODE_NAMES) as FieldMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={s.fields[f] === m}
                  onClick={() => patch({ fields: { ...s.fields, [f]: m } })}
                  className={`px-3 py-1.5 text-sm ${s.fields[f] === m ? "bg-pine text-white" : "bg-white text-forest hover:bg-mist"}`}
                >
                  {MODE_NAMES[m]}
                </button>
              ))}
            </div>
          </div>
        ))}
      </Section>

      <Section title="معلومات الحدث">
        <label className="block"><span className="mb-1.5 block text-sm font-bold">اسم الحدث</span>
          <input className="field" value={s.eventName} onChange={(e) => patch({ eventName: e.target.value })} maxLength={150} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-bold">اسم الحدث بالإنجليزية</span>
          <input className="field latin" dir="ltr" value={s.eventNameEn} onChange={(e) => patch({ eventNameEn: e.target.value })} maxLength={150} /></label>
        <label className="block"><span className="mb-1.5 block text-sm font-bold">رسالة الترحيب</span>
          <textarea className="field min-h-24" value={s.welcomeMessage} onChange={(e) => patch({ welcomeMessage: e.target.value })} maxLength={300} /></label>
        <div>
          <span className="mb-1.5 block text-sm font-bold">شعار الحدث</span>
          <div className="flex items-center gap-4">
            <img src={s.eventLogoUrl || "/assets/event-emblem.png"} alt="" className="h-16 w-24 rounded border border-line object-contain" />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-quiet btn-sm" disabled={!!busy} onClick={() => logoInput.current?.click()}>
                {busy === "logo" ? <Spinner className="h-4 w-4" /> : <ImageUp className="h-4 w-4" />} رفع شعار
              </button>
              {s.eventLogoUrl && <button type="button" className="btn-quiet btn-sm" onClick={() => patch({ eventLogoUrl: "" })}>الشعار الافتراضي</button>}
            </div>
            <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (f) run("logo", async () => { const r = await uploadLogo(await fileToBase64(f), f.type); patch({ eventLogoUrl: r.eventLogoUrl }); say("success", "تم رفع الشعار وحفظه."); });
            }} />
          </div>
          <input className="field latin mt-3 text-sm" dir="ltr" placeholder="https://… (أو ضع رابط صورة عامًّا)" value={s.eventLogoUrl} onChange={(e) => patch({ eventLogoUrl: e.target.value })} />
        </div>
        <label className="block"><span className="mb-1.5 block text-sm font-bold">بادئة رقم المشارك</span>
          <input className="field latin w-40" dir="ltr" value={s.idPrefix} onChange={(e) => patch({ idPrefix: e.target.value })} maxLength={12} />
          <span className="latin mt-1 block text-xs text-ink-soft" dir="ltr">{s.idPrefix}0001</span></label>
      </Section>

      <div className="sticky bottom-4 z-10 py-2">
        <button className="btn-primary w-full shadow-lg" onClick={save} disabled={saving}>
          {saving ? <Spinner /> : <Save className="h-5 w-5" />} حفظ الإعدادات
        </button>
      </div>

      <Section title="قالب البادج" hint={sys.customTemplate ? "يُستعمل حاليًا قالب مرفوع." : "يُستعمل حاليًا القالب الأصلي للملتقى."}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1"><span className="mb-1.5 block text-sm">اسم للتجربة</span>
            <input className="field" dir="auto" value={previewName} onChange={(e) => setPreviewName(e.target.value)} maxLength={80} /></label>
          <button type="button" className="btn-quiet" disabled={!!busy || !previewName.trim()} onClick={() => run("preview", async () => { const r = await testRender(previewName); openBlob(r.blob); })}>
            {busy === "preview" ? <Spinner className="h-4 w-4" /> : <Eye className="h-4 w-4" />} معاينة PDF
          </button>
        </div>
        <p className="text-sm text-ink-soft">القالب البديل يجب أن يكون PDF بصفحة واحدة بمقاس 100×135 مم وبنفس موضع خانة الاسم.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-quiet btn-sm" disabled={!!busy} onClick={() => tplInput.current?.click()}>
            {busy === "template" ? <Spinner className="h-4 w-4" /> : <FileUp className="h-4 w-4" />} رفع قالب PDF
          </button>
          {sys.customTemplate && (
            <button type="button" className="btn-quiet btn-sm" disabled={!!busy} onClick={() => run("reset", async () => { await resetTemplate(); await load(); say("success", "تمت العودة إلى القالب الأصلي."); })}>
              <RotateCcw className="h-4 w-4" /> العودة إلى القالب الأصلي
            </button>
          )}
          <input ref={tplInput} type="file" accept="application/pdf" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (f) run("template", async () => { await uploadTemplate(await fileToBase64(f)); await load(); say("success", "تم اختبار القالب وتفعيله."); });
          }} />
        </div>
      </Section>

      <Section title="الملفات">
        <div className="flex flex-wrap gap-2 text-sm">
          <a className="btn-quiet btn-sm" href={sys.spreadsheetUrl} target="_blank" rel="noreferrer">فتح جدول Google Sheets</a>
          <a className="btn-quiet btn-sm" href={sys.driveFolderUrl} target="_blank" rel="noreferrer">فتح مجلد البادجات في Drive</a>
        </div>
      </Section>

      <Section title="كلمة مرور المدير">
        <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={(e) => {
          e.preventDefault();
          run("pw", async () => { await changePassword(pw.current, pw.next); setPw({ current: "", next: "" }); say("success", "تم تغيير كلمة المرور."); });
        }}>
          <input type="password" className="field latin" dir="ltr" placeholder="الحالية" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
          <input type="password" className="field latin" dir="ltr" placeholder="الجديدة (10 أحرف على الأقل)" autoComplete="new-password" minLength={10} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
          <button className="btn-quiet" disabled={!!busy || !pw.current || pw.next.length < 10}>{busy === "pw" && <Spinner className="h-4 w-4" />} تغيير</button>
        </form>
      </Section>
    </div>
  );
}
