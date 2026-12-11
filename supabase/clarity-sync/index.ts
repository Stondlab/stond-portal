// Microsoft Clarity → Stond (tabela site_clarity), 1x por dia pelo pg_cron.
// POST {action:"run"} com x-cron-key. Para cada cliente em clarity_config lê as últimas 24 h:
// geral (sem recorte), por aparelho, por página e por origem = 4 das 10 consultas diárias do Clarity.
// Se o dia já foi lido, não lê de novo (protege a cota). {force:true} relê.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const API = "https://www.clarity.ms/export-data/api/v1/project-live-insights";
const TIPOS: [string, string | null][] = [["geral", null], ["aparelho", "Device"], ["pagina", "URL"], ["origem", "Source"]];

// "ontem" em São Paulo: a leitura das 6h cobre, na prática, o dia anterior
const ontemSP = () => new Date(Date.now() - 3 * 3600e3 - 864e5).toISOString().slice(0, 10);

Deno.serve(async (req) => {
  const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return out({ error: "método" }, 405);
  const body = await req.json().catch(() => ({}));
  const { data: k } = await db.from("dm_config").select("value").eq("key", "cron_key").maybeSingle();
  if (body.action !== "run" || !k?.value || req.headers.get("x-cron-key") !== k.value) return out({ error: "não autorizado" }, 401);

  const { data: cfgs } = await db.from("clarity_config").select("client_id,project_id,token");
  const day = ontemSP(), res = [];
  for (const c of cfgs ?? []) {
    if (!body.force) {
      const { count } = await db.from("site_clarity").select("kind", { count: "exact", head: true }).eq("client_id", c.client_id).eq("day", day);
      if ((count ?? 0) >= TIPOS.length) { res.push({ client_id: c.client_id, pulou: "já lido" }); continue; }
    }
    const r: Record<string, unknown> = { client_id: c.client_id, day };
    for (const [kind, dim] of TIPOS) {
      const u = new URL(API); u.searchParams.set("numOfDays", "1"); if (dim) u.searchParams.set("dimension1", dim);
      try {
        const x = await fetch(u, { headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" } });
        if (!x.ok) { r[kind] = `HTTP ${x.status}`; if (x.status === 401 || x.status === 429) break; continue; }
        const data = await x.json();
        const { error } = await db.from("site_clarity").upsert({ client_id: c.client_id, day, kind, project_id: c.project_id, data, at: new Date().toISOString() });
        r[kind] = error ? error.message : "ok";
      } catch (e) { r[kind] = (e as Error).message; }
    }
    res.push(r);
  }
  return out({ ok: true, res });
});
