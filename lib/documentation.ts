import {
  withParams,
  paramsFromUrl,
  requestText,
  type Draft,
  type Pair,
} from "./client.ts";
import { formatJson, jsonTemplate, renderJson } from "./jsonBody.ts";

export type Guide = {
  summary: string;
  setup: string;
  verify: string;
  responses?: string;
};
export function rootOf(folder: string) {
  return folder.split(" / ")[0];
}
export function inCollection(d: Draft, collection: string) {
  return (
    rootOf(d.folder) === collection &&
    !(d.folder === "My requests" && d.name === d.url)
  );
}

// These describe saved operations. The actual URL, parameters and fields always
// come from the user's request. No endpoint is inserted into a collection.
const recipes: Record<string, [string, string, string]> = {
  add_route: [
    "Submit one order for route analysis.",
    "Attach a test screenshot if the form has an image field. Enter coordinates for the same pickup area and check the device or order key.",
    "Record any job ID returned. Look it up to distinguish acceptance from completed analysis.",
  ],
  add_simultaneous_route: [
    "Compare simultaneous offers from two delivery apps.",
    "Use a single location for both offers. For the web form, attach a different screenshot to each images row and preserve their order.",
    "Check that the result accounts for both offers. If queued, track the returned job until it finishes.",
  ],
  fetch_all_active_order: [
    "Inspect the current active order set.",
    "Submit a test order first and keep its key.",
    "Locate the new order and compare its state with the single-order lookup.",
  ],
  fetch_active_order_by_key: [
    "Look up the active order associated with a cache key.",
    "Replace the final path segment with the full test key, including its prefix.",
    "Compare the returned order with the one submitted under that key.",
  ],
  fetch_active_order_by_user: [
    "Inspect active orders for one user.",
    "Use the final path segment for the test user identifier.",
    "Check that each order belongs to the requested user.",
  ],
  delete_order_from_cache: [
    "Remove one cached order.",
    "Look up a disposable order first. Put its exact key in Params. This changes server data.",
    "Repeat the lookup and check that only the targeted entry is gone.",
  ],
  signup: [
    "Create a test account using a name, email and password.",
    "Use a new address you control and a unique test password. Check the inbox for a verification challenge.",
    "Check for account creation or a verification prompt. Continue with Verify OTP if requested.",
  ],
  login: [
    "Exchange test account credentials for a signed-in session.",
    "Use a verified email and its password. Check the host variable because this request can use a different server from Signup.",
    "If a token is issued, enter it under Auth and use Me to check the account identity.",
  ],
  "verify otp": [
    "Complete a one-time verification challenge.",
    "Request a code first. Keep the same test account context and enter the latest code, preserving any leading zeros.",
    "Check the verification outcome before continuing to login or reset the password.",
  ],
  "resend otp": [
    "Request a replacement verification code.",
    "Use the same address as the pending challenge. Avoid repeated sends.",
    "Check the test inbox for a new code, then use Verify OTP.",
  ],
  "forget password": [
    "Start password recovery.",
    "Provide a test address you control. This may send a real email.",
    "Check the recovery inbox and follow the supplied verification steps before resetting.",
  ],
  "reset password": [
    "Replace the password after account recovery.",
    "Complete verification first. Enter the same new test password in both password fields.",
    "Sign in with the new password and confirm the correct account via Me.",
  ],
  "signup-phone (in progress)": [
    "Exercise the phone registration flow under development.",
    "The saved request does not establish a phone payload. Confirm its format with the API owner before using a test number.",
    "Record the challenge or validation response in these notes. Treat this flow as unfinished.",
  ],
  me: [
    "Inspect the identity associated with the active session.",
    "Set the test account’s bearer token under Auth.",
    "Compare the account ID and profile with the user who signed in.",
  ],
  "google auth (signup/login)": [
    "Sign up or sign in using a Google identity credential.",
    "Supply a fresh ID token for the configured test client. Keep credentials out of documentation.",
    "Check the session identity against the Google test account.",
  ],
  "get user": [
    "Read a user record.",
    "Set the appropriate session and review any user selector in Params.",
    "Compare the returned identifier and profile with your test record.",
  ],
  "get all users": [
    "Inspect the user directory.",
    "Use a test account with directory access and review any paging parameters.",
    "Check that visible users match the permissions of the caller.",
  ],
  "delerte a user (for test)": [
    "Delete a disposable test account.",
    "Verify the target email and server before sending. This can permanently remove account data.",
    "Repeat the user lookup to verify the target is no longer present.",
  ],
  "create post": [
    "Publish a community post with optional test media.",
    "Sign in, enter recognizable test content and select a test file for each enabled image row.",
    "Record the post identifier and find the same text and media in Get Feed.",
  ],
  "get feed": [
    "Retrieve the community feed.",
    "Use a test session that can see the author’s posts.",
    "Find a known post and keep its ID for likes and comments.",
  ],
  "add comment to post": [
    "Reply to a specific community post.",
    "Use a post ID from Get Feed and enter a short test comment.",
    "Use Get Comments for Post to check the new reply and record its ID.",
  ],
  "get comments for post": [
    "Read the replies to one post.",
    "Use a post ID from the feed that has a known comment.",
    "Verify that the expected reply belongs to this post and record its comment ID.",
  ],
  "delete comment": [
    "Remove one comment.",
    "Use a disposable comment you have permission to remove.",
    "Reload the parent post’s comments and verify the target disappeared.",
  ],
  "get notifications": [
    "List alerts for the signed-in account.",
    "Use an account that has received a test interaction.",
    "Check the read state and save one notification ID for the next test.",
  ],
  "mark notification as read": [
    "Mark one alert as read.",
    "Choose an unread notification ID from Get Notifications.",
    "Reload the list and compare the target with another unread alert.",
  ],
  "mark all as read": [
    "Mark the account’s alerts as read.",
    "Record the unread state first. This affects the entire test account.",
    "Refresh Get Notifications and check unread indicators.",
  ],
  "clear notifications": [
    "Clear the test account’s notifications.",
    "Check the account identity first. This may permanently remove all its alerts.",
    "Reload the list and verify that the previous entries are gone.",
  ],
  "server test": [
    "Check reachability of the configured server root.",
    "Set the base URL to the intended environment.",
    "Inspect the HTTP status and content type. A root response alone does not establish access to protected routes.",
  ],
  "guest login": [
    "Start a guest session.",
    "Use a clean test context without a signed-in bearer token.",
    "Check the guest identity and available permissions before trying other requests.",
  ],
  "list active jobs": [
    "Inspect processing jobs still active for the caller.",
    "Use the same account that submitted a screenshot.",
    "Find the job ID if it is still running. A finished job may have left the active list.",
  ],
  "get vapid public key": [
    "Retrieve the browser push application’s public key.",
    "Set access_token or enter the signed-in bearer token in Auth. Generate Browser Subscription calls this GET automatically before creating a subscription.",
    "The response should contain public_key. The generator decodes that Base64URL value and checks the browser subscription against it. A private key is never needed.",
  ],
  "subscribe browser": [
    "Associate a browser push subscription with a device.",
    "On HTTPS or localhost, set access_token or use Auth. Choose Try it → Body → Generate Browser Subscription and allow notifications. The tester registers /sw.js, retrieves the Web API VAPID public key and reuses a matching PushSubscription or creates one. It fills device_id, push_endpoint, push_p256dh, push_auth and vapid_public_key. Review the populated JSON privately before clicking Send.",
    "Look for HTTP 200 and the same device_id. Keep this tab open, submit a screenshot with that device_id, then compare its job ID with Notification history. A local notification does not verify server delivery. Reset Browser Subscription removes the backend registration before unsubscribing this browser.",
  ],
  "submit single screenshot": [
    "Queue one screenshot for order analysis.",
    "For push delivery, run Subscribe browser through Send first and keep its device_id. Choose one screenshot using the browser file picker. Set latitude and longitude in decimal degrees from your test location. The browser builds the multipart upload.",
    "Copy the returned job identifier into job_id and continue with Get job.",
  ],
  "submit simultaneous offers": [
    "Submit two offers together for analysis.",
    "Run Subscribe browser first for push delivery. Attach two screenshots with the browser file picker, one per images row. Reuse the registered device_id and provide numeric latitude and longitude from the same test location. Check Notification history for this job ID.",
    "Track the job ID and verify the final analysis covers both screenshots.",
  ],
  "get job": [
    "Inspect one job’s progress or final result.",
    "Set job_id to the identifier from the submission response.",
    "Compare the ID and state with the submission. Repeat while processing and inspect the final result or error.",
  ],
  "stream job updates": [
    "Follow updates for a running job over an event stream.",
    "Use a newly submitted job ID. Start before the job finishes. Try it previews the first event for up to ten seconds after headers arrive.",
    "Compare the last update with Get job. A long-lived stream can remain pending.",
  ],
  "unsubscribe browser": [
    "Remove a device’s push registration.",
    "Use the same device_id and account as Subscribe browser. Check the imported URL points to the Web API. For complete cleanup choose Reset Browser Subscription in the Subscribe browser Body tab. It sends DELETE /web/v1/notifications/unsubscribe and then calls the native unsubscribe method. Sending this endpoint alone only removes the server registration.",
    "Check the removal response and verify subsequent test pushes no longer reach that device.",
  ],
};
for (const subject of ["post", "comment"]) {
  recipes["get " + subject + " likes"] = [
    "Inspect reactions to a " + subject + ".",
    "Set the " + subject + " ID to an item with a known reaction.",
    "Check whether the expected test account appears in the reactions.",
  ];
  for (const verb of ["like", "unlike"])
    recipes[verb + " " + subject] = [
      verb === "like"
        ? "Add your reaction to a " + subject + "."
        : "Remove your reaction from a " + subject + ".",
      "Use the signed-in test account and a valid " +
        subject +
        " ID. Check its current reactions first.",
      "Refresh the likes list and check that the account is " +
        (verb === "like" ? "present." : "absent."),
    ];
}
export function guideFor(d: Draft): Guide {
  const key = d.name.trim().toLowerCase();
  const known =
    Object.hasOwn(recipes, key) &&
    ["DashWisely", "Dash Wisely Auth", "DashWisely Web API v1"].includes(
      rootOf(d.folder),
    )
      ? recipes[key]
      : undefined;
  const [summary, setup, verify] = known ?? [
    (d.name || "Untitled endpoint") +
      " uses " +
      d.method +
      " in " +
      (d.folder || "this collection") +
      ".",
    "Choose a test host and set the inputs below." +
      (["GET", "HEAD", "OPTIONS"].includes(d.method)
        ? ""
        : " Use disposable data because this operation can change server state."),
    "Inspect the HTTP status and response against the API contract. Document the expected fields and error cases here.",
  ];
  return {
    summary,
    setup,
    verify,
    responses: responseChecks(d),
    ...d.documentation,
  };
}
// Diagnostic guidance, not a promise of specific backend status codes.
function responseChecks(d: Draft) {
  const path = d.url.split("?")[0];
  if (path.endsWith("/notifications/subscribe"))
    return "Only HTTP 200 confirms registration. Check the token for 401 or 403. If permission is denied, enable notifications in site settings. For a mismatched VAPID key, reset the old subscription before retrying.";
  if (path.endsWith("/stream"))
    return "Check for a successful status and an event stream. If it stays pending, verify the job is running. For 404, check job_id and the service address.";
  if (d.mode === "formdata" || d.mode === "binary")
    return "For a 2xx response, check the result or tracking identifier before retrying. For 413, reduce file size. For 415, check file type and encoding. For 422, verify field names, file count and data types.";
  if (d.method === "DELETE")
    return "A successful delete can have an empty response (204). Recheck the resource. For 403, verify ownership. For 404, check if it was already removed.";
  if (
    /\/(signup|login|verify-otp|resend-otp|forgot-password|reset-password|guest-login|auth\/google)/.test(
      path,
    )
  )
    return "Inspect the next authentication step on success. For 400 or 422, check field names and the verification context. For 401, check credentials or code expiry. For 429, wait before retrying.";
  if (["GET", "HEAD"].includes(d.method))
    return "For 2xx, check the expected resource or list. An empty list can be valid. For 401 or 403, check the session and its permissions. For 404, verify the service address and resource ID.";
  return "For 2xx, check the resulting state before repeating the operation. For 400 or 422, check the inputs and encoding. For 401 or 403, check the session and permissions. For 409, check for a conflicting change.";
}

const help: Record<string, string> = {
  push_endpoint:
    "Browser-generated push service URL. Generate it from Subscribe browser.",
  push_auth:
    "Private subscription authentication value from the Push API. Never paste it into shared notes.",
  push_p256dh:
    "Browser-generated subscription key. Use Generate Browser Subscription.",
  expirationTime:
    "Browser expiration timestamp, or null if no expiry is provided.",
  access_token:
    "Web API bearer token. If unset the tester can use the Auth tab token.",
  base_url: "Base address for this service, including any API prefix.",
  community_url:
    "Community service address. Check the host before sending credentials.",
  job_id: "Job identifier from an earlier submission.",
  device_id:
    "Generate a UUID once with Generate random token. Reuse it for the same device, including when unsubscribing.",
  coordinates:
    "JSON location with coords.latitude and coords.longitude. Use decimal degrees.",
  latitude: "Latitude in degrees, −90 to 90.",
  longitude: "Longitude in degrees, −180 to 180.",
  image: "One screenshot file.",
  images: "Select one file per row. Repeated keys send multiple files.",
  key: "Exact order or cache key.",
  expo_token: "Push token for the test device.",
  firstName: "Test user’s given name.",
  lastName: "Test user’s family name.",
  email: "Email address of the test account.",
  password: "Test account password.",
  otp: "Latest one-time code.",
  newPassword: "New test password.",
  confirmPassword: "Repeat the new password.",
  idToken: "Google ID token for the test client.",
  content: "Text to publish.",
  subscription: "Browser PushSubscription object.",
  endpoint: "Push service URL from the browser.",
  p256dh: "Subscription public key.",
  auth: "Subscription authentication secret.",
  token: "Bearer credential from sign-in.",
  Authorization: "Credential sent to the selected host.",
  postId: "Post identifier from the feed.",
  commentId: "Comment identifier from the replies.",
  notificationId: "Alert identifier from the notification list.",
};
export function exampleRequest(d: Draft): Draft {
  // Replace saved account data with editable placeholders in the documentation copy.
  const variable = (key: string) => "{{" + key + "}}";
  const path = d.url
    .split(/[?#]/)[0]
    .replace(/\/:([\w-]+)/g, (_, key) => "/" + variable(key))
    .replace(
      /\/(posts|comments|post|comment|notifications)\/([a-f\d]{24}|[a-f\d-]{36}|\d+)(?=\/|$)/gi,
      (_, group) =>
        "/" + group + "/" + variable(group.replace(/s$/, "") + "Id"),
    )
    .replace(
      /\/(fetch_active_order_by_id|fetch_active_order_by_user)\/[^/]+$/,
      (_, op) =>
        "/" + op + "/" + variable(op.endsWith("user") ? "userId" : "key"),
    )
    .replace(/^(https?:\/\/)[^/]+@/i, "$1");
  const sample = (row: Pair) => ({
    ...row,
    value:
      row.type === "file"
        ? ""
        : /^\{\{[^{}]+\}\}$/.test(row.value)
          ? row.value
          : row.key === "coordinates"
            ? '{"coords":{"latitude":{{latitude}},"longitude":{{longitude}}}}'
            : /^authorization$/i.test(row.key) && /^bearer /i.test(row.value)
              ? /^Bearer\s+\{\{[^{}\n]+\}\}$/i.test(row.value.trim())
                ? row.value
                : "Bearer {{token}}"
              : /^(content-type|accept)$/i.test(row.key) &&
                  /^[\w.+*/-]+$/.test(row.value)
                ? row.value
                : variable(row.key),
  });
  const params = (d.params ?? paramsFromUrl(d.url)).map(sample);
  const copy = {
    ...d,
    params,
    url: withParams(path, params),
    headers: d.headers.map(sample),
    body: "",
    bodies: undefined,
  };
  if (
    ["GET", "HEAD"].includes(d.method) ||
    !d.body.trim() ||
    d.mode === "binary"
  )
    return copy;
  if (d.mode !== "raw") {
    try {
      copy.body = JSON.stringify(JSON.parse(d.body).map(sample));
    } catch {}
    return copy;
  }
  try {
    // Keep unquoted variables unquoted so numbers, booleans and objects
    // still resolve with their original types when the user runs the example.
    const { clean } = jsonTemplate(d.body);
    const safe = clean.replace(
      /"(?:[^"\\\r\n]|\\.)*"|\{\{[^{}\r\n]+\}\}|-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/g,
      (part, offset: number) => {
        if (part.startsWith("{{")) return part;
        if (!part.startsWith('"')) return "0";
        if (
          /^\s*:/.test(clean.slice(offset + part.length)) ||
          /^"\{\{[^{}]+\}\}"$/.test(part)
        )
          return part;
        const field = clean
          .slice(0, offset)
          .match(/"([^"{}\\\r\n=]+)"\s*:\s*$/)?.[1];
        return JSON.stringify(variable(field || "value"));
      },
    );
    copy.body = formatJson(safe);
  } catch {
    copy.body = d.body.trim() ? "{}" : "";
  }
  return copy;
}
export function inputs(d: Draft) {
  const rows: { name: string; kind: string; hint: string }[] = [];
  function add(name: string, kind: string, description?: string) {
    rows.push({
      name,
      kind,
      hint:
        description ||
        (Object.hasOwn(help, name.split(".").at(-1)!) &&
          help[name.split(".").at(-1)!]) ||
        "Supply a test value for this " + kind.toLowerCase() + ".",
    });
  }
  for (const [, name] of requestText(d).matchAll(/\{\{\s*([^{}\n]+?)\s*\}\}/g))
    if (!rows.some((r) => r.kind === "Variable" && r.name === name))
      add(name, "Variable");
  function pairs(items: Pair[], kind: string) {
    for (const p of items)
      if (p.key)
        add(
          p.key,
          (p.type === "file" ? "File" : kind) +
            (p.disabled ? " · disabled" : ""),
        );
  }
  pairs(d.params ?? [], "Query");
  pairs(d.headers, "Header");
  if (d.mode === "raw" && d.body) {
    function walk(data: unknown, path: string) {
      if (data && typeof data === "object")
        for (const [key, v] of Object.entries(data)) {
          const name = path ? path + "." + key : key;
          add(
            name,
            "JSON · " +
              (Array.isArray(v) ? "array" : v === null ? "null" : typeof v),
          );
          walk(v, name);
        }
    }
    walk(JSON.parse(renderJson(d.body, (v) => v)), "");
  } else if (d.body)
    pairs(
      JSON.parse(d.body),
      d.mode === "formdata" ? "Form field" : "URL encoded",
    );
  return rows;
}
