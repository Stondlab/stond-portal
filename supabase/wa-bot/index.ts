// Robô do WhatsApp (Cloud API em coexistência com o WhatsApp Business app).
// GET  = verificação do webhook (hub.verify_token = dm_config 'wa_verify_token').
// POST = eventos da Meta:
//  - messages: pessoa escreveu → se o robô ainda não respondeu (30 dias) e o dono não respondeu à mão,
//    manda UMA resposta (com ou sem "Condição especial ativa ✅" na 1ª mensagem).
//  - smb_message_echoes: o dono respondeu pelo celular → marca human_at e o robô não fala mais com essa pessoa.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const GRAPH = "https://graph.facebook.com/v23.0";
const DIAS = 30;
const MARCA = /condi[cç][aã]o especial ativa/i;

async function cfg(key: string) {
  const { data } = await db.from("dm_config").select("value").eq("key", key).maybeSingle();
  return data?.value as string | undefined;
}

async function enviar(phoneId: string, token: string, to: string, body: string) {
  const r = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  if (req.method === "GET") {
    const ok = u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === (await cfg("wa_verify_token"));
    return new Response(ok ? u.searchParams.get("hub.challenge") ?? "" : "forbidden", { status: ok ? 200 : 403 });
  }
  if (req.method !== "POST") return new Response("método", { status: 405 });
  const raw = await req.text();
  // assinatura da Meta (X-Hub-Signature-256 com o segredo do app, dm_config 'wa_app_secret')
  const segredo = await cfg("wa_app_secret");
  if (segredo) {
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(raw)))).map((b) => b.toString(16).padStart(2, "0")).join("");
    if (req.headers.get("x-hub-signature-256") !== `sha256=${sig}`) return new Response("assinatura", { status: 401 });
  }
  let body: any = {};
  try { body = JSON.parse(raw); } catch { /* vazio */ }

  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      const v = ch.value ?? {};
      const phoneId = v.metadata?.phone_number_id;
      if (!phoneId) continue;
      const { data: acc } = await db.from("wa_accounts").select("client_id,access_token,active").eq("phone_number_id", phoneId).maybeSingle();
      if (!acc || acc.active === false) continue;

      // o dono respondeu pelo celular: o robô sai da conversa
      if (ch.field === "smb_message_echoes") {
        for (const m of v.message_echoes ?? []) {
          if (!m.to) continue;
          await db.from("wa_contacts").upsert({ client_id: acc.client_id, wa_id: m.to, human_at: new Date().toISOString() }, { onConflict: "client_id,wa_id", ignoreDuplicates: false });
        }
        continue;
      }
      if (ch.field !== "messages") continue;

      for (const m of v.messages ?? []) {
        const de = m.from as string, texto = (m.text?.body ?? "") as string;
        const { data: c } = await db.from("wa_contacts").select("*").eq("client_id", acc.client_id).eq("wa_id", de).maybeSingle();
        const agora = Date.now();
        const recente = (t?: string | null) => !!t && agora - new Date(t).getTime() < DIAS * 864e5;
        const cond = MARCA.test(texto);
        await db.from("wa_contacts").upsert({
          client_id: acc.client_id, wa_id: de, last_in: new Date().toISOString(),
          first_text: c?.first_text || texto.slice(0, 500), condicao: c?.condicao || cond,
        }, { onConflict: "client_id,wa_id" });
        if (recente(c?.bot_at) || recente(c?.human_at)) continue;

        const { data: rp } = await db.from("wa_replies").select("com_condicao,sem_condicao").eq("client_id", acc.client_id).maybeSingle();
        if (!rp) continue;
        try {
          await enviar(phoneId, acc.access_token, de, cond ? rp.com_condicao : rp.sem_condicao);
          await db.from("wa_contacts").update({ bot_at: new Date().toISOString() }).eq("client_id", acc.client_id).eq("wa_id", de);
        } catch (e) { console.error("wa-bot envio", (e as Error).message); }
      }
    }
  }
  return new Response("ok");
});
