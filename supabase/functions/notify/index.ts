import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
webpush.setVapidDetails("mailto:kelmafisirak.eg@gmail.com", Deno.env.get("VAPID_PUBLIC")!, Deno.env.get("VAPID_PRIVATE")!);
const SITE = "https://saqr365.github.io/kelma-fi-sirak/";
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

async function sendEmail(to: string, linkName: string, msg: string) {
  const user = Deno.env.get("SMTP_USER"), pass = Deno.env.get("SMTP_PASS");
  if (!user || !pass) { console.error("missing SMTP secrets"); return; }
  const text = msg
    ? `وصلتك كلمة جديدة على لينك «${linkName}»:\n\n${msg}\n\n— كلمة في سرك`
    : `وصلتك كلمة جديدة على لينك «${linkName}».\nافتح الموقع لتقرأها: ${SITE}`;
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;line-height:1.9;max-width:520px;margin:auto"><h2 style="color:#7a3b12;margin:0 0 6px">كلمة في سرك</h2><p style="margin:0 0 12px;color:#6b5a45">وصلتك كلمة جديدة على لينك «${esc(linkName)}»${msg ? ":" : "."}</p>${msg ? `<div style="background:#f9eecf;border:1px solid #c9a257;border-right:5px solid #b8893a;border-radius:10px;padding:14px 16px;white-space:pre-wrap;color:#3a2410;font-size:16px">${esc(msg)}</div>` : ""}<p style="margin:16px 0 0;font-size:12px;color:#8a6a42">مجهولة تمامًا · <a href="${SITE}" style="color:#1f4e8c">فتح اللوحة</a></p></div>`;
  try {
    const nodemailer = (await import("npm:nodemailer@6.9.16")).default;
    const tr = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await tr.sendMail({ from: { name: "كلمة في سرك", address: user }, to, subject: "وصلتك كلمة جديدة", text, html });
    console.log("sent via nodemailer");
    return;
  } catch (e) {
    console.error("nodemailer failed", String(e));
  }
  const client = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: user, password: pass } } });
  try {
    await client.send({ from: `Kelma Fi Sirak <${user}>`, to, subject: "New word - Kelma Fi Sirak", content: text, html });
    console.log("sent via denomailer");
  } finally {
    await client.close();
  }
}

Deno.serve(async (req) => {
  if (req.headers.get("x-webhook-secret") !== Deno.env.get("WEBHOOK_SECRET")) {
    return new Response("forbidden", { status: 403 });
  }
  const payload = await req.json();
  const linkId = payload?.record?.link_id;
  const msg = String(payload?.record?.body ?? "").slice(0, 2000);
  if (payload?.type !== "INSERT" || !linkId) return new Response("ignored");

  const { data: link } = await sb.from("links").select("owner,name").eq("id", linkId).single();
  if (!link) return new Response("no link");
  const { data: pref } = await sb.from("user_prefs").select("notify").eq("owner", link.owner).maybeSingle();
  const mode = pref?.notify ?? "push";
  console.log("notify mode", mode);

  let pushed = 0;
  if (mode === "push" || mode === "both") {
    const { data: subs } = await sb.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("owner", link.owner);
    const body = JSON.stringify({ title: "كلمة في سرك", body: "وصلتك كلمة جديدة", url: "./" });
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 86400 });
        pushed++;
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", s.id);
      }
    }));
  }
  const fallback = mode === "push" && pushed === 0;
  if (mode === "email" || mode === "both" || fallback) {
    if (fallback) console.log("no working app subscription, falling back to email");
    try {
      const { data, error } = await sb.auth.admin.getUserById(link.owner);
      const email = data?.user?.email;
      console.log("email lookup", { found: !!email, error: error?.message });
      if (email) {
        await sendEmail(email, link.name, msg);
        console.log("email sent");
      }
    } catch (e) {
      console.error("email failed", String(e));
    }
  }
  return new Response("ok");
});
