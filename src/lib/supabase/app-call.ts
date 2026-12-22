/**
 * ZAPP-9: how the Zennly app calls this backend. It sends the account system's access token in `Authorization`,
 * never a cookie. Any `Authorization` header at all makes a request an app call. The token is only read here;
 * whether it is genuine is for the auth server to decide.
 */

/** Off unless APP_API_ENABLED is exactly "on". Read per request, so a restart is enough to change it. */
export const appApiOn = () => process.env.APP_API_ENABLED === "on";

export type AppAuth = { kind: "none" } | { kind: "bearer"; token: string } | { kind: "bad" };

export function appAuth(headers: Headers): AppAuth {
  const value = headers.get("authorization");
  if (value === null) return { kind: "none" };
  const token = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(value)?.[1];
  return token ? { kind: "bearer", token } : { kind: "bad" };
}
