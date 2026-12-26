import { useEffect, useState } from "react";
import type { SessionTiming } from "../lib/sessionTiming";
import Tester from "./components/Tester";

const params = new URLSearchParams(location.search);
const documentation = params.get("documentation");
const docs =
  documentation === null
    ? undefined
    : {
        collection: documentation,
        index: Number(params.get("endpoint") ?? NaN),
      };

// The tester opens only after the server confirms an active session.
export default function TesterPage() {
  const [timing, setTiming] = useState<SessionTiming>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const response = await fetch("/api/session", { cache: "no-store" });
      if (response.status === 401) {
        location.replace("/");
        return;
      }
      if (!response.ok) throw Error();
      const data = await response.json();
      if (active) setTiming(data);
    }
    load().catch(() => {
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, []);
  if (timing) return <Tester timing={timing} docs={docs} />;
  return (
    <p role="status" className="p-6 text-sm">
      {failed
        ? "Unable to reach the server. Check that it is running, then reload."
        : "Loading…"}
    </p>
  );
}
