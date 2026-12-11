export const api = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000/api/v1";

export type Profile = { enabled: boolean; user: { id: string; login: string; name: string | null } | null; csrf?: string; expires_at?: string };
let current: Promise<Profile> | undefined;

export async function loadProfile(): Promise<Profile> {
  const response = await fetch(api + "/auth/session", { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("Account unavailable.");
  return response.json();
}

export function profile(): Promise<Profile> {
  return current ??= loadProfile().catch(() => ({ enabled: false, user: null }));
}

export async function apiFetch(url: string, options: RequestInit = {}) {
  const identity = await profile();
  if (!identity.user) return fetch(url, options);
  const headers = new Headers(options.headers);
  if (options.method && options.method !== "GET") headers.set("X-CSRF-Token", identity.csrf!);
  const response = await fetch(url, { ...options, headers, credentials: "include", cache: "no-store" });
  if (response.status === 401) window.location.reload();
  return response;
}

export async function personal<T>(path: string, method = "GET", body?: object): Promise<T> {
  if (!(await profile()).user) throw new Error("Sign in to continue.");
  const response = await apiFetch(api + path, { method, ...(body ? {headers: {"Content-Type":"application/json"}, body: JSON.stringify(body)} : {}) });
  if (!response.ok) throw new Error("Account request failed. Reload and try again.");
  return response.json();
}
