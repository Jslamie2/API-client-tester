import { useEffect, useRef, useState } from "react";
import { Bell, CheckCircle2, Circle, RefreshCw } from "lucide-react";
import { environmentValues, prepare, type Draft } from "../../lib/client";
import {
  bearerFor,
  browserSubscription,
  deviceFor,
  getPublicKey,
  isSubscriptionRequest,
  matchesKey,
  pushRequest,
  pushSupported,
  pushTemplateText,
  pushValues,
  PushError,
  readSubscription,
  removeRegistration,
  savedPushVariables,
  subscribeUrl,
  subscriptionTemplate,
  withPush,
  type SubscriptionData,
} from "../../lib/browserPush";
import { Btn } from "./shared";

type Props = {
  draft: Draft;
  env: string;
  token: string;
  apply: (draft: Draft, env: string) => void;
};
export function useBrowserPush({ draft, env, token, apply }: Props) {
  let visible = isSubscriptionRequest(draft);
  if (
    visible &&
    draft.url.startsWith("{{") &&
    !/^DashWisely Web API\b/i.test(draft.folder)
  ) {
    try {
      const resolved = prepare(
        { ...draft, headers: [], method: "GET" },
        env,
        "",
      ).url;
      visible = resolved.split(/[?#]/)[0].replace(/\/$/, "") === subscribeUrl;
    } catch {
      visible = false;
    }
  }
  const vars = environmentValues(env);
  const id = vars.get("device_id") || "";
  const key = vars.get("vapid_public_key") || "";
  const auth = visible ? bearerFor(draft, env, token) : "";
  const [support, setSupport] = useState(false);
  const [permission, setPermission] =
    useState<NotificationPermission>("default");
  const [worker, setWorker] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionData>();
  const [publicKey, setKey] = useState("");
  const [operation, setOperation] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState<{
    auth: string;
    id: string;
    endpoint: string;
  }>();
  const [retryLocal, setRetryLocal] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const supported = pushSupported();
    setSupport(supported);
    async function inspect() {
      if (!supported || active.current) return;
      const permission = Notification.permission;
      setPermission(permission);
      try {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const current = await reg?.pushManager.getSubscription();
        if (cancelled || active.current) return;
        setWorker(reg?.active?.state === "activated");
        if (current && permission === "granted" && matchesKey(current, key)) {
          setSubscription(readSubscription(current));
          setKey(key);
        } else {
          setSubscription(undefined);
          setKey("");
        }
      } catch {
        if (!cancelled)
          setError(
            "Could not inspect browser push settings. Check permissions and try again.",
          );
      }
    }
    void inspect();
    window.addEventListener("focus", inspect);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", inspect);
    };
  }, [visible, key]);
  const registered =
    permission === "granted" &&
    worker &&
    publicKey === key &&
    !!confirmed &&
    confirmed.auth === auth &&
    confirmed.id === id &&
    confirmed.endpoint === subscription?.endpoint;
  async function run(reset = false) {
    if (active.current) return;
    setError("");
    setNote("");
    if (!support)
      return setError(
        "Use a browser with Push API support over HTTPS or localhost.",
      );
    if (!auth)
      return setError(
        "Enter your Web API bearer token in Auth or set access_token first.",
      );
    if (
      reset &&
      !window.confirm(
        "Remove this device from the DashWisely Web API and unsubscribe this browser? The device ID will be kept.",
      )
    )
      return;
    active.current = true;
    setOperation(reset ? "Removing registration…" : "Waiting for permission…");
    let failure = "Check the notification settings for this site.";
    try {
      if (reset) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = await reg?.pushManager.getSubscription();
        if (!retryLocal) {
          if (!id || id.includes("{{"))
            throw new PushError(
              "Set the registered device_id before resetting.",
            );
          failure =
            "Could not contact the Web API. The browser subscription was kept.";
          await removeRegistration(auth, id);
          setConfirmed(undefined);
          setRetryLocal(true);
        }
        failure =
          "Backend removal succeeded. Retry Reset to finish removing the browser subscription.";
        if (
          sub &&
          !(await sub.unsubscribe()) &&
          (await reg?.pushManager.getSubscription())
        )
          throw new PushError(failure);
        setRetryLocal(false);
        setSubscription(undefined);
        setKey("");
        apply(
          { ...draft, body: subscriptionTemplate(), mode: "raw" },
          savedPushVariables(env, id, ""),
        );
        setNote(
          "Backend and browser subscriptions removed. Device ID retained.",
        );
        return;
      }
      const allowed =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      setPermission(allowed);
      if (allowed !== "granted")
        throw new PushError(
          "Notifications are not allowed. Enable them in the site permissions, then try again.",
        );
      failure =
        "Could not activate /sw.js. Check your connection and service worker settings.";
      setOperation("Activating service worker…");
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error()), 20000),
        ),
      ]);
      setWorker(reg.active?.state === "activated");
      setOperation("Retrieving VAPID public key…");
      failure =
        "Could not retrieve the VAPID public key. Check the network and CORS settings.";
      const publicKey = await getPublicKey(auth);
      setKey(publicKey);
      setOperation("Preparing browser subscription…");
      failure =
        "Push subscription failed. Check site permissions and access to the browser’s push service.";
      setSubscription(undefined);
      const data = await browserSubscription(reg.pushManager, publicKey);
      failure = "Could not save the device ID. Allow site storage and retry.";
      const device = deviceFor(auth, env);
      const next = pushRequest(draft, env, token, data.expirationTime);
      const values = savedPushVariables(env, device, publicKey);
      setSubscription(data);
      setConfirmed(undefined);
      setRetryLocal(false);
      apply(next, values);
      setNote(
        "Ready for review. Check the URL and JSON, then click Send to register with the Web API.",
      );
    } catch (e) {
      setError(e instanceof PushError ? e.message : failure);
    } finally {
      active.current = false;
      setOperation("");
    }
  }
  const data =
    visible &&
    permission === "granted" &&
    subscription &&
    key &&
    key === publicKey
      ? subscription
      : undefined;
  const sendEnv = data ? withPush(env, data) : env;
  function display(body: string) {
    if (!data) return body;
    for (const [name, value] of Object.entries({
      ...pushValues(data),
      device_id: id,
    })) {
      if (value)
        body = body.replaceAll("{{" + name + "}}", () =>
          JSON.stringify(value).slice(1, -1),
        );
    }
    return body;
  }
  function template(body: string) {
    if (!data) return body;
    const safe = pushTemplateText(body, data);
    return id ? safe.replaceAll(JSON.stringify(id), '"{{device_id}}"') : safe;
  }
  function sent(status: number, url: string, init: RequestInit) {
    if (
      init.method === "DELETE" &&
      url === subscribeUrl.replace("/subscribe", "/unsubscribe") &&
      status >= 200 &&
      status < 300
    ) {
      try {
        if (JSON.parse(String(init.body)).device_id === confirmed?.id)
          setConfirmed(undefined);
      } catch {}
      return;
    }
    if (!visible || url !== subscribeUrl) return;
    setConfirmed(undefined);
    setNote("");
    if (status !== 200 || !data || !auth || !id) return;
    try {
      const body = JSON.parse(String(init.body));
      if (
        body.device_id === id &&
        body.subscription?.endpoint === data.endpoint &&
        body.subscription?.keys?.auth === data.keys.auth &&
        body.subscription?.keys?.p256dh === data.keys.p256dh &&
        new Headers(init.headers).get("authorization") === auth
      )
        setConfirmed({ auth, id, endpoint: data.endpoint });
    } catch {}
  }
  const states: [string, boolean, string, string][] = [
    ["Browser Push Support", support, "Supported", "Unavailable"],
    [
      "Notification Permission",
      permission === "granted",
      "Granted",
      permission === "denied" ? "Denied" : "Not granted",
    ],
    ["Service Worker", worker, "Active", "Inactive"],
    ["VAPID Public Key", !!publicKey, "Retrieved", "Not retrieved"],
    [
      "Device ID",
      !!id && !id.includes("{{"),
      data ? "Generated" : "Available",
      "Not set",
    ],
    ["Browser Subscription", !!data, "Generated", "Not ready"],
    ["Backend Registration", registered, "Registered", "Not confirmed"],
  ];
  return {
    visible,
    hasAuth: !!auth,
    sendEnv,
    display,
    template,
    sent,
    operation,
    data,
    states,
    run,
    support,
    error,
    note,
    retryLocal,
  };
}

export function BrowserPush({
  push,
  busy,
}: {
  push: ReturnType<typeof useBrowserPush>;
  busy: boolean;
}) {
  return (
    <section className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/40 p-3 dark:border-blue-950 dark:bg-blue-950/20">
      <h3 className="flex items-center gap-2 font-bold">
        <Bell size={16} />
        Browser push registration
      </h3>
      <div className="grid gap-2 text-xs lg:grid-cols-2">
        {push.states.map(([label, ok, yes, no]) => (
          <div
            key={label}
            className="flex flex-wrap items-center justify-between gap-1"
          >
            <span>{label}</span>
            <span
              className={
                "inline-flex items-center gap-1 font-semibold " +
                (ok
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-zinc-500 dark:text-zinc-400")
              }
            >
              {ok ? <CheckCircle2 size={14} /> : <Circle size={14} />}
              {ok ? yes : no}
            </span>
          </div>
        ))}
      </div>
      <p className="text-xs">
        Allow notifications to create a real subscription. Uses the DashWisely
        Web API at agentic-backend.fly.dev. Keep the populated keys private.
      </p>
      {!push.support && (
        <p className="text-xs">
          Requires HTTPS or localhost and a browser with notification and push
          support.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Btn
          onClick={() => push.run()}
          disabled={
            !push.support ||
            !push.hasAuth ||
            busy ||
            !!push.operation ||
            push.retryLocal
          }
        >
          <Bell size={14} />
          Generate Browser Subscription
        </Btn>
        <Btn
          variant="ghost"
          disabled={!push.support || !push.hasAuth || busy || !!push.operation}
          onClick={() => push.run(true)}
        >
          <RefreshCw size={14} />
          Reset Browser Subscription
        </Btn>
      </div>
      <p
        role="status"
        className={
          "text-xs " +
          (push.error
            ? "text-red-600 dark:text-red-400"
            : "text-blue-700 dark:text-blue-300")
        }
      >
        {push.operation || push.error || push.note}
      </p>
    </section>
  );
}

type Entry = { at: number; payload: unknown; local: boolean };
export function PushHistory({
  redact,
}: {
  redact: (value: unknown) => unknown;
}) {
  const [entries, setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    if (!navigator.serviceWorker) return;
    function receive(event: MessageEvent) {
      const { type, payload, at } = event.data ?? {};
      if (!["PUSH_RECEIVED", "DW_PUSH", "LOCAL_TEST"].includes(type)) return;
      setEntries((prev) =>
        [
          {
            at: typeof at === "number" ? at : Date.now(),
            payload,
            local: type === "LOCAL_TEST",
          },
          ...prev,
        ].slice(0, 50),
      );
    }
    navigator.serviceWorker.addEventListener("message", receive);
    return () =>
      navigator.serviceWorker.removeEventListener("message", receive);
  }, []);
  return (
    <details className="mt-3 rounded-xl border p-3 text-sm dark:border-zinc-700">
      <summary className="cursor-pointer font-semibold">
        Notification history ({entries.length})
      </summary>
      {!entries.length ? (
        <p className="mt-2 text-xs">
          Waiting for push messages in this tab. Local tests do not confirm
          backend delivery.
        </p>
      ) : (
        <button
          className="my-2 text-xs text-blue-600"
          onClick={() => setEntries([])}
        >
          Clear history
        </button>
      )}
      {entries.map((entry, i) => {
        const p = redact(entry.payload) as {
          type?: string;
          job_id?: string;
          data?: { type?: string; job_id?: string };
        };
        return (
          <div
            className="space-y-1 border-t py-2 text-xs dark:border-zinc-700"
            key={i}
          >
            <b>
              {entry.local ? "Local test" : "Backend push"} ·{" "}
              {String(p?.data?.type ?? p?.type ?? "Notification")}
            </b>{" "}
            · {new Date(entry.at).toLocaleString()} · Job{" "}
            {String(p?.data?.job_id ?? p?.job_id ?? "—")}
            <pre className="max-h-48 overflow-auto rounded-lg bg-zinc-950 p-3 text-green-200">
              {JSON.stringify(p, null, 2)}
            </pre>
          </div>
        );
      })}
    </details>
  );
}
