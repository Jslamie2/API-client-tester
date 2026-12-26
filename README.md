# DashWisely Web API Tester

A browser-based React API client for importing and testing HTTP requests.

## Run on laptop

```bash
npm install
npm run dev
```

Set `DW_ALLOWED_USERNAMES` in the project root `.env` to a comma-separated list of approved usernames. Restart the server after changes to `.env` or `server/`. A missing or empty list blocks access. Keep this variable server-only.

For everyday use without live reloading, run `npm run build` once after each code change, then `npm start`. The server uses port 3000, or the next free port. Set `PORT` to fix the port.

## Project layout

- `src/` is the React app, built with Vite.
- `server/` holds the two API routes, plus a small Node.js server with a SQLite file (`index.ts`, `sqlite.ts`) and a Cloudflare Worker (`worker.ts`).
- `lib/` holds code shared by both.
- `tests/` runs with `npm test`.

## Run on another computer

Install [Node.js](https://nodejs.org) 22.19 or newer and Git, then run:

```bash
git clone https://github.com/Jslamie2/API-client-tester.git
cd API-client-tester
npm install
echo "DW_ALLOWED_USERNAMES=PickAName" > .env
npm run dev
```

Replace `PickAName` with a private name of your choice. Separate several names with commas. Open http://localhost:3000 and enter that name to start the first sign-in below. In Windows PowerShell, create `.env` in a text editor instead of using `echo`.

The new computer has its own database and starts with an empty workspace. Collections, variables and tokens are stored in `data/dashwisely.sqlite`, which is not in Git, so import or enter them again.

## Host on Cloudflare Workers

Cloudflare builds and publishes the app from this GitHub repository after each push. Its SQLite database lives in a Durable Object, which Cloudflare creates automatically. It is separate from `data/dashwisely.sqlite` on your computer, and the two do not sync. Use a Worker, not Cloudflare Pages, which cannot run this setup.

1. In the Cloudflare dashboard, open **Workers & Pages**, create an application, and import this repository as a **Worker**.
2. Name it `api-client-tester`, to match `wrangler.jsonc`.
3. Set the build command to `npm run build` and the deploy command to `npx wrangler deploy`.
4. After the first deployment, open the Worker's **Settings > Variables and Secrets**. Add a secret named `DW_ALLOWED_USERNAMES` with a private name that is hard to guess. Nobody can sign in until it is set.
5. Open the Worker's address and enter that name to start the first sign-in below.

Do not rename or remove `Store` in `wrangler.jsonc`, and do not delete the Worker, or the hosted data is lost. A hosted workspace is limited to 1.9 MB. Run `npm run cloudflare:preview` to test the Worker locally with separate data.

## First sign-in

At http://localhost:3000, enter the original name from the server allowlist. The app generates five private, case-sensitive usernames. Copy all five into a password manager. Confirm within 10 minutes to activate the set. Any one then works for future sign-ins. Confirmation disables the original name and invalidates other pending sets. Unconfirmed sets expire. The server stores hashes of the generated names and cannot show them again.

Keep initial setup restricted to trusted users. Anyone who knows an unclaimed original name can complete its setup. Each generated username grants access by itself. Use HTTPS outside localhost. Keep the original account names in the server allowlist after setup. Removing one blocks its generated names and sessions. If all five names are lost, an administrator can remove the old account name and provision a new, private initial name in the environment.

The tester and workspace API require an active session. After 20 minutes without interaction, the tester signs out and returns to the welcome page. Activity in any tab of the app resets the timer. Background requests do not count. Sessions still end after eight hours. **Home** opens the welcome page and keeps you signed in. Choose **Dashboard** there to return. **Sign out** ends the session in every tab. Everyone who can sign in shares one workspace.

## Manage collections

Choose **New collection** to create a named collection and open its first request. Imported and manually created collections share the same Params, Headers, Auth, Body and Environment tabs. Unchecked rows stay editable after saving and are excluded when sending. Empty Postman collections and folders are supported.

Choose **New endpoint** and pick a collection or subfolder, or use **+** beside a folder to preselect it. Enter the name, method and URL, then choose **Add to collection**. The trash button beside an endpoint removes it from the workspace. A collection or folder deletion includes nested endpoints, even if search hides them. Confirm the prompt to proceed. These controls only change the tester's saved data.

## Collection documentation

Open **Documentation** next to **Environment**, choose a collection, then select **View documentation**. A separate signed-in tab lists that collection’s endpoints by folder. Search by name, method or URL. The guides describe suggested tests and checks based on the saved requests. Verify actual response schemas with the service owner.

Choose **Edit documentation** in either tab to save an overview, setup steps, checks and response notes. For a new endpoint, use **Add to collection** to persist the draft and its notes. Postman request descriptions become the initial overview on import. Keep real credentials and personal data out of notes.

**Try it** opens the request editor using an example copy and your current workspace variables. Review every value and the destination before choosing **Send**. This sends a real network request. Edits to test inputs stay in the documentation tab. **Reset test inputs** restores the example and workspace variables. Event streams show a limited preview in documentation.

## Web API browser push

1. On HTTPS or localhost, set `base_url=https://agentic-backend.fly.dev/web/v1`. Enter the Web API bearer token in **Auth** or supply the imported **access_token**. An explicit Authorization header takes precedence.
2. Open **Subscribe browser → Body → Generate Browser Subscription** and allow notifications. If permission was denied, re-enable notifications in the browser site settings. The tester registers `/sw.js` and retrieves `public_key` from the authenticated Web API VAPID endpoint. It reuses a matching, unexpired subscription or creates one with the native Push API. No private VAPID key is needed.
3. Review the populated JSON privately. The device ID and public key are reusable variables. The browser supplies `push_endpoint`, `push_p256dh` and `push_auth` at runtime. Saved collection templates and copied cURL retain placeholders. Avoid sharing screenshots of the populated editor.
4. Click **Send**. Only HTTP 200 confirms registration. Check the returned device ID. Keep the tester open. Submit a single or simultaneous offer with the same device ID, choose the screenshot files and supply decimal latitude and longitude. Compare the returned job ID with **Notification history**. The panel holds up to 50 messages in this tab. Local tests do not prove backend delivery. Notifications ask the device to vibrate, which works in Chrome on Android if the phone's notification settings allow it. Computers, iPhones and Firefox do not vibrate. A short sound also plays if the tester is open and signed in, once you have clicked or typed on the page.
5. **Reset Browser Subscription** sends an authenticated DELETE to the Web API unsubscribe endpoint with the device ID, then unsubscribes the browser. It keeps the device ID. Reset affects push delivery for this browser origin. Use it before switching VAPID keys. Sending the imported unsubscribe request alone does not unsubscribe the browser.

In documentation, **Try it** uses temporary request edits. Variable values and the Auth token are saved to the workspace. Browser permissions, service worker registration, actual subscriptions and requests to the server have real effects.

## Generate client-side IDs

Click **Generate random token** for `{{device_id}}`, review the generated UUID and choose **Save**. Reuse the same value for registration, uploads and unsubscription. Choose **Cancel** to keep an existing value. Documentation tests keep changes in their own tab.

Use `{{random_uuid}}` for a new UUID or `{{random_token}}` for a 32-byte random value encoded as hexadecimal. Both are generated locally on demand. Use actual service-issued values for authentication, job IDs and push subscriptions.

## SQLite storage

Run the app on Node.js 22.19 or newer with a persistent, writable project directory. The built-in SQLite module creates `data/dashwisely.sqlite` automatically. No database service, credentials, or extra package is required. For production run `npm run build`, then `npm start`. Static hosting and ephemeral filesystems cannot retain the database.

The app automatically saves imported collections, environment changes, and every edit to a saved request: name, folder, URL, method, parameters, headers and body. Click a blue variable to edit it. Save, Enter, or clicking outside commits a nonempty value. Cancel or Escape discards the change. Refresh reopens the last selected request or restores an unsaved new draft in the same browser. Opening another request discards that draft, so choose **Add to collection** to keep it. Choosing a different folder moves a saved entry immediately. For a separate request, choose **New endpoint**, select a folder and click **Add to collection**. Pasting cURL into a saved request replaces its contents and keeps its name and folder. Wait for **Saved to SQLite** before closing the page. See [Shared workspace](#shared-workspace). This app is intended for trusted team use.

### Shared workspace

Everyone who signs in sees and edits the same collections, variables and tokens. The SQLite database is the source of truth. Other people's changes appear within a few seconds while the tab is visible.

- If two people change different things at the same time, both changes are kept. If they change the same field, the last save wins.
- If one person deletes a request while another edits it, the edited request is kept.
- The browser stores only edits that have not reached the database yet, the last opened request and an unsaved new draft. If the server is unreachable, edits wait in the browser and are sent when it returns.
- Workspaces saved by earlier versions are combined the first time someone opens the tester. The originals stay in the database with IDs that start with `old:`.
- The value of `device_id` is the exception. Each browser keeps its own, so several people and devices can receive push notifications at once.

A workspace is limited to 8 MiB per SQLite save, or 1.9 MB on Cloudflare. Environment values, tokens, headers and bodies are saved as plain text in SQLite, and every signed-in user can read them. Attached files, responses and history are excluded.

## DashWisely API Client

1. In Postman, open the collection menu > Export > Collection v2.1. Collection v2 JSON also works.
2. In Postman, choose Environments > Export JSON for the environment you use.
3. In DashWisely API Client, choose **Import** and select both JSON files together or one at a time. Collections append to the sidebar. An environment replaces the current variables with enabled entries.
4. Search your imported folders and select a request, or choose **New endpoint** to enter any HTTP or HTTPS URL. The client starts with an empty environment. Open **Environment** to edit variables. Enter one key=value per line. Use `{{key}}` in URLs, headers and bodies.
5. Paste the session token in the client’s **Auth** tab. It is saved as the `token` variable. The client supplies Bearer authorization unless you set an Authorization header yourself. Use `{{token}}` for explicit references. When a session token is present, confirm the destination before sending. Clear the token for unauthenticated requests.
6. Edit headers and body, then select **Send**. Edit query parameters, headers, and form data in rows. Uncheck a row to skip it. Postman scripts are skipped. GET and HEAD omit the body. The response, elapsed time and session history appear below the editor. The Auth field masks the token. Treat responses as sensitive. The documentation preview hides common credential fields.

**Import cURL** accepts pasted commands with a URL, -X, -H and -d, --data or --data-raw. Tokens in a pasted cURL or imported collection are saved as variables named after their field, or `token` for Bearer values. A token that differs from the saved variable stays in the request. **Copy cURL** uses a token placeholder. Requests go through the app's server, so the APIs you test do not need CORS settings for this site. The server passes along the URL, headers (including tokens) and body, and does not store or log them. Request bodies are limited to 25 MB, and redirects are shown instead of followed. Local addresses such as `localhost` are called directly by your browser and still need CORS.

Every `{{name}}` used in a request is added to **Environment** when you leave the field, with an empty value until you set one. `{{token}}` is the Auth tab token. Another name ending in `token` uses its own saved value, or the Auth token if it has none.

## Workspace and images

Drag the divider beside the collection list to resize it, use the left and right arrow keys when focused, or double-click it to reset. On small screens the collection list stacks above the editor.

In **Body**, choose the format your endpoint expects.

- **Form data** supports text and file rows. Imported file fields retain their names. Select or drop a local file for each enabled file row. Use **Add file** to attach additional images.
- **Binary** sends the selected file directly. The browser uses the file's MIME type unless you set Content-Type.
- **Raw JSON** can insert an image as Base64. Choose an image to add an `image` property, or put `"{{image_base64}}"` at the desired location first. The editor keeps the placeholder until send time.

File selections stay in memory and clear when switching requests or refreshing. Copied cURL commands use filenames or the Base64 placeholder. Supply the local path or encoded data when running them separately.
