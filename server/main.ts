// Nexo · Notas de serviço. Servidor HTTP: a API em /api e os ecrãs (pasta web).
import { sql, E, Er, get, emTransacao, preparar } from "./base";
import { PUB } from "./publico";
import { H } from "./acoes";

await preparar();

const WEB = new URL("../web/", import.meta.url).pathname;
const FICHEIROS: Record<string, string> = {
  "/app.js": "text/javascript; charset=utf-8", "/app.css": "text/css; charset=utf-8", "/sw.js": "text/javascript; charset=utf-8",
  "/manifest.json": "application/manifest+json", "/icon.svg": "image/svg+xml",
};

Bun.serve({
  port: +(Bun.env.PORT || 3000), maxRequestBodySize: 6e7,
  async fetch(q) {
    const u = new URL(q.url);
    if (u.pathname == "/api" && q.method == "POST") {
      try {
        const p = await q.json(), tok = q.headers.get("authorization") || "", ua = q.headers.get("user-agent") || "";
        for (const k in p) if (typeof p[k] == "string") p[k] = p[k].trim();
        // Cada pedido é uma transação: ou fica tudo gravado, ou nada.
        const out = await emTransacao(async () => {
          if (PUB[p.a]) return PUB[p.a](p, ua);
          const s = (await sql`select org,func from sess where tok=${tok} and ate>now()`)[0]; if (!s) throw E(401, "Sessão inválida ou expirada.");
          await sql`update sess set visto=now() where tok=${tok} and (visto is null or visto<now()-interval '1 minute')`;
          const me = await get(s.org, "func", s.func); if (!me?.ativo) throw E(401, "O teu acesso foi retirado.");
          if (!H[p.a]) throw E(404, "Ação desconhecida.");
          return H[p.a]({ org: s.org, me, o: await get("*", "org", s.org) }, p, tok);
        });
        return Response.json(out ?? { ok: 1 });
      } catch (e: any) {
        if (e instanceof Er) return Response.json({ erro: e.message, campo: e.campo }, { status: e.s });
        const pg = String(e?.errno || e?.sqlState || "");
        if (pg == "23503") return Response.json({ erro: "O registo relacionado não existe ou foi removido. Nada foi alterado." }, { status: 409 });
        if (pg == "23505") return Response.json({ erro: "Esta operação já está em curso ou foi repetida. Tenta de novo dentro de momentos." }, { status: 409 });
        console.error(e);
        return Response.json({ erro: "Erro interno. Nada foi alterado; tenta de novo." }, { status: 500 });
      }
    }
    if (u.pathname == "/saude") return new Response("ok");
    if (u.pathname == "/.well-known/assetlinks.json") return new Response(Bun.env.ASSETLINKS || "[]", { headers: { "content-type": "application/json" } });
    const tipo = FICHEIROS[u.pathname];
    return new Response(Bun.file(WEB + (tipo ? u.pathname.slice(1) : "index.html")), { headers: { "content-type": tipo || "text/html; charset=utf-8", "cache-control": "no-cache" } });
  },
});
