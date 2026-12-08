/**
 * Browser-side sign-in: MSAL against one Entra tenant, as a single-page
 * application, so there is no secret anywhere. The ID token it gets goes to the
 * app's `/auth/session` route to become the HttpOnly cookie the gate reads.
 *
 * Browser only. Import it lazily, from client components where sign-in can
 * happen, so screens on the trusted network never download MSAL.
 *
 * Pass the ids from the app (NEXT_PUBLIC_* values are inlined where the app is
 * compiled, so read them there):
 *
 *   const session = createMsalSession({
 *     clientId: process.env.NEXT_PUBLIC_MSAL_CLIENT_ID,
 *     tenantId: process.env.NEXT_PUBLIC_MSAL_TENANT_ID,
 *     redirectUri: process.env.NEXT_PUBLIC_MSAL_REDIRECT_URI,
 *   });
 */
import {
  InteractionRequiredAuthError,
  PublicClientApplication,
  type AccountInfo,
} from "@azure/msal-browser";

import { safeReturnPath } from "../core/paths.js";
import { clearSignedIn, markSignedIn, SIGNED_IN_FLAG } from "./flag.js";

export { safeReturnPath };

export type MsalSessionConfig = {
  clientId: string | undefined;
  tenantId: string | undefined;
  /**
   * Where Entra sends the sign-in reply: the page that calls `completeSignIn`.
   * Must be registered on the app as an SPA redirect URI exactly.
   * Default: this site's origin + `loginPath`.
   */
  redirectUri?: string | undefined;
  /** The sign-in page's path, used for the default `redirectUri`. Default "/auth/login". */
  loginPath?: string;
  /** Where Entra returns after sign-out (register it too). Default: this site's origin. */
  postLogoutRedirectUri?: string | undefined;
  /** Default "/auth/session". */
  sessionPath?: string;
  /** Default ["User.Read"]; the ID token comes back alongside. */
  scopes?: string[];
  /** sessionStorage key marking this tab signed in, read by `useSessionRefresh`. Default "entra-gate-signed-in". */
  signedInFlag?: string;
};

export type SessionResult =
  | { ok: true; expiresIn: number }
  | { ok: false; status: number; reason?: string };

export type SignInOutcome =
  | { kind: "signed-in"; returnTo: string }
  | { kind: "redirecting" }
  | { kind: "refused"; status: number; reason?: string };

// Refresh once the token has less than this left, so the cookie never lapses
// between two refreshes.
const REFRESH_SKEW_SECONDS = 10 * 60;

function secondsLeft(jwt: string): number {
  try {
    const payload = jwt.split(".")[1] ?? "";
    const { exp } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as {
      exp?: unknown;
    };
    return typeof exp === "number" ? exp - Math.floor(Date.now() / 1000) : 0;
  } catch {
    return 0;
  }
}

export function createMsalSession(config: MsalSessionConfig) {
  const clientId = config.clientId?.trim();
  const tenantId = config.tenantId?.trim();
  const sessionPath = config.sessionPath ?? "/auth/session";
  const scopes = config.scopes ?? ["User.Read"];
  const signedInFlag = config.signedInFlag ?? SIGNED_IN_FLAG;
  const isConfigured = Boolean(clientId && tenantId);

  // The reply must land on the page that redeems it (completeSignIn). The site root
  // may be ungated and never call it, which would loop sign-in forever.
  const loginPath = config.loginPath ?? "/auth/login";
  const redirectUri = () =>
    config.redirectUri?.trim() || new URL(loginPath, window.location.origin).toString();
  const postLogoutRedirectUri = () => config.postLogoutRedirectUri?.trim() || window.location.origin;

  let ready: Promise<PublicClientApplication> | undefined;

  function client(): Promise<PublicClientApplication> {
    if (!clientId || !tenantId) {
      return Promise.reject(new Error("Microsoft sign-in is not configured."));
    }
    ready ??= (async () => {
      const app = new PublicClientApplication({
        auth: {
          clientId,
          // The tenant, not /common or /organizations: only this tenant's accounts.
          authority: `https://login.microsoftonline.com/${tenantId}`,
          redirectUri: redirectUri(),
        },
        // The sign-in lasts as long as the tab, so a shared device does not keep
        // the last person signed in once their tab is closed.
        cache: { cacheLocation: "sessionStorage" },
      });
      await app.initialize();
      return app;
    })();
    return ready;
  }

  const account = (app: PublicClientApplication): AccountInfo | undefined =>
    app.getActiveAccount() ?? app.getAllAccounts()[0];

  async function storeSession(idToken: string, refresh = false): Promise<SessionResult> {
    const response = await fetch(sessionPath, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(refresh ? { idToken, refresh: true } : { idToken }),
    });
    const body = (await response.json().catch(() => ({}))) as { expiresIn?: number; reason?: string };
    return response.ok
      ? { ok: true, expiresIn: body.expiresIn ?? 0 }
      : { ok: false, status: response.status, reason: body.reason };
  }

  /** A current ID token for whoever is signed in this tab, or undefined. Never prompts. */
  async function silentIdToken(app: PublicClientApplication): Promise<string | undefined> {
    const who = account(app);
    if (!who) return undefined;
    const request = { account: who, scopes };
    try {
      const cached = await app.acquireTokenSilent(request);
      if (secondsLeft(cached.idToken) >= REFRESH_SKEW_SECONDS) return cached.idToken;
      const fresh = await app.acquireTokenSilent({ ...request, forceRefresh: true });
      return fresh.idToken;
    } catch (error) {
      if (error instanceof InteractionRequiredAuthError) return undefined;
      throw error;
    }
  }

  /**
   * The whole of the sign-in page's job: finish a sign-in Microsoft has just
   * returned from, or reuse this tab's, or start a new one. Every success ends
   * with the cookie set and a same-site path to go back to.
   */
  async function completeSignIn(returnTo: string): Promise<SignInOutcome> {
    const app = await client();
    const result = await app.handleRedirectPromise({ navigateToLoginRequestUrl: false });
    if (result?.account) app.setActiveAccount(result.account);

    const idToken = result?.idToken || (await silentIdToken(app));
    if (idToken) {
      const stored = await storeSession(idToken);
      if (!stored.ok) return { kind: "refused", status: stored.status, reason: stored.reason };
      // So useSessionRefresh keeps this tab's cookie fresh.
      markSignedIn(signedInFlag);
      // The return path travelled out and back in `state`; it is untrusted, so re-check it.
      return { kind: "signed-in", returnTo: safeReturnPath(result?.state || returnTo) };
    }

    await app.loginRedirect({ scopes, state: safeReturnPath(returnTo), prompt: "select_account" });
    return { kind: "redirecting" };
  }

  /**
   * Refreshes the cookie before its token expires. Does nothing where nobody
   * signed in in this tab, and never revives a session another tab signed out
   * of: the server only renews a cookie that is still there.
   */
  async function refreshSession(): Promise<SessionResult | undefined> {
    const app = await client();
    const idToken = await silentIdToken(app);
    return idToken ? storeSession(idToken, true) : undefined;
  }

  async function hasAccount(): Promise<boolean> {
    return Boolean(account(await client()));
  }

  /** Clears the cookie, then signs out of Microsoft, so the next person on a shared device is asked who they are. */
  async function signOut(): Promise<void> {
    clearSignedIn(signedInFlag);
    await fetch(sessionPath, { method: "DELETE", credentials: "same-origin" });
    if (!isConfigured) return;
    const app = await client();
    await app.logoutRedirect({ account: account(app) ?? null, postLogoutRedirectUri: postLogoutRedirectUri() });
  }

  return { isConfigured, completeSignIn, refreshSession, hasAccount, signOut };
}

export type MsalSession = ReturnType<typeof createMsalSession>;
