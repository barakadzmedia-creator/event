import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { SearchCheck } from "lucide-react";
import { EventHeader, Notice, PageShell, Spinner } from "../components/common";
import { useConfig } from "../hooks/useConfig";
import { findBadge } from "../services/registration";
import { ApiError } from "../services/api";
import { badgePath, savedBadges } from "../utils";

/** Badge lookup for participants who registered through the Google Form. */
export default function FindBadgePage() {
  const { config } = useConfig();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !name.trim()) return setError("اكتب البريد الإلكتروني والاسم الكامل.");
    setBusy(true);
    setError("");
    try {
      const b = await findBadge(email.trim(), name.trim());
      savedBadges.add(b);
      navigate(badgePath(b.accessToken), { state: { badge: b } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّر البحث.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageShell>
      <EventHeader name={config?.eventName ?? "استرجاع البادج"} nameEn={config?.eventNameEn} logoUrl={config?.eventLogoUrl} compact />
      <h2 className="mt-8 text-xl font-bold">استرجاع بادج المشاركة</h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-soft">اكتب البريد الإلكتروني والاسم الكامل كما أدخلتهما في استمارة التسجيل.</p>
      <form onSubmit={submit} noValidate className="mt-6 space-y-5">
        <label className="block">
          <span className="mb-1.5 block font-bold">البريد الإلكتروني</span>
          <input className="field latin text-left" dir="ltr" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
        </label>
        <label className="block">
          <span className="mb-1.5 block font-bold">الاسم الكامل</span>
          <input className="field" dir="auto" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} disabled={busy} />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn-primary w-full py-4 text-lg" disabled={busy}>
          {busy ? <Spinner /> : <SearchCheck className="h-5 w-5" />} عرض البادج
        </button>
      </form>
    </PageShell>
  );
}
