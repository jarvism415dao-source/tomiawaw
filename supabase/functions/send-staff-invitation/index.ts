import { createClient } from "npm:@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const appUrl = Deno.env.get("APP_URL") || "https://jarvism415dao-source.github.io/tomiawaw/";
const allowedOrigins = new Set([
  "https://jarvism415dao-source.github.io",
  new URL(appUrl).origin,
  ...(Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

function isAllowedOrigin(origin: string) {
  if (allowedOrigins.has(origin)) return true;
  try {
    const url = new URL(origin);
    return ["localhost", "127.0.0.1"].includes(url.hostname);
  } catch {
    return false;
  }
}

function jsonResponse(body: Record<string, unknown>, status: number, origin: string | null) {
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (origin && isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Headers", "authorization, apikey, content-type, x-client-info");
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    if (origin && !isAllowedOrigin(origin)) return jsonResponse({ error: "Origin tidak diizinkan." }, 403, null);
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin || "*",
        "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      },
    });
  }
  if (request.method !== "POST") return jsonResponse({ error: "Metode tidak diizinkan." }, 405, origin);
  if (origin && !isAllowedOrigin(origin)) return jsonResponse({ error: "Origin tidak diizinkan." }, 403, null);
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Invitation function is missing Supabase server configuration.");
    return jsonResponse({ error: "Fungsi undangan belum dikonfigurasi di Supabase." }, 500, origin);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Silakan masuk sebagai pemilik atau manajer." }, 401, origin);
  }

  try {
    const { token, mobile_app: mobileApp = false } = await request.json();
    if (typeof token !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
      return jsonResponse({ error: "Undangan tidak valid." }, 400, origin);
    }
    if (typeof mobileApp !== "boolean") {
      return jsonResponse({ error: "Jenis aplikasi tidak valid." }, 400, origin);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) return jsonResponse({ error: "Sesi masuk tidak valid. Silakan masuk kembali." }, 401, origin);

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: invitation, error: invitationError } = await adminClient
      .from("invitations")
      .select("id,business_id,email,display_name,created_by,expires_at,accepted_at")
      .eq("token", token)
      .maybeSingle();
    if (invitationError) {
      console.error("Invitation lookup failed:", invitationError.message);
      return jsonResponse({ error: "Tidak dapat memeriksa undangan. Pastikan schema Supabase sudah diperbarui." }, 500, origin);
    }
    if (
      !invitation ||
      invitation.accepted_at ||
      new Date(invitation.expires_at).getTime() <= Date.now() ||
      invitation.created_by !== user.id
    ) {
      return jsonResponse({ error: "Undangan sudah tidak valid atau kedaluwarsa. Buat undangan baru." }, 400, origin);
    }

    const { data: membership, error: membershipError } = await adminClient
      .from("business_members")
      .select("role")
      .eq("business_id", invitation.business_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError) {
      console.error("Invitation membership check failed:", membershipError.message);
      return jsonResponse({ error: "Tidak dapat memverifikasi akses workspace." }, 500, origin);
    }
    if (!membership || !["owner", "manager"].includes(membership.role)) {
      return jsonResponse({ error: "Hanya pemilik atau manajer yang dapat mengundang pegawai." }, 403, origin);
    }

    const redirectTarget = mobileApp ? "kopikita://auth-callback" : appUrl;
    const redirectUrl = new URL(
      `?invite=${encodeURIComponent(token)}`,
      redirectTarget,
    ).toString();
    const { error: sendError } = await adminClient.auth.admin.inviteUserByEmail(invitation.email, {
      data: { display_name: invitation.display_name },
      redirectTo: redirectUrl,
    });
    if (sendError) {
      const alreadyRegistered = /already registered|already been registered/i.test(sendError.message);
      if (!alreadyRegistered) {
        console.error("Invitation email delivery failed:", sendError.message);
        return jsonResponse({
          error: "Email undangan gagal dikirim. Pastikan SMTP Gmail dan template email Supabase sudah dikonfigurasi, lalu coba lagi.",
        }, 502, origin);
      }

      const emailClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error: magicLinkError } = await emailClient.auth.signInWithOtp({
        email: invitation.email,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: redirectUrl,
          data: { display_name: invitation.display_name },
        },
      });
      if (magicLinkError) {
        console.error("Existing-user invitation email failed:", magicLinkError.message);
        return jsonResponse({
          error: "Email undangan gagal dikirim. Pastikan SMTP Gmail dan template email Supabase sudah dikonfigurasi, lalu coba lagi.",
        }, 502, origin);
      }
    }

    return jsonResponse({ sent: true, email: invitation.email }, 200, origin);
  } catch (error) {
    console.error("Invitation request failed:", error instanceof Error ? error.message : "Unknown error");
    return jsonResponse({ error: "Permintaan undangan gagal diproses." }, 500, origin);
  }
});
