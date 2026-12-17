import { lazy, Suspense } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import RegistrationPage from "./pages/RegistrationPage";
import SuccessPage from "./pages/SuccessPage";
import VerificationPage from "./pages/VerificationPage";
import FindBadgePage from "./pages/FindBadgePage";
import { PageShell, Spinner } from "./components/common";

// The admin area is loaded only when someone opens /admin.
const AdminPage = lazy(() => import("./pages/AdminPage"));

function NotFound() {
  return (
    <PageShell>
      <div className="mt-16 text-center">
        <h1 className="text-xl font-bold">الصفحة غير موجودة</h1>
        <Link to="/" className="btn-primary mt-6">الذهاب إلى صفحة التسجيل</Link>
      </div>
    </PageShell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="flex min-h-dvh items-center justify-center"><Spinner className="h-7 w-7 text-pine" /></div>}>
        <Routes>
          <Route path="/" element={<RegistrationPage />} />
          <Route path="/badge/:accessToken" element={<SuccessPage />} />
          <Route path="/verify/:verifyToken" element={<VerificationPage />} />
          <Route path="/find" element={<FindBadgePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
