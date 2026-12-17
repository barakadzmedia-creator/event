import { useState, type FormEvent } from "react";
import { LockKeyhole } from "lucide-react";
import { AdminDashboard } from "../components/AdminDashboard/AdminDashboard";
import { Notice, Spinner } from "../components/common";
import { login, session } from "../services/admin";
import { ApiError } from "../services/api";

export default function AdminPage() {
  const [authed, setAuthed] = useState(() => !!session.get());
  if (authed) return <AdminDashboard onSignOut={() => setAuthed(false)} />;
  return <LoginForm onDone={() => setAuthed(true)} />;
}

function LoginForm({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError("");
    try {
      await login(password);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّر تسجيل الدخول.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lattice flex min-h-dvh items-center justify-center px-5">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl bg-white p-7 shadow-[0_1px_0_#d6e4d8]">
        <LockKeyhole className="h-8 w-8 text-pine" />
        <h1 className="mt-3 text-xl font-bold">لوحة الإدارة</h1>
        <p className="mt-1 text-sm text-ink-soft">أدخل كلمة مرور المدير.</p>
        <label htmlFor="pw" className="mt-6 mb-1.5 block text-sm font-bold">كلمة المرور</label>
        <input id="pw" type="password" className="field latin" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
        <button className="btn-primary mt-5 w-full" disabled={busy || !password}>
          {busy && <Spinner />} دخول
        </button>
      </form>
    </div>
  );
}
