// Estado da organização para cada perfil e pesquisa de equipamentos.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "../base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "../regras";

export default {
  async estado(c: any) {
    const [nota, vis, marc, equip, local, cli, func, aviso, orc, aus, art, mov, sol] = await Promise.all(["nota", "vis", "marc", "equip", "local", "cli", "func", "aviso", "orc", "aus", "art", "mov", "sol"].map(t => all(c.org, t)));
    const adm = c.me.perfis.includes("admin"), ctl = adm || c.me.perfis.includes("controlo");
    for (const n of nota) n.rep = rep(n, nota, vis);
    const ss = adm ? await sql`select func,disp,visto from sess where org=${c.org} and ate>now()` : [];
    const edoc = await sql`select id,d->>'equip' equip,d->>'tipo' tipo,d->>'nome' nome,coalesce((d->>'privado')::boolean,false) privado from documento where org=${c.org}`;
    const base = { versao: (Bun.env.RAILWAY_GIT_COMMIT_SHA || "local").slice(0, 7), org: { id: c.org, ...c.o }, eu: c.me, func: func.map((f: any) => ctl ? { ...f, convite: adm ? f.convite : undefined, disp: ss.filter((x: any) => x.func == f.id).map((x: any) => ({ d: x.disp, v: x.visto })) } : { id: f.id, nome: f.nome }) };
    if (ctl) return { ...base, nota, vis, marc, equip, local, cli, orc, aus, art, mov, sol, edoc, aviso: aviso.filter((a: any) => a.para == "controlo" || a.para == c.me.id), anx: await sql`select id,d->>'vis' vis,d->>'tipo' tipo from anexo where org=${c.org}` };
    const aj = new Set(marc.filter((m: any) => m.ajud == c.me.id && m.est == "confirmada").map((m: any) => m.nota)), mine = nota.filter((n: any) => (n.resp == c.me.id || aj.has(n.id)) && n.estado != "rascunho"), eq = new Set(mine.map((n: any) => n.equip)), ids = new Set(mine.map((n: any) => n.id)), lo = new Set(mine.map((n: any) => n.local));
    const hist = nota.filter((n: any) => eq.has(n.equip) && !ids.has(n.id) && !["cancelada", "rascunho"].includes(n.estado)).map((n: any) => ({ id: n.id, num: n.num, equip: n.equip, cat: n.cat, comp: n.comp, pedido: n.pedido, estado: n.estado, criada: n.criada }));
    const hid = new Set(hist.map((n: any) => n.id));
    return {
      ...base, nota: [...mine.map(({ fin, ...n }: any) => n), ...hist], vis: vis.filter((v: any) => ids.has(v.nota) || hid.has(v.nota)), marc: marc.filter((m: any) => m.tec == c.me.id || m.ajud == c.me.id),
      equip: equip.filter((e: any) => eq.has(e.id)).map(({ fatura, ...e }: any) => e), local: local.filter((l: any) => lo.has(l.id)),
      cli: cli.filter((x: any) => local.some((l: any) => lo.has(l.id) && l.cli == x.id)).map((x: any) => ({ id: x.id, nome: x.nome })),
      aviso: aviso.filter((a: any) => a.para == c.me.id), orc: orc.filter((o: any) => ids.has(o.nota)).map((o: any) => ({ id: o.id, nota: o.nota, num: o.num, pedido: o.pedido })), aus: [], anx: [], edoc: edoc.filter((d: any) => !d.privado && eq.has(d.equip)), art: art.map(({ custo, ...a }: any) => a), mov: mov.filter((m: any) => m.tec == c.me.id), sol,
    };
  },
  async pesquisa(c: any, p: any) {
    const k = norm(p.serie); if (!k) throw E(422, "Indica o número de série.", "serie");
    const eq = (await all(c.org, "equip")).filter((e: any) => e.norm == k), nota = await all(c.org, "nota"), vis = await all(c.org, "vis"), out = [];
    for (const { fatura, ...e } of eq) { const l = await get(c.org, "local", e.local), ns = nota.filter((n: any) => n.equip == e.id && !["cancelada", "rascunho"].includes(n.estado)); out.push({ ...e, onde: l ? (await get(c.org, "cli", l.cli))?.nome + " · " + (l.localidade || l.morada) : "Por validar", hist: ns.map((n: any) => ({ num: n.num, criada: n.criada, cat: n.cat, comp: n.comp, pedido: n.pedido, vis: vis.filter((v: any) => v.nota == n.id && v.est != "rever").map((v: any) => ({ autor: v.autor, ini: v.ini, feito: v.feito, tipo: v.tipo })) })) }) }
    return { equip: out };
  },
} as any;
