declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void };

import { createClient } from "npm:@supabase/supabase-js@2.90.1";
import nodemailer from "npm:nodemailer@10.6.3";

const origin = "https://edpvz.ru";
const cors = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const smtpHost = Deno.env.get("EDPVZ_RECOVERY_SMTP_HOST");
const smtpUser = Deno.env.get("EDPVZ_RECOVERY_SMTP_USER");
const smtpPassword = Deno.env.get("EDPVZ_RECOVERY_SMTP_PASSWORD");
const smtpPort = Number(Deno.env.get("EDPVZ_RECOVERY_SMTP_PORT") || "465");
const smtp = smtpHost && smtpUser && smtpPassword ? nodemailer.createTransport({
  host: smtpHost,
  port: smtpPort,
  secure: smtpPort === 465,
  requireTLS: true,
  auth: { user: smtpUser, pass: smtpPassword },
  connectionTimeout: 5000,
  greetingTimeout: 5000,
  socketTimeout: 8000,
}) : null;

const accepted = "Если к аккаунту привязана подтверждённая почта, на неё придёт письмо.";
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: cors });
const encode = (buffer: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, "0")).join("");
const hash = async (value: string) => encode(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

async function allow(key: string, count: number, seconds: number) {
  const { data, error } = await admin.rpc("edpvz_recovery_allow", {
    bucket_key: await hash(key), max_hits: count, seconds,
  });
  if (error) throw error;
  return data === true;
}

async function address(userId: string) {
  const { data, error } = await admin.from("edpvz_recovery_addresses")
    .select("email").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.email as string | undefined;
}

async function send(userId: string, email: string, purpose: "confirm" | "reset") {
  const token = encode(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await hash(token);
  const minutes = purpose === "confirm" ? 60 : 20;
  const { error } = await admin.from("edpvz_recovery_tokens").upsert({
    user_id: userId, email, purpose, token_hash: tokenHash,
    expires_at: new Date(Date.now() + minutes * 60_000).toISOString(),
  }, { onConflict: "user_id,purpose" });
  if (error) throw error;
  const subject = purpose === "confirm" ? "Подтвердите почту для восстановления" : "Восстановление пароля";
  const link = `${origin}/apps/account/recovery/#${purpose}=${token}`;
  try {
    await smtp!.sendMail({
      from: { name: "Эд ПВЗ", address: "support@edpvz.ru" },
      to: { name: "", address: email },
      subject: `Эд ПВЗ · ${subject}`,
      text: `${subject} на сайте Эд ПВЗ.\n\n${link}\n\nСсылка действует ${minutes} мин. Если вы не отправляли запрос, проигнорируйте письмо.`,
    });
  } catch (error) {
    await admin.from("edpvz_recovery_tokens").delete().eq("token_hash", tokenHash);
    throw error;
  }
}

async function requestReset(login: string) {
  const { data, error } = await admin.from("edpvz_profiles").select("user_id")
    .eq("username", login).maybeSingle();
  if (error) throw error;
  if (!data) return;
  const email = await address(data.user_id);
  if (!email || !await allow("reset:user:" + data.user_id, 1, 120)) return;
  if (await allow("reset:global", 90, 3600)) await send(data.user_id, email, "reset");
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return reply({}, 405);
  if (!smtp) return reply({ error: "Восстановление по почте пока недоступно." }, 503);

  try {
    const raw = await req.text();
    if (raw.length > 4096) return reply({}, 413);
    const input = JSON.parse(raw);
    const { action } = input;
    if (action === "request") {
      const login = String(input.login ?? "").trim().toLowerCase();
      if (/^[a-z0-9_]{3,32}$/.test(login)) {
        // Keep lookup and delivery out of the public response timing.
        EdgeRuntime.waitUntil(requestReset(login).catch(() => console.error("Recovery delivery failed")));
      }
      return reply({ message: accepted });
    }

    let actor: string | null = null;
    if (["status", "link", "confirm"].includes(action)) {
      const jwt = req.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!jwt) return reply({ error: "Войдите в аккаунт." }, 401);
      const { data, error } = await admin.auth.getUser(jwt);
      if (error || !data.user) return reply({ error: "Войдите в аккаунт." }, 401);
      actor = data.user.id;
    }

    if (action === "status") return reply({ email: await address(actor!) ?? null });
    if (action === "link") {
      const email = String(input.email ?? "").trim().toLowerCase();
      if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) || email.endsWith(".invalid")) {
        return reply({ error: "Введите действующий почтовый адрес." }, 400);
      }
      if (!await allow("link:user:" + actor, 1, 120) ||
          !await allow("link:recipient:" + email, 4, 3600) ||
          !await allow("link:global", 90, 3600)) {
        return reply({ error: "Слишком много запросов. Попробуйте позже." }, 429);
      }
      await send(actor!, email, "confirm");
      return reply({ message: "Письмо отправлено. Откройте ссылку из письма." });
    }

    if (action !== "confirm" && action !== "reset") return reply({}, 400);
    if (typeof input.token !== "string" || !/^[a-f0-9]{64}$/.test(input.token)) {
      return reply({ error: "Ссылка недействительна или уже использована." }, 400);
    }
    const password = input.password;
    if (action === "reset" && (typeof password !== "string" || password.length < 10 ||
      new TextEncoder().encode(password).length > 72)) {
      return reply({ error: "Пароль должен содержать минимум 10 символов и занимать до 72 байт." }, 400);
    }
    const { data: userId, error } = await admin.rpc("edpvz_recovery_redeem", {
      digest: await hash(input.token), token_purpose: action, actor,
    });
    if (error) throw error;
    if (!userId) return reply({ error: "Ссылка недействительна, просрочена или уже использована." }, 400);
    if (action === "reset") {
      const { error: updateError } = await admin.auth.admin.updateUserById(userId, { password });
      if (updateError) return reply({ error: "Не удалось изменить пароль. Запросите новую ссылку." }, 400);
    }
    return reply({ message: action === "confirm" ? "Почта подтверждена." : "Пароль изменён. Войдите по своему логину." });
  } catch {
    return reply({ error: "Операция временно недоступна. Попробуйте позже." }, 503);
  }
});
