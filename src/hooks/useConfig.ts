import { useEffect, useState } from "react";
import { fetchConfig } from "../services/registration";
import { ApiError } from "../services/api";
import type { PublicConfig } from "../types";

export function useConfig() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setError(null);
    fetchConfig()
      .then((c) => {
        if (!live) return;
        setConfig(c);
        document.title = `التسجيل — ${c.eventName}`;
      })
      .catch((e) => live && setError(e instanceof ApiError ? e : new ApiError("ERROR", String(e))));
    return () => { live = false; };
  }, [attempt]);

  return { config, error, reload: () => setAttempt((n) => n + 1) };
}
