// What a plugin may send to a device on the local network (the permission network.local): the request is checked here,
// and where it goes in src-tauri/src/plugin_net.rs, which also sends it. The user allows each device (host.ts).
import { No, num, object, oneOf, optional, MOST_SIDE } from "./check";

export interface NetRequest { url: string; method: string; headers: [string, string][]; body: string | null; timeout: number; auth: Auth | null }
/** Which password goes with a request (the panel's field it was typed in), and how. PiLight adds it: the plugin never has it. */
export interface Auth { password: string; type: "basic" | "bearer" | "header"; user: string; header: string }

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
/** the ones that say where a request goes or how long it is */
const OURS = /^(host|content-length|transfer-encoding|connection|upgrade|te|trailer|expect|proxy-.*)$/i;
export const MOST_BODY = 200_000;

/** `pilight.network.request(address, { method, headers, body, timeout })`; `timeout` in seconds */
export function readRequest(url: unknown, options: unknown): NetRequest {
  if (typeof url !== "string" || !url || url.length > 4000 || /[^\x21-\x7e]/.test(url)) throw new No("Give the address as text, such as \"http://192.168.1.50/on\", without spaces.");
  const o = object(options ?? {}, "The settings", ["method", "headers", "body", "timeout", "auth"]);
  const method = optional(o.method, (v) => oneOf(v, "method", METHODS)) ?? "GET";
  if (o.headers != null && (typeof o.headers !== "object" || Array.isArray(o.headers))) throw new No("headers must be an object.");
  const headers = Object.entries(o.headers ?? {}).map(([k, v]): [string, string] => {
    if (!/^[A-Za-z0-9-]{1,60}$/.test(k) || OURS.test(k)) throw new No(`The header ${k.replace(/[^\x21-\x7e]/g, "?").slice(0, 40)} can't be set.`);
    if (typeof v !== "string" || v.length > 4000 || /[^\x20-\x7e]/.test(v)) throw new No(`The header ${k} must be one line of plain text.`);
    return [k, v];
  });
  if (headers.length > 20) throw new No("A request can have 20 headers at most.");
  if (o.body != null && typeof o.body !== "string") throw new No("body must be text. For JSON, use JSON.stringify.");
  if (o.body != null && method === "GET") throw new No("A GET request can't have a body.");
  if (typeof o.body === "string" && o.body.length > MOST_BODY) throw new No(`body can have ${MOST_BODY} characters at most.`);
  return { url, method, headers, body: (o.body as string | undefined) ?? null, timeout: Math.round((optional(o.timeout, (v) => num(v, "timeout", 0.1, 30)) ?? 10) * 1000), auth: optional(o.auth, readAuth) ?? null };
}
function readAuth(v: unknown): Auth {
  const o = object(v, "auth", ["password", "type", "user", "header"]), type = optional(o.type, (x) => oneOf(x, "auth.type", ["basic", "bearer", "header"] as const)) ?? "basic";
  if (typeof o.password !== "string" || !o.password) throw new No("auth.password is the id of the password field in your panel, not the password.");
  if (o.user != null && (typeof o.user !== "string" || o.user.length > 200 || /[\p{C}:]/u.test(o.user))) throw new No("auth.user must be a short text without a colon.");
  if (type === "header" ? typeof o.header !== "string" || !/^[A-Za-z0-9-]{1,60}$/.test(o.header) || OURS.test(o.header) : o.header != null) throw new No("auth.header is the header's name, for the type \"header\".");
  return { password: o.password, type, user: (o.user as string | undefined) ?? "", header: (o.header as string | undefined) ?? "" };
}

/** `pilight.network.picture(address, { headers, timeout, size })`; `size`: the longest side it comes back with */
export function readPictureRequest(url: unknown, options: unknown): { request: NetRequest; size: number } {
  const { size, ...rest } = object(options ?? {}, "The settings", ["headers", "timeout", "size", "auth"]);
  return { request: readRequest(url, rest), size: optional(size, (v) => num(v, "size", 16, MOST_SIDE)) ?? 1024 };
}
/** The passwords the user typed, from the plugins' file: which field, and the device it may go to ("": not agreed yet) */
export const readSecrets = (v: unknown): Record<string, string> => Object.fromEntries(Object.entries(v && typeof v === "object" && !Array.isArray(v) ? v : {}).filter(([k, d]) => /^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k) && (d === "" || readDevices([d]).length === 1)).slice(0, 40)) as Record<string, string>;
/** The devices the user allowed, from the plugins' file */
export const readDevices = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^[\w.\-[\]:]{1,300}$/.test(x)))].slice(0, 100) : []);
