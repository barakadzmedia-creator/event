import { useCallback, useEffect, useState } from "react";
import { LogOut, QrCode, RefreshCw, Settings as SettingsIcon, Users } from "lucide-react";
import { Notice, Spinner } from "../common";
import { ParticipantsTable } from "../ParticipantsTable/ParticipantsTable";
import { QRCodeGenerator } from "../QRCodeGenerator/QRCodeGenerator";
import { SettingsPanel } from "./SettingsPanel";
import { listParticipants, logout, regenerateFailed, session } from "../../services/admin";
import { ApiError } from "../../services/api";
import { fetchConfig } from "../../services/registration";
import type { AdminParticipant, AdminStats, PublicConfig } from "../../types";

type Tab = "participants" | "settings" | "qr";

export function AdminDashboard({ onSignOut }: { onSignOut: () => void }) {
  const [tab, setTab] = useState<Tab>("participants");
  const [data, setData] = useState<{ stats: AdminStats; participants: AdminParticipant[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [bulk, setBulk] = useState<"" | "running">("");
  const [info, setInfo] = useState("");

  const handleError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.code === "UNAUTHORIZED") {
      session.clear();
      onSignOut();
      return;
    }
    setError(e instanceof ApiError ? e.message : "حدث خطأ غير متوقع.");
  }, [onSignOut]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try { setData(await listParticipants()); } catch (e) { handleError(e); } finally { setLoading(false); }
  }, [handleError]);

  useEffect(() => { load(); }, [load]);
  const [pub, setPub] = useState<PublicConfig | null>(null);
  useEffect(() => { if (tab === "qr") fetchConfig().then(setPub).catch(handleError); }, [tab, handleError]);

  async function regenAll() {
    setBulk("running");
    setInfo("");
    try {
      const r = await regenerateFailed();
      setInfo(`تمت إعادة المحاولة لـ ${r.attempted} بادج: نجح ${r.succeeded}${r.remaining ? `، وبقي ${r.remaining} (أعد التشغيل لإكمالها)` : ""}.`);
      await load();
    } catch (e) { handleError(e); } finally { setBulk(""); }
  }

  const stats = data?.stats;
  const formMode = pub?.registrationMode === "form" && !!pub.formPublicUrl;
  const registrationUrl = formMode ? pub!.formPublicUrl : `${window.location.origin}/`;
  const findUrl = `${window.location.origin}/find`;
  const tabs: Array<{ id: Tab; label: string; icon: typeof Users }> = [
    { id: "participants", label: "المشاركون", icon: Users },
    { id: "settings", label: "الإعدادات", icon: SettingsIcon },
    { id: "qr", label: "رمز التسجيل", icon: QrCode },
  ];

  return (
    <div className="min-h-dvh bg-mist">
      <header className="bg-forest text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <img src="/assets/event-emblem.png" alt="" className="h-9 rounded bg-white/95 p-0.5" />
            <p className="font-bold">لوحة الإدارة</p>
          </div>
          <button className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/10" onClick={() => logout().finally(onSignOut)}>
            <LogOut className="h-4 w-4" /> خروج
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-8">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-line sm:grid-cols-4">
          {[
            { k: "إجمالي المشاركين", v: stats?.total },
            { k: "تسجيلات اليوم", v: stats?.today },
            { k: "بادجات جاهزة", v: stats?.generated },
            { k: "بادجات فشلت", v: stats?.failed, alert: !!stats?.failed },
          ].map((s) => (
            <div key={s.k} className="bg-white px-5 py-5">
              <dt className="text-sm text-ink-soft">{s.k}</dt>
              <dd className={`latin mt-1 text-3xl font-bold ${s.alert ? "text-alert" : "text-forest"}`}>{s.v ?? "—"}</dd>
            </div>
          ))}
        </dl>

        <nav className="mt-8 flex gap-1 border-b border-line" aria-label="أقسام لوحة الإدارة">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-bold ${tab === t.id ? "border-pine text-pine" : "border-transparent text-ink-soft hover:text-forest"}`}
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </button>
          ))}
        </nav>

        <div className="mt-6 space-y-4">
          {error && <Notice tone="error">{error}</Notice>}
          {info && <Notice tone="success">{info}</Notice>}

          {tab === "participants" && (
            <>
              <div className="flex flex-wrap justify-end gap-2">
                {!!stats?.failed && (
                  <button className="btn-primary btn-sm" onClick={regenAll} disabled={!!bulk}>
                    {bulk ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} إعادة إنشاء البادجات الفاشلة ({stats.failed})
                  </button>
                )}
                <button className="btn-quiet btn-sm" onClick={load} disabled={loading}>
                  {loading ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} تحديث
                </button>
              </div>
              {data ? (
                <ParticipantsTable participants={data.participants} onChanged={load} onError={handleError} />
              ) : (
                <div className="flex justify-center py-16"><Spinner className="h-7 w-7 text-pine" /></div>
              )}
            </>
          )}

          {tab === "settings" && <SettingsPanel onError={handleError} />}

          {tab === "qr" && (
            !pub ? <div className="flex justify-center py-16"><Spinner className="h-7 w-7 text-pine" /></div> : (
            <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
              <div className="rounded-xl bg-white p-8 text-center">
                <h2 className="text-lg font-bold">{formMode ? "رمز QR لاستمارة التسجيل (Google Forms)" : "رمز QR لصفحة التسجيل"}</h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">اطبعه على الملصقات واللافتات. يفتح التسجيل مباشرة بكاميرا الهاتف.</p>
                <div className="mt-6">
                  <QRCodeGenerator value={registrationUrl} fileBase="registration-qr" downloads className="w-64" label="رمز QR للتسجيل" />
                </div>
                <p className="latin mt-4 text-sm break-all text-ink-soft" dir="ltr">{registrationUrl}</p>
              </div>
              {formMode && (
                <div className="rounded-xl bg-white p-8 text-center">
                  <h2 className="font-bold">رمز استرجاع البادج</h2>
                  <p className="mt-1 text-sm text-ink-soft">لمن لم يصله البريد: يفتح صفحة الاسترجاع بالبريد والاسم.</p>
                  <div className="mt-5">
                    <QRCodeGenerator value={findUrl} fileBase="find-badge-qr" downloads className="w-40" label="رمز QR لاسترجاع البادج" />
                  </div>
                  <p className="latin mt-3 text-xs text-ink-soft" dir="ltr">{findUrl}</p>
                </div>
              )}
            </div>)
          )}
        </div>
      </div>
    </div>
  );
}
