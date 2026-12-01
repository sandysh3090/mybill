export function token() {
  return localStorage.getItem("mybill_token") || "";
}

export function setToken(value: string) {
  if (value) localStorage.setItem("mybill_token", value);
  else localStorage.removeItem("mybill_token");
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!(options.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (token()) headers.set("Authorization", `Bearer ${token()}`);
  const response = await fetch(path, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error || "request_failed");
  return data as T;
}

export function rupeesToPaise(value: string) {
  const clean = value.replace(/[^\d.]/g, "");
  if (!clean) return 0;
  const [whole, frac = ""] = clean.split(".");
  return Number(whole || 0) * 100 + Number((frac + "00").slice(0, 2));
}

export function paiseInput(paise: number) {
  const rupees = (paise / 100).toFixed(2).replace(/\.00$/, "");
  return rupees;
}
