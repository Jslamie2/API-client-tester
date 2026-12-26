import { useEffect, useState } from "react";

// Signs out here and in every other tab of this browser.
export function useSignOut() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === "dw-signed-out") location.replace("/");
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  async function signOut() {
    try {
      const response = await fetch("/api/session", { method: "DELETE" });
      if (!response.ok) throw Error();
      localStorage.setItem("dw-signed-out", String(Date.now()));
      location.replace("/");
    } catch {
      setFailed(true);
    }
  }
  return { signOut, failed };
}
