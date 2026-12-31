import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: BodyInit | null, status = 200, extra: Record<string,string> = {}) =>
  new Response(body, { status, headers: { ...cors, ...extra } });
const validDevice = (value: string | null): value is string =>
  !!value && /^[a-f0-9]{64}$/i.test(value);
const safeVersion = (value: string | null) =>
  value && /^\d+(?:\.\d+){0,3}$/.test(value) ? value : "0.0";
const safeFileName = (value: string | null) => {
  const name = (value || "VORTEX.exe").replace(/[^a-zA-Z0-9._-]/g, "_");
  return name.toLowerCase().endsWith(".exe") ? name : "VORTEX.exe";
};
type ReleaseRow = {
  id: number; version: string; channel: string; notes: string | null;
  storage_path: string | null; file_name: string | null; file_size: number | null;
  rollout_percentage: number | null; force_rollback: boolean | null;
};
const MAX_BODY_BYTES = 16 * 1024;
const MAX_RELEASE_BYTES = 314572800;

async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest, b => b.toString(16).padStart(2, "0")).join("");
}

async function allowUpdateRequest(admin: ReturnType<typeof createClient>, device: string, req: Request): Promise<boolean> {
  const checks: Array<{ rpc: string; fingerprint: string }> = [
    { rpc: "consume_vortex_client_rate", fingerprint: await sha256Hex("vortex-update-device|" + device.toLowerCase()) },
  ];
  const ip = clientIp(req);
  if (ip) checks.push({ rpc: "consume_vortex_client_ip_rate", fingerprint: await sha256Hex("vortex-update-ip|" + ip) });
  for (const check of checks) {
    const { data, error } = await admin.rpc(check.rpc, { p_fingerprint: check.fingerprint });
    if (error) throw error;
    if (data !== true) return false;
  }
  return true;
}

async function readJsonLimited(req: Request): Promise<any> {
  const contentType = (req.headers.get("content-type") || "").toLowerCase();
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) throw new TypeError("json_content_type_required");
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new RangeError("payload_too_large");
  if (!req.body) throw new SyntaxError("empty_json_body");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new RangeError("payload_too_large");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

function exactLengthStream(body: ReadableStream<Uint8Array>, expectedBytes: number): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let total = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          if (total !== expectedBytes) controller.error(new Error("release_size_mismatch"));
          else controller.close();
          return;
        }
        total += value.byteLength;
        if (total > expectedBytes || total > MAX_RELEASE_BYTES) {
          try { await reader.cancel(); } catch { }
          controller.error(new Error("release_size_exceeded"));
          return;
        }
        controller.enqueue(value);
      } catch (error) { controller.error(error); }
    },
    async cancel(reason) { await reader.cancel(reason); },
  });
}


function clientIp(req: Request): string | null {
  // Transient proxy-provided IP only. Never log or persist this value.
  const candidate = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  if (!candidate || candidate.length > 64) return null;
  const ipv4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
  const ipv6 = /^[0-9a-fA-F:]{3,45}$/;
  return ipv4.test(candidate) || ipv6.test(candidate) ? candidate : null;
}
async function lookupIpRegion(req: Request): Promise<{ country: string | null; city: string | null }> {
  const ip = clientIp(req);
  if (!ip) return { country: null, city: null };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    // Explicitly consented GeoIP: the provider sees the transient IP to infer city/country.
    // Only the coarse result is stored in Postgres; raw IP is not logged or persisted by this function.
    const response = await fetch("https://ipapi.co/" + encodeURIComponent(ip) + "/json/", {
      headers: { "Accept": "application/json", "User-Agent": "VORTEX-Install-Stats/1" },
      signal: controller.signal,
    });
    if (!response.ok) return { country: null, city: null };
    const data = await response.json();
    const country = typeof data?.country_code === "string" && /^[A-Z]{2}$/.test(data.country_code) ? data.country_code : null;
    const city = typeof data?.city === "string" ? data.city.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80) : null;
    return { country, city: city || null };
  } catch { return { country: null, city: null }; }
  finally { clearTimeout(timer); }
}

function deviceBucket(device: string): number {
  return Number.parseInt(device.slice(0, 8), 16) % 100;
}
async function getReleaseForDevice(admin: ReturnType<typeof createClient>, device: string): Promise<ReleaseRow | null> {
  const { data, error } = await admin.from("vortex_releases")
    .select("id,version,channel,notes,storage_path,file_name,file_size,rollout_percentage,force_rollback")
    .eq("channel", "stable").eq("is_active", true)
    .not("storage_path", "is", null)
    .order("published_at", { ascending: false }).limit(100);
  if (error) throw error;
  const bucket = deviceBucket(device);
  for (const row of (data ?? []) as ReleaseRow[]) {
    const percent = Math.max(0, Math.min(100, Number(row.rollout_percentage ?? 100)));
    if (!/^\d+(?:\.\d+){0,3}$/.test(row.version)) continue;
    if (!row.storage_path || !row.storage_path.startsWith(row.version + "/")) continue;
    if (!row.file_name || !row.file_name.toLowerCase().endsWith(".exe")) continue;
    if (Number(row.file_size ?? 0) < 1 || Number(row.file_size ?? 0) > 314572800) continue;
    if (bucket < percent) return row;
  }
  return null;
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return reply("ok");
  const requestPath = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
  // Supabase's edge gateway may expose either the external function prefix,
  // the function slug prefix, or the already-stripped route path.
  const marker = requestPath.toLowerCase().lastIndexOf("/vortex-updates");
  const path = marker >= 0
    ? (requestPath.slice(marker + "/vortex-updates".length) || "/")
    : requestPath;
  if (req.method !== "GET" && req.method !== "HEAD" && !(req.method === "POST" && (path === "/event" || path === "/register")))
    return reply("Method not allowed", 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return reply("Update service unavailable", 503);
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const url = new URL(req.url);
  const device = url.searchParams.get("device");
  if (!validDevice(device)) return reply("Invalid device rollout identifier", 400);
  try {
    let rateAllowed = false;
    try { rateAllowed = await allowUpdateRequest(admin, device, req); }
    catch (error) {
      console.error("Update rate limiter unavailable", error instanceof Error ? error.message : "unknown");
      return reply("Rate limiter unavailable", 503);
    }
    if (!rateAllowed) return reply("Too many requests", 429);
    if (path === "/register") {
      if (req.method !== "POST") return reply("Method not allowed", 405);
      let body: any;
      try { body = await readJsonLimited(req); }
      catch (error) {
        if (error instanceof RangeError) return reply("Payload too large", 413);
        if (error instanceof TypeError) return reply("Content-Type must be application/json", 415);
        return reply("Invalid JSON", 400);
      }
      const version = typeof body?.version === "string" && /^\d+(?:\.\d+){0,3}$/.test(body.version) ? body.version : null;
      if (!version) return reply("Invalid version", 400);
      const region = await lookupIpRegion(req);
      const { error } = await admin.rpc("register_vortex_install", {
        p_device_hash: device.toLowerCase(), p_version: version,
        p_country: region.country, p_city: region.city,
      });
      if (error) { console.error("Opt-in install registration failed"); return reply("Registration unavailable", 503); }
      return reply(JSON.stringify({ ok: true, country: region.country, city: region.city }), 202, { "Content-Type": "application/json" });
    }
    if (path === "/event") {
      if (req.method !== "POST") return reply("Method not allowed", 405);
      let body: any;
      try { body = await readJsonLimited(req); }
      catch (error) {
        if (error instanceof RangeError) return reply("Payload too large", 413);
        if (error instanceof TypeError) return reply("Content-Type must be application/json", 415);
        return reply("Invalid JSON", 400);
      }
      const allowed = new Set(["update_available","download_started","download_succeeded","download_failed","install_started","install_succeeded","install_failed","rollback_detected","health_check"]);
      if (!body || !allowed.has(body.event_type)) return reply("Invalid event", 400);
      const releaseId = body.release_id == null ? null : Number(body.release_id);
      if (releaseId !== null && (!Number.isSafeInteger(releaseId) || releaseId < 1)) return reply("Invalid release", 400);
      const fromVersion = typeof body.from_version === "string" && /^\d+(?:\.\d+){0,3}$/.test(body.from_version) ? body.from_version : null;
      const toVersion = typeof body.to_version === "string" && /^\d+(?:\.\d+){0,3}$/.test(body.to_version) ? body.to_version : null;
      const errorCode = typeof body.error_code === "string" ? body.error_code.replace(/[^a-zA-Z0-9_.-]/g, "").slice(0,64) : null;
      const { error } = await admin.from("vortex_update_events").insert({
        release_id: releaseId, device_hash: device.toLowerCase(), event_type: body.event_type,
        from_version: fromVersion, to_version: toVersion, error_code: errorCode
      });
      if (error) { console.error("Update event insert failed"); return reply("Event unavailable", 503); }
      return reply(JSON.stringify({ ok: true }), 202, { "Content-Type": "application/json" });
    }
    if (path === "/latest") {
      if (req.method !== "GET") return reply("Method not allowed", 405);
      const current = safeVersion(url.searchParams.get("current"));
      const release = await getReleaseForDevice(admin, device);
      if (!release) return reply(current + "\n\n", 200, { "Content-Type": "text/plain; charset=utf-8" });
      const rollback = release.force_rollback === true;
      const downloadUrl = supabaseUrl.replace(/\/$/, "") +
        "/functions/v1/vortex-updates/download/" + release.id +
        "?device=" + encodeURIComponent(device) + (rollback ? "&rollback=1" : "");
      const notes = (release.notes || "").replace(/\r/g, "");
      return reply(release.version + "\n" + downloadUrl + "\n" + notes, 200,
        { "Content-Type": "text/plain; charset=utf-8" });
    }
    const match = path.match(/^\/download\/(\d+)$/);
    if (!match) return reply("Not found", 404);
    const releaseId = Number(match[1]);
    if (!Number.isSafeInteger(releaseId) || releaseId < 1) return reply("Not found", 404);
    const release = await getReleaseForDevice(admin, device);
    if (!release || release.id !== releaseId) return reply("Release is not assigned to this device", 404);
    const fileName = safeFileName(release.file_name);
    const fileSize = Number(release.file_size || 0);
    if (req.method === "HEAD") {
      return reply(null, 200, {
        "Content-Type": "application/octet-stream", "Content-Length": String(fileSize),
        "Content-Disposition": 'attachment; filename="' + fileName + '"', "X-Content-Type-Options": "nosniff",
      });
    }
    const { data: signed, error: signedError } = await admin.storage.from("vortex-releases").createSignedUrl(release.storage_path!, 90);
    if (signedError || !signed?.signedUrl) return reply("Release file unavailable", 503);
    const upstream = await fetch(signed.signedUrl);
    if (upstream.status !== 200 || !upstream.body) return reply("Release file unavailable", 502);
    const upstreamLength = Number(upstream.headers.get("content-length") || "0");
    if (upstreamLength > 0 && upstreamLength !== fileSize) {
      try { await upstream.body.cancel(); } catch { }
      return reply("Release file size mismatch", 502);
    }
    const { error: countError } = await admin.rpc("increment_vortex_release_download", { p_release_id: releaseId });
    if (countError) console.error("Release download counter failed");
    return new Response(exactLengthStream(upstream.body, fileSize), { status: 200, headers: {
      ...cors, "Content-Type": "application/octet-stream", "Content-Disposition": 'attachment; filename="' + fileName + '"',
      "Content-Length": String(fileSize), "X-Content-Type-Options": "nosniff",
    }});
  } catch (error) {
    console.error("Update endpoint failed", error instanceof Error ? error.message : "unknown");
    return reply("Update service error", 500);
  }
});