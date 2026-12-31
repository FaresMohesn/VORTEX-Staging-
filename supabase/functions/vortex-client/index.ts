import { createClient } from "npm:@supabase/supabase-js@2";
const STAGING_URL = "https://mokaoneuwozufakrcjnp.supabase.co";
const STAGING_PUBLIC_KEY = "sb_publishable_hHVXoKrLeug-UeQ3-cpgGg_mptz17MN";
// Read-only verification of the existing desktop-account JWT. No Production writes.
const ACCOUNT_AUTH_URL = "https://knaegehlrhzjesjtnnel.supabase.co";
const ACCOUNT_AUTH_PUBLIC_KEY = "sb_publishable_38Gur2cD5D3dseEnHjz0pg_Fmt24BvH";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
});
const validDevice = (s: unknown): s is string =>
  typeof s === "string" && /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){3}$/.test(s);
const enc = new TextEncoder();
async function sha256(value: string): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value)));
  return Array.from(raw, b => b.toString(16).padStart(2, "0")).join("");
}
async function deriveAccountCode(uid: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode("FARESFRIEND|" + uid)));
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += alphabet[digest[i] % alphabet.length];
  return out;
}
function clientIp(req: Request): string {
  const value = req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return value.slice(0, 64) || "no-ip";
}
function getAdmin() {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!serviceKey) throw new Error("service_role_unavailable");
  return createClient(STAGING_URL, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function applyRateLimit(admin: ReturnType<typeof getAdmin>, device: string, req: Request): Promise<boolean> {
  const deviceFingerprint = await sha256("vortex-client-device-v2|" + device);
  const { data: deviceAllowed, error: deviceError } = await admin.rpc("consume_vortex_client_rate", { p_fingerprint: deviceFingerprint });
  if (deviceError) throw deviceError;
  if (deviceAllowed !== true) return false;
  const ip = clientIp(req);
  if (ip) {
    const ipFingerprint = await sha256("vortex-client-ip-v2|" + ip);
    const { data: ipAllowed, error: ipError } = await admin.rpc("consume_vortex_client_ip_rate", { p_fingerprint: ipFingerprint });
    if (ipError) throw ipError;
    if (ipAllowed !== true) return false;
  }
  return true;
}
async function readJsonLimited(req: Request): Promise<any> {
  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) throw new Error("json_content_type_required");
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > 16384) throw new RangeError("payload_too_large");
  if (!req.body) throw new SyntaxError("empty_json_body");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 16384) {
        await reader.cancel();
        throw new RangeError("payload_too_large");
      }
      chunks.push(value);
    }
  } finally { try { reader.releaseLock(); } catch { } }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
async function getBan(admin: ReturnType<typeof getAdmin>, device: string) {
  const { data, error } = await admin.from("vortex_device_bans")
    .select("reason,expires_at,active").eq("device_code", device).eq("active", true).maybeSingle();
  if (error) throw error;
  if (!data || (data.expires_at && Date.parse(data.expires_at) <= Date.now())) return null;
  return data;
}
async function getFlags(admin: ReturnType<typeof getAdmin>) {
  const { data, error } = await admin.from("vortex_feature_flags").select("key,enabled").order("key").limit(300);
  if (error) throw error;
  return data ?? [];
}
async function verifyExistingAccountToken(token: string) {
  if (!token || token.length > 8192) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  let response: Response;
  try {
    response = await fetch(ACCOUNT_AUTH_URL + "/auth/v1/user", {
      headers: { apikey: ACCOUNT_AUTH_PUBLIC_KEY, Authorization: "Bearer " + token, Accept: "application/json" },
      signal: controller.signal,
    });
  } finally { clearTimeout(timer); }
  if (!response.ok) return null;
  const user = await response.json();
  if (!user || typeof user.id !== "string" || !/^[0-9a-f-]{36}$/i.test(user.id)) return null;
  return user;
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ message: "Method not allowed" }, 405);
  if (req.headers.get("apikey") !== STAGING_PUBLIC_KEY) return reply({ message: "Invalid client key" }, 401);
  if (Deno.env.get("SUPABASE_URL") !== STAGING_URL || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))
    return reply({ message: "Staging client service unavailable" }, 503);
  let body: any;
  try { body = await readJsonLimited(req); }
  catch (error) {
    if (error instanceof RangeError) return reply({ message: "Request too large" }, 413);
    if (error instanceof Error && error.message === "json_content_type_required") return reply({ message: "Content-Type must be application/json" }, 415);
    return reply({ message: "Invalid JSON" }, 400);
  }
  const path = new URL(req.url).pathname.replace(/^\/functions\/v1\/vortex-client(?=\/|$)/, "") || "/";
  const device = typeof body.device_code === "string" ? body.device_code.trim().toUpperCase() : "";
  if (!validDevice(device)) return reply({ message: "Invalid device code" }, 400);
  try {
    const admin = getAdmin();
    if (!(await applyRateLimit(admin, device, req))) return reply({ message: "Rate limit exceeded" }, 429);
    const [ban, flags] = await Promise.all([getBan(admin, device), getFlags(admin)]);
    if (path === "/status") {
      const { data: sub, error } = await admin.from("subscribers").select("active,until")
        .eq("device_code", device).maybeSingle();
      if (error) throw error;
      const active = !!sub && sub.active === true && (!sub.until || Date.parse(sub.until) > Date.now());
      return reply({
        found: !!sub, active: active && !ban, until: sub?.until ?? null,
        banned: !!ban, ban_reason: ban?.reason ?? null, ban_until: ban?.expires_at ?? null,
        features: flags,
      });
    }
    if (path === "/account-status") {
      const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const user = await verifyExistingAccountToken(bearer);
      if (!user) return reply({ message: "Account session could not be verified" }, 401);
      const code = await deriveAccountCode(user.id);
      const { data: sub, error } = await admin.from("vortex_account_subscriptions")
        .select("active,until,max_devices,customer_email,name")
        .eq("account_code", code).maybeSingle();
      if (error) throw error;
      let deviceAllowed = false;
      if (sub && sub.active === true && (!sub.until || Date.parse(sub.until) > Date.now()) && !ban) {
        const { data, error: registerError } = await admin.rpc("register_vortex_account_device", {
          p_account_code: code, p_device_code: device, p_device_name: String(body.device_name || "").slice(0, 120),
        });
        if (registerError) throw registerError;
        deviceAllowed = data === true;
      }
      const active = !!sub && sub.active === true && (!sub.until || Date.parse(sub.until) > Date.now()) && deviceAllowed && !ban;
      return reply({
        found: !!sub, active, until: sub?.until ?? null,
        device_limit_exceeded: !!sub && !deviceAllowed && !ban,
        max_devices: sub?.max_devices ?? 2,
        banned: !!ban, ban_reason: ban?.reason ?? null, ban_until: ban?.expires_at ?? null,
        account_code: code, features: flags,
      });
    }
    if (path === "/redeem") {
      const code = typeof body.code === "string" ? body.code.trim().slice(0, 80) : "";
      if (!code) return reply({ ok: false, reason: "invalid" }, 400);
      const { data, error } = await admin.rpc("redeem_vortex_code", { p_code: code, p_device_code: device });
      if (error) throw error;
      if (data === "ok") return reply({ ok: true });
      return reply({ ok: false, reason: data === "used" ? "used" : "invalid" }, 400);
    }
    return reply({ message: "Not found" }, 404);
  } catch (error) {
    console.error("vortex-client request failed", error instanceof Error ? error.message : "unknown");
    return reply({ message: "Client policy service error" }, 503);
  }
});