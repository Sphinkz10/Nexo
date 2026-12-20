// Nexo · Notas de serviço (Brisa). Servidor Bun + PostgreSQL; interface web para Controlo e Técnico.
import { SQL } from "bun";
const sql = new SQL(Bun.env.DATABASE_URL!);
await sql`create table if not exists doc(org text,tipo text,id text,v int not null default 1,d jsonb not null,primary key(org,tipo,id))`;
await sql`create table if not exists conta(email text primary key,hash text)`;
await sql`create table if not exists sess(tok text primary key,org text,func text,ate timestamptz)`;
await sql`create table if not exists op(org text,id text,r jsonb,primary key(org,id))`;
await sql`alter table sess add column if not exists disp text`;
await sql`alter table sess add column if not exists visto timestamptz`;

class Er extends Error { s: number; campo?: string; constructor(s: number, m: string, campo?: string) { super(m); this.s = s; this.campo = campo } }
const E = (s: number, m: string, c?: string) => new Er(s, m, c);
const J = (x: any) => JSON.stringify(x), now = () => new Date().toISOString(), nid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 14);
const norm = (s: any) => String(s || "").replace(/\s+/g, "").toUpperCase(), T = (s: string) => Date.parse(s.slice(0, 16) + ":00Z");
const row = (r: any) => ({ ...r.d, id: r.id, v: r.v });
const all = async (org: string, tipo: string) => (await sql`select id,v,d from doc where org=${org} and tipo=${tipo}`).map(row);
const get = async (org: string, tipo: string, id: string) => { const r = await sql`select id,v,d from doc where org=${org} and tipo=${tipo} and id=${id || ""}`; return r[0] ? row(r[0]) : null };
const put = async (org: string, tipo: string, o: any) => {
  const { id, v, ...d } = o;
  if (v) { const r = await sql`update doc set d=${J(d)}::text::jsonb,v=v+1 where org=${org} and tipo=${tipo} and id=${id} and v=${v} returning v`; if (!r.length) throw E(409, "Este registo foi alterado entretanto por outra pessoa. Atualiza e tenta de novo."); o.v = r[0].v }
  else { await sql`insert into doc(org,tipo,id,d) values(${org},${tipo},${id},${J(d)}::text::jsonb)`; o.v = 1 }
  return o;
};
const seq = async (org: string, k: string) => (await sql`insert into doc(org,tipo,id,d) values(${org},'seq',${k},'{"n":1}'::jsonb) on conflict(org,tipo,id) do update set d=jsonb_build_object('n',(doc.d->>'n')::int+1) returning d`)[0].d.n;
const need = (c: any, ...ps: string[]) => { if (!ps.some(p => c.me.perfis.includes(p))) throw E(403, "O teu perfil não permite esta operação.") };
const aud = (c: any, acao: string, alvo: string, det?: any) => put(c.org, "aud", { id: nid(), autor: c.me.nome, perfis: c.me.perfis, acao, alvo, det: det || "", em: now() });
const avisa = (org: string, para: string, tipo: string, n: any, txt: string) => put(org, "aviso", { id: nid(), para, tipo, nota: n.id, txt, em: now(), lido: false });
const idem = async (c: any, op: string, f: () => Promise<any>) => {
  if (!op) throw E(400, "Falta o identificador da operação.");
  const r = await sql`select r from op where org=${c.org} and id=${op}`;
  if (r.length) return { ...r[0].r, repetido: true };
  const out = await f();
  await sql`insert into op(org,id,r) values(${c.org},${op},${J(out)}::text::jsonb) on conflict do nothing`;
  return out;
};
const HM = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3, 5);
const colide = async (org: string, tec: string, ini: string, dur: number, exc?: string, desl = 0, forcar = false) => {
  const a = T(ini) - desl * 6e4, b = T(ini) + dur * 6e4;
  for (const m of await all(org, "marc")) if ((m.tec == tec || m.ajud == tec) && m.est == "confirmada" && m.id != exc && a < T(m.ini) + m.dur * 6e4 && T(m.ini) - (m.desl || 0) * 6e4 < b) return "O técnico já tem uma visita confirmada às " + m.ini.slice(11, 16) + ". Escolhe outra hora.";
  for (const u of await all(org, "aus")) if (u.func == tec && ini.slice(0, 10) >= u.de && ini.slice(0, 10) <= u.ate) return "O técnico está ausente nesse dia (" + u.motivo + ").";
  const h = forcar ? null : (await get(org, "func", tec))?.horario;
  if (h) {
    const m0 = HM(ini.slice(11, 16)), m1 = m0 + dur, fora = " Escolhe outra hora ou confirma a marcação fora do horário.";
    if (!h.dias.includes(new Date(T(ini)).getUTCDay()) || m0 < HM(h.de) || m1 > HM(h.ate)) return "Fora do horário habitual do técnico (" + h.de + " – " + h.ate + ")." + fora;
    if (h.pd && m0 < HM(h.pa) && HM(h.pd) < m1) return "Coincide com a pausa do técnico (" + h.pd + " – " + h.pa + ")." + fora;
  }
  return null;
};
const rep = (n: any, notas: any[], vis: any[]) => {
  if (n.naoRep || !n.cat) return null;
  const c = notas.filter(x => x.equip == n.equip && x.id != n.id && !["cancelada", "rascunho"].includes(x.estado) && x.cat == n.cat && x.comp == n.comp && (!n.criada || x.criada < n.criada)).sort((a, b) => a.criada < b.criada ? 1 : -1)[0];
  if (!c) return null;
  const s = vis.filter(v => v.nota == c.id && v.tipo == "conclusao" && v.est != "rever").pop();
  return { nota: c.id, num: c.num, em: c.criada, autor: s?.autor, sol: s?.feito || "" };
};
const nomeCli = async (org: string, n: any) => { const l = await get(org, "local", n.local); const k = l && await get(org, "cli", l.cli); return k?.nome || "" };
const disp = (ua = "") => /Electron/.test(ua) ? "Nexo para Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone ou iPad" : /Windows/.test(ua) ? "Windows (browser)" : /Mac/.test(ua) ? "Mac" : "Outro dispositivo";
const REGRAS = { fotos: 0, assin: false, catalogo: "Elétrica: Alimentação, Placa, Cablagem\nMecânica: Motor, Rolamentos, Estrutura\nConsumíveis: Filtros, Peças de desgaste\nOutro: Geral" };

async function marcar(c: any, n: any, p: any, m?: any) {
  const dur = +p.dur || 45, desl = +p.desl || 0, ajud = p.ajud && p.ajud != p.tec ? p.ajud : "";
  for (const t of [p.tec, ajud]) if (t) { const k = await colide(c.org, t, p.ini, dur, m?.id, desl, p.forcar); if (k) throw E(409, (t == ajud ? "Segundo técnico: " : "") + k, "ini") }
  const era = n.resp, d = { tec: p.tec, ajud, ini: p.ini, dur, desl, est: "confirmada" };
  if (m) { Object.assign(m, d); await put(c.org, "marc", m) } else await put(c.org, "marc", { id: nid(), nota: n.id, ...d });
  n.resp = p.tec; if (n.estado == "rascunho") n.estado = "aberta";
  const q = "NS " + n.num + " · " + p.ini.slice(8, 10) + "/" + p.ini.slice(5, 7) + " às " + p.ini.slice(11, 16);
  await avisa(c.org, p.tec, m ? "Alteração de hora" : "Nova atribuição", n, q);
  if (ajud) await avisa(c.org, ajud, "Vais como segundo técnico", n, q);
  if (era && era != p.tec) await avisa(c.org, era, "Revisão necessária", n, "NS " + n.num + " · Mudança de responsável");
}

async function aplica(c: any, v: any) {
  for (const [i, x] of (v.pecas || []).entries()) { const id = v.id + "-m" + i; if (!await get(c.org, "mov", id)) await put(c.org, "mov", { id, art: x.art, tipo: "aplicacao", q: +x.q, tec: v.autorId, nota: v.nota, vis: v.id, autor: v.autor, em: now() }) }
}

const PUB: any = {
  async registar(p: any, ua?: string) {
    const email = String(p.email || "").trim().toLowerCase();
    if (!p.org?.trim() || !p.nome?.trim() || !email.includes("@")) throw E(422, "Indica a empresa, o teu nome e um email válido.");
    if (String(p.pass || "").length < 8) throw E(422, "A palavra-passe precisa de pelo menos 8 caracteres.", "pass");
    const ct = (await sql`select hash from conta where email=${email}`)[0];
    if (ct) { if (!await Bun.password.verify(p.pass, ct.hash)) throw E(403, "Este email já tem conta. Usa a mesma palavra-passe para criar outra empresa.", "pass") }
    else await sql`insert into conta values(${email},${await Bun.password.hash(p.pass)})`;
    const org = nid(), eu = nid();
    await put("*", "org", { id: org, nome: p.org.trim(), fuso: "Europe/Lisbon", regras: REGRAS });
    await put(org, "func", { id: eu, nome: p.nome.trim(), email, perfis: ["admin", "controlo", "tecnico"], ativo: true });
    if (p.demo) await demo(org, eu);
    return PUB.entrar({ email, pass: p.pass, org }, ua);
  },
  async entrar(p: any, ua?: string) {
    const email = String(p.email || "").trim().toLowerCase(), ct = (await sql`select hash from conta where email=${email}`)[0];
    if (!ct || !await Bun.password.verify(String(p.pass || ""), ct.hash)) throw E(403, "Email ou palavra-passe incorretos.");
    const fs = await sql`select org,id,d from doc where tipo='func' and d->>'email'=${email} and (d->>'ativo')::boolean`;
    const vinc = []; for (const f of fs) vinc.push({ org: f.org, func: f.id, nome: (await get("*", "org", f.org))?.nome, perfis: f.d.perfis });
    if (!vinc.length) throw E(403, "O teu acesso foi retirado. Pede ajuda ao administrador da tua empresa.");
    const v = vinc.find(x => x.org == p.org) || (vinc.length == 1 ? vinc[0] : null);
    if (!v) return { vinc };
    const tok = crypto.randomUUID() + crypto.randomUUID();
    await sql`insert into sess(tok,org,func,ate,disp,visto) values(${tok},${v.org},${v.func},now()+interval '30 days',${disp(ua)},now())`;
    return { tok, vinc };
  },
  async convite(p: any, ua?: string) {
    const email = String(p.email || "").trim().toLowerCase(), cod = String(p.codigo || "").trim();
    const fs = await sql`select org,id,v,d from doc where tipo='func' and d->>'email'=${email} and d->>'convite'=${cod}`;
    if (!cod || !fs.length) throw E(403, "Convite inválido. Confirma o email e o código com o administrador.");
    if (String(p.pass || "").length < 8) throw E(422, "A palavra-passe precisa de pelo menos 8 caracteres.", "pass");
    const ct = (await sql`select hash from conta where email=${email}`)[0];
    if (ct) { if (!await Bun.password.verify(p.pass, ct.hash)) throw E(403, "Este email já tem conta. Usa a palavra-passe dessa conta para aceitar o convite.", "pass") }
    else await sql`insert into conta values(${email},${await Bun.password.hash(p.pass)})`;
    for (const f of fs) { const o = row(f); delete o.convite; await put(f.org, "func", o) }
    return PUB.entrar({ email, pass: p.pass, org: fs[0].org }, ua);
  },
};

const H: any = {
  async estado(c: any) {
    const [nota, vis, marc, equip, local, cli, func, aviso, orc, aus, art, mov, sol] = await Promise.all(["nota", "vis", "marc", "equip", "local", "cli", "func", "aviso", "orc", "aus", "art", "mov", "sol"].map(t => all(c.org, t)));
    const adm = c.me.perfis.includes("admin"), ctl = adm || c.me.perfis.includes("controlo");
    for (const n of nota) n.rep = rep(n, nota, vis);
    const ss = adm ? await sql`select func,disp,visto from sess where org=${c.org} and ate>now()` : [];
    const edoc = await sql`select id,d->>'equip' equip,d->>'tipo' tipo,d->>'nome' nome,coalesce((d->>'privado')::boolean,false) privado from doc where org=${c.org} and tipo='edoc'`;
    const base = { org: { id: c.org, ...c.o }, eu: c.me, func: func.map((f: any) => ctl ? { ...f, convite: adm ? f.convite : undefined, disp: ss.filter((x: any) => x.func == f.id).map((x: any) => ({ d: x.disp, v: x.visto })) } : { id: f.id, nome: f.nome }) };
    if (ctl) return { ...base, nota, vis, marc, equip, local, cli, orc, aus, art, mov, sol, edoc, aviso: aviso.filter((a: any) => a.para == "controlo" || a.para == c.me.id), anx: await sql`select id,d->>'vis' vis,d->>'tipo' tipo from doc where org=${c.org} and tipo='anx'` };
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
  async "cli.guardar"(c: any, p: any) {
    need(c, "controlo", "admin"); if (!p.nome) throw E(422, "Indica o nome do cliente.", "nome");
    const o = { ...(p.id ? await get(c.org, "cli", p.id) : { id: nid() }), nome: p.nome, nif: p.nif, tel: p.tel, email: p.email }; await put(c.org, "cli", o);
    if (!p.id && p.morada) await put(c.org, "local", { id: nid(), cli: o.id, morada: p.morada, localidade: p.localidade, contacto: p.contacto });
    return { id: o.id };
  },
  async "local.guardar"(c: any, p: any) {
    need(c, "controlo", "admin"); if (!p.cli || !p.morada) throw E(422, "Indica o cliente e a morada.", "morada");
    await put(c.org, "local", { ...(p.id ? await get(c.org, "local", p.id) : { id: nid() }), cli: p.cli, morada: p.morada, localidade: p.localidade, contacto: p.contacto });
  },
  async "equip.guardar"(c: any, p: any) {
    const ctl = !p.prov && (c.me.perfis.includes("controlo") || c.me.perfis.includes("admin")), k = norm(p.serie);
    if (!k || !p.modelo) throw E(422, "Indica o modelo e o número de série.", "serie");
    const dup = (await all(c.org, "equip")).filter((e: any) => e.norm == k && e.id != p.id);
    if (dup.some((e: any) => norm(e.marca) == norm(p.marca))) throw E(409, "Já existe um equipamento desta marca com esta série.", "serie");
    if (dup.length && !p.confirmar) throw E(409, "A mesma série existe na marca " + dup[0].marca + ". Confirma que é outro equipamento.", "confirmar");
    const a = p.id ? await get(c.org, "equip", p.id) : null, e: any = { ...(a || { id: nid(), mov: [] }), marca: p.marca, modelo: p.modelo, serie: String(p.serie).trim(), norm: k };
    if (ctl) {
      if (!p.local) throw E(422, "Indica o cliente e local onde está instalado.", "local");
      if (!a || a.local != p.local) e.mov = [...(e.mov || []), { em: now(), local: p.local, de: a?.local || null, autor: c.me.nome }];
      Object.assign(e, { local: p.local, fatura: p.fatura, venda: p.venda, cobertura: p.cobertura || "Por confirmar", preto: p.preto, cor: p.cor, contrato: p.contrato || "", contratoAte: p.contratoAte || "", prov: false });
    } else { if (a) throw E(403, "Só o controlo altera a ficha do equipamento."); e.prov = true; e.obs = p.obs; e.autor = c.me.nome }
    await put(c.org, "equip", e); await aud(c, a ? "Equipamento alterado" : "Equipamento criado", e.modelo + " · " + e.serie);
    return { id: e.id };
  },
  async "nota.guardar"(c: any, p: any) {
    need(c, "controlo", "admin");
    const eq = await get(c.org, "equip", p.equip); if (!eq) throw E(422, "Escolhe o equipamento.", "equip");
    if (!p.pedido) throw E(422, "Descreve o pedido do cliente.", "pedido");
    if (p.tec && !p.ini) throw E(422, "Indica o dia e a hora da visita.", "ini");
    const a = p.id ? await get(c.org, "nota", p.id) : null, passo = ({ m: 1, t: 3, s: 6, a: 12 } as any)[p.rep];
    if (a && ["faturada", "cancelada"].includes(a.estado)) throw E(409, "Esta nota já não pode ser alterada.");
    if (!a && passo && (!p.tec || !p.ate || p.ate < p.ini.slice(0, 10))) throw E(422, "Para repetir, indica o técnico, a primeira data e uma data final posterior.", "ate");
    if (!a && p.tec) for (const t of [p.tec, p.ajud]) if (t) { const k = await colide(c.org, t, p.ini, +p.dur || 45, undefined, +p.desl || 0, p.forcar); if (k) throw E(409, k, "ini") }
    const serie = !a && passo ? nid() : a?.serie, campos = { equip: eq.id, pedido: p.pedido, cat: p.cat, comp: p.comp, contacto: p.contacto, prio: p.prio == "urgente" ? "urgente" : "normal", prazo: p.prazo || "" };
    const nova = async () => ({ id: nid(), num: 1000 + await seq(c.org, "ns"), estado: "rascunho", criada: now(), autor: c.me.nome, local: eq.local, serie, ...campos });
    const n: any = a ? { ...a, ...campos } : await nova();
    if (!a && p.tec) await marcar(c, n, p);
    await put(c.org, "nota", n); await aud(c, a ? "Nota alterada" : "Nota criada", "NS " + n.num);
    let criadas = 1, semHora = 0;
    if (!a && passo) for (let i = 1; i < 24; i++) {
      const d = new Date(T(p.ini)); d.setUTCMonth(d.getUTCMonth() + passo * i); const ini = d.toISOString().slice(0, 16);
      if (ini.slice(0, 10) > p.ate) break;
      const x: any = await nova();
      try { await marcar(c, x, { ...p, ini }) } catch (e) { if (!(e instanceof Er)) throw e; semHora++ }
      await put(c.org, "nota", x); criadas++;
    }
    return { id: n.id, num: n.num, serie: passo ? { criadas, semHora } : null };
  },
  async "marc.guardar"(c: any, p: any) {
    need(c, "controlo", "admin");
    const n = await get(c.org, "nota", p.nota); if (!n || ["concluida", "faturada", "cancelada"].includes(n.estado)) throw E(409, "Esta nota já não aceita marcações.");
    if (!p.tec || !p.ini) throw E(422, "Indica o técnico, o dia e a hora.", "ini");
    const m = p.id ? await get(c.org, "marc", p.id) : (await all(c.org, "marc")).find((x: any) => x.nota == n.id && x.est == "confirmada" && x.ini > p.agora);
    await marcar(c, n, p, m); await put(c.org, "nota", n); await aud(c, "Atribuição e marcação", "NS " + n.num, p.ini);
  },
  async "marc.decidir"(c: any, p: any) {
    need(c, "controlo", "admin");
    const m = await get(c.org, "marc", p.id); if (!m || m.est != "proposta") throw E(409, "Esta proposta já foi tratada.");
    const n = await get(c.org, "nota", m.nota);
    if (p.acao == "devolver") {
      if (!p.motivo) throw E(422, "Indica o motivo.", "motivo");
      m.est = "devolvida"; m.motivo = p.motivo; await put(c.org, "marc", m); n.revisao = p.contacto || ""; await put(c.org, "nota", n);
      await avisa(c.org, m.tec, "Regresso devolvido", n, "NS " + n.num + " · " + p.motivo);
    } else {
      const tec = p.tec || m.tec, ini = p.ini || m.ini, dur = +p.dur || m.dur, k = await colide(c.org, tec, ini, dur, m.id, 0, p.forcar);
      if (k) throw E(409, k + " A proposta fica em revisão.", "ini");
      Object.assign(m, { tec, ini, dur, est: "confirmada", mat: p.mat || "" }); await put(c.org, "marc", m);
      if (n.resp != tec) { await avisa(c.org, n.resp, "Revisão necessária", n, "NS " + n.num + " · Mudança de responsável"); n.resp = tec; await put(c.org, "nota", n) }
      await avisa(c.org, tec, "Regresso confirmado", n, "NS " + n.num + " · " + ini.slice(8, 10) + "/" + ini.slice(5, 7) + " às " + ini.slice(11, 16));
    }
    await aud(c, "Regresso " + (p.acao == "devolver" ? "devolvido" : "confirmado"), "NS " + n.num, p.motivo || p.ini);
  },
  async "nota.cancelar"(c: any, p: any) {
    need(c, "controlo", "admin"); const n = await get(c.org, "nota", p.id), viva = (x: any) => ["rascunho", "aberta", "progresso"].includes(x.estado);
    if (!n || !viva(n)) throw E(409, "Só uma nota por atribuir, aberta ou em progresso pode ser cancelada.");
    if (!p.motivo) throw E(422, "Indica o motivo do cancelamento.", "motivo");
    const lista = p.futuras && n.serie ? (await all(c.org, "nota")).filter((x: any) => x.serie == n.serie && x.num >= n.num && viva(x)) : [n], marcs = await all(c.org, "marc");
    for (const x of lista) {
      x.estado = "cancelada"; x.cancel = { motivo: p.motivo, autor: c.me.nome, em: now() }; await put(c.org, "nota", x);
      for (const m of marcs) if (m.nota == x.id && ["confirmada", "proposta"].includes(m.est)) { m.est = "cancelada"; await put(c.org, "marc", m) }
      if (x.resp) await avisa(c.org, x.resp, "Nota cancelada", x, "NS " + x.num + " · " + p.motivo);
      await aud(c, "Nota cancelada", "NS " + x.num, p.motivo);
    }
    return { canceladas: lista.length };
  },
  async "nota.reabrir"(c: any, p: any) {
    need(c, "admin"); const n = await get(c.org, "nota", p.id);
    if (!n || n.estado != "concluida") throw E(409, n?.estado == "faturada" ? "Nota faturada: a correção financeira é externa. Cria uma nota relacionada." : "Só uma nota concluída pode ser reaberta.");
    if (!p.motivo) throw E(422, "Indica o motivo da reabertura.", "motivo");
    n.estado = "progresso"; n.motivo = "outro"; n.motivoTxt = "Reaberta: " + p.motivo; n.fin = null; n.reab = [...(n.reab || []), { motivo: p.motivo, autor: c.me.nome, em: now() }];
    await put(c.org, "nota", n); await avisa(c.org, n.resp, "Nota reaberta", n, "NS " + n.num + " · " + p.motivo); await aud(c, "Nota reaberta", "NS " + n.num, p.motivo);
  },
  async "nota.fechar"(c: any, p: any) {
    need(c, "controlo", "admin"); const n = await get(c.org, "nota", p.id);
    if (!n || !["concluida", "faturada"].includes(n.estado)) throw E(409, "Só uma nota concluída pode ter fecho financeiro.");
    const { hist, ...ant } = n.fin || {}, h = [...(hist || []), ...(n.fin ? [ant] : [])], base = { autor: c.me.nome, em: now(), hist: h };
    if (p.tipo == "fatura") {
      if (!p.ref) throw E(422, "Indica a referência da fatura.", "ref"); if (!p.data) throw E(422, "Indica a data de emissão.", "data");
      n.fin = { decisao: "Faturada", ref: p.ref, data: p.data, ...base }; n.estado = "faturada";
    } else {
      if (n.estado == "faturada") throw E(409, "Nota já faturada: a correção financeira é externa.");
      if (!p.motivo) throw E(422, "A justificação é obrigatória quando não há cobrança.", "motivo");
      n.fin = { decisao: "Dispensada", motivo: p.motivo, ...base };
    }
    await put(c.org, "nota", n); await aud(c, "Fecho financeiro: " + n.fin.decisao, "NS " + n.num, p.ref || p.motivo);
  },
  async "nota.correcao"(c: any, p: any) {
    need(c, "controlo", "admin"); const n = await get(c.org, "nota", p.id); if (!p.texto) throw E(422, "Descreve a correção pedida.", "texto");
    n.corr = [...(n.corr || []), { texto: p.texto, autor: c.me.nome, em: now() }]; await put(c.org, "nota", n);
    await avisa(c.org, n.resp, "Correção pedida", n, "NS " + n.num + " · " + p.texto); await aud(c, "Correção pedida", "NS " + n.num, p.texto);
  },
  async "nota.envio"(c: any, p: any) {
    need(c, "controlo", "admin"); const n = await get(c.org, "nota", p.id), para = String(p.para || "").toLowerCase();
    if (!n) throw E(404, "Nota não encontrada."); if (!para.includes("@")) throw E(422, "Indica o email do destinatário.", "para");
    const vs = (await all(c.org, "vis")).filter((v: any) => v.nota == n.id && v.est == "aceite"), rev = vs.length + vs.filter((v: any) => v.corrigida).length + (n.reab || []).length;
    const ja = (n.envios || []).find((e: any) => e.para == para && e.rev == rev);
    if (ja && !p.repetir) throw E(409, "A revisão " + rev + " já foi enviada para " + para + " a " + ja.em.slice(0, 10) + ". Confirma se queres registar novo envio.", "repetir");
    n.envios = [...(n.envios || []), { para, rev, anexos: +p.anexos || 0, autor: c.me.nome, em: now() }];
    await put(c.org, "nota", n); await aud(c, "Relatório enviado ao cliente", "NS " + n.num, para + " · revisão " + rev);
    return { rev };
  },
  async "nota.naoRep"(c: any, p: any) {
    const n = await get(c.org, "nota", p.id); if (!n || (n.resp != c.me.id && !c.me.perfis.includes("controlo"))) throw E(403, "Sem acesso a esta nota.");
    if (!p.motivo) throw E(422, "Indica o motivo.", "motivo"); n.naoRep = { motivo: p.motivo, autor: c.me.nome, em: now() }; await put(c.org, "nota", n);
  },
  "vis.enviar": (c: any, p: any) => { need(c, "tecnico"); return idem(c, p.op, async () => {
    const n = await get(c.org, "nota", p.nota); if (!n) throw E(404, "Nota não encontrada.");
    if (!p.ini) throw E(422, "Indica o início da visita.", "ini");
    if (!p.feito) throw E(422, "Descreve o que foi feito.", "feito");
    if (p.tipo == "progresso") {
      if (!p.motivo) throw E(422, "Escolhe o motivo.", "motivo");
      if (p.motivo == "outro" && !p.motivoTxt) throw E(422, "Explica o motivo.", "motivoTxt");
      if (!p.falta) throw E(422, "Indica o que falta.", "falta");
      if (!p.regresso && !p.revisao) throw E(422, "Propõe um regresso ou define uma data de revisão.", "regresso");
      if (p.regresso && p.regresso <= p.ini) throw E(422, "Escolhe uma data posterior à visita.", "regresso");
    } else {
      if (!p.resultado) throw E(422, "Indica o resultado técnico.", "resultado");
      const r = c.o.regras || {}, pv = p.provas || {};
      if (!pv.dispensa && ((pv.fotos || 0) < (+r.fotos || 0) || (r.assin && !pv.assin))) throw E(422, "Faltam comprovativos exigidos pela organização. Junta-os ou indica o motivo da dispensa.", "provas");
    }
    const vs = (await all(c.org, "vis")).filter((x: any) => x.nota == n.id), pecas = (p.pecas || []).filter((x: any) => +x.q > 0), arts = pecas.length ? await all(c.org, "art") : [];
    const conflito = n.estado == "cancelada" ? "A nota foi cancelada" : n.resp != c.me.id ? "O responsável foi alterado" : ["concluida", "faturada"].includes(n.estado) ? "A nota já estava concluída" : null;
    const v = { id: p.op, nota: n.id, num: vs.length + 1, autor: c.me.nome, autorId: c.me.id, tipo: p.tipo, ini: p.ini, min: +p.min || 0, minAj: +p.minAj || 0, ajud: p.ajud || "", preto: p.preto || "", cor: p.cor || "", feito: p.feito, falta: p.falta || "", motivo: p.motivo || "", motivoTxt: p.motivoTxt || "", resultado: p.resultado || "", material: [...(p.material || []), ...pecas.map((x: any) => x.q + " × " + (arts.find((a: any) => a.id == x.art)?.nome || "artigo"))], pecas, provas: p.provas || {}, local: n.local, recebida: now(), est: conflito ? "rever" : "aceite", conflito };
    await put(c.org, "vis", v);
    const quem = "NS " + n.num + " · " + await nomeCli(c.org, n) + " · " + c.me.nome;
    if (conflito) { await avisa(c.org, "controlo", "Conflito de atribuição", n, quem + " · Intervenção guardada"); return { est: "rever", conflito } }
    await aplica(c, v);
    if (p.preto || p.cor) { const e = await get(c.org, "equip", n.equip); if (e) { if (p.preto) e.preto = String(p.preto); if (p.cor) e.cor = String(p.cor); await put(c.org, "equip", e) } }
    for (const m of await all(c.org, "marc")) if (m.nota == n.id && m.est == "confirmada" && (m.ini.slice(0, 10) <= p.ini.slice(0, 10) || p.tipo == "conclusao")) { m.est = m.ini.slice(0, 10) <= p.ini.slice(0, 10) ? "realizada" : "cancelada"; await put(c.org, "marc", m) }
    if (p.tipo == "progresso") {
      Object.assign(n, { estado: "progresso", motivo: p.motivo, motivoTxt: p.motivoTxt || "", falta: p.falta, revisao: p.regresso ? "" : p.revisao });
      if (p.regresso) await put(c.org, "marc", { id: nid(), nota: n.id, tec: c.me.id, ini: p.regresso, dur: +p.regDur || 45, desl: 0, est: "proposta", origem: v.id });
      await avisa(c.org, "controlo", p.regresso ? "Regresso por confirmar" : p.motivo == "material" ? "Material em falta" : "Em espera", n, quem + " · " + p.falta);
    } else {
      Object.assign(n, { estado: "concluida", resultado: p.resultado, concluida: now(), motivo: "", falta: "", revisao: "" });
      await avisa(c.org, "controlo", "Serviço concluído", n, quem);
    }
    await put(c.org, "nota", n);
    return { est: "aceite", estado: n.estado, num: v.num };
  }) },
  "anx.enviar": (c: any, p: any) => idem(c, p.op, async () => { need(c, "tecnico"); if (!p.dados || p.dados.length > 3e6) throw E(422, "Anexo inválido ou demasiado grande."); await put(c.org, "anx", { id: p.op, vis: p.vis, tipo: p.tipo, nome: p.nome || "", dados: p.dados, em: now() }); return { ok: 1 } }),
  async "anx.ver"(c: any, p: any) { const a = await get(c.org, "anx", p.id); if (!a) throw E(404, "O anexo ainda não chegou ao servidor."); return a },
  async "vis.corrigir"(c: any, p: any) {
    const v = await get(c.org, "vis", p.id); if (!v) throw E(404, "Visita não encontrada.");
    if (v.autorId != c.me.id) need(c, "admin"); if (!p.feito) throw E(422, "Escreve a descrição corrigida.", "feito");
    const nova = { feito: p.feito, autor: c.me.nome, em: now() };
    if (+p.vbase != v.v) { v.versoes = [...(v.versoes || [{ feito: v.feito, autor: v.corrigida?.autor || v.autor, em: v.recebida }]), nova]; v.est = "rever"; v.conflito = "Duas correções da mesma descrição" }
    else { v.orig = v.orig || v.feito; v.feito = p.feito; v.corrigida = nova }
    await put(c.org, "vis", v);
    await aud(c, "Relato corrigido", "Visita " + v.num, p.feito);
  },
  async "vis.resolver"(c: any, p: any) {
    need(c, "controlo", "admin"); const v = await get(c.org, "vis", p.id); if (!v || v.est != "rever") throw E(409, "Esta divergência já foi resolvida.");
    if (!p.just) throw E(422, "A justificação é obrigatória.", "just");
    if (v.versoes && p.final != null) v.feito = v.versoes[+p.final]?.feito || v.feito;
    v.est = p.decisao == "ignorar" ? "ignorada" : "aceite"; if (v.est == "aceite") await aplica(c, v); v.resolucao = { decisao: p.decisao, just: p.just, autor: c.me.nome, em: now() };
    await put(c.org, "vis", v); await aud(c, "Divergência resolvida", "Visita " + v.num, p.decisao + ": " + p.just);
  },
  "orc.pedir": (c: any, p: any) => { need(c, "tecnico"); return idem(c, p.op, async () => {
    const n = await get(c.org, "nota", p.nota); if (!n || n.resp != c.me.id) throw E(403, "Sem acesso a esta nota."); if (!p.diag) throw E(422, "Descreve o diagnóstico.", "diag");
    const o = { id: p.op, nota: n.id, num: await seq(c.org, "or"), pedido: { diag: p.diag, pecas: p.pecas || "", min: +p.min || 0, autor: c.me.nome, em: now() }, vers: [] };
    await put(c.org, "orc", o); await avisa(c.org, "controlo", "Orçamento pedido", n, "NS " + n.num + " · OR " + o.num + " · " + p.diag); return { num: o.num };
  }) },
  async "orc.versao"(c: any, p: any) {
    need(c, "controlo", "admin"); const tot = (+p.mat || 0) + (+p.mo || 0) + (+p.desl || 0); if (!tot) throw E(422, "Indica pelo menos um valor.", "mat");
    const o = p.id ? await get(c.org, "orc", p.id) : { id: nid(), nota: p.nota, num: await seq(c.org, "or"), vers: [] };
    o.vers.forEach((x: any) => x.est = "Substituída");
    o.vers.push({ n: o.vers.length + 1, desc: p.desc, mat: +p.mat || 0, mo: +p.mo || 0, desl: +p.desl || 0, total: tot, val: p.val, cond: p.cond, est: "Atual", autor: c.me.nome, em: now() });
    await put(c.org, "orc", o); await aud(c, "Orçamento: nova versão", "OR " + o.num + " V" + o.vers.length, tot + " €");
  },
  async "orc.decisao"(c: any, p: any) {
    need(c, "controlo", "admin"); const o = await get(c.org, "orc", p.id), x = o?.vers.at(-1);
    if (!x) throw E(409, "Prepara primeiro uma versão."); if (x.dec) throw E(409, "Esta versão já tem resposta. Uma alteração exige nova versão.");
    if (!p.canal) throw E(422, "Indica o canal da resposta.", "canal");
    x.dec = { d: p.decisao, canal: p.canal, seg: p.decisao == "Recusado" ? p.seg : "", autor: c.me.nome, em: now() };
    await put(c.org, "orc", o); await aud(c, "Orçamento " + p.decisao, "OR " + o.num + " V" + x.n, p.canal);
  },
  async "func.guardar"(c: any, p: any) {
    need(c, "admin"); const email = String(p.email || "").trim().toLowerCase(), perfis = ["admin", "controlo", "tecnico"].filter(k => p[k]);
    if (!p.nome || !email.includes("@")) throw E(422, "Indica o nome e um email válido.", "email"); if (!perfis.length) throw E(422, "Escolhe pelo menos um perfil.");
    const fs = await all(c.org, "func"); if (fs.some((f: any) => f.email == email && f.id != p.id)) throw E(409, "Já existe um funcionário com este email.", "email");
    const a = fs.find((f: any) => f.id == p.id), ativo = !p.inativo;
    if (a?.id == c.me.id && (!perfis.includes("admin") || !ativo)) throw E(409, "Não podes retirar a tua própria administração.");
    const f: any = { ...(a || { id: nid() }), nome: p.nome, email, perfis, ativo };
    if (p.hdias && !(p.hde && p.hde < p.hate)) throw E(422, "Indica um horário válido.", "hde");
    f.horario = p.hdias ? { dias: [1, 2, 3, 4, 5, 6, 0].slice(0, +p.hdias), de: p.hde, ate: p.hate, pd: p.pde && p.pate > p.pde ? p.pde : "", pa: p.pate || "" } : null;
    if (!(await sql`select 1 from conta where email=${email}`).length && (!a || a.email != email)) f.convite = String(100000 + Math.floor(Math.random() * 9e5));
    await put(c.org, "func", f); if (!ativo) await sql`delete from sess where org=${c.org} and func=${f.id}`;
    await aud(c, a ? "Acesso alterado" : "Funcionário criado", f.nome, perfis.join(", ") + (ativo ? "" : " · desativado"));
  },
  async "func.revogar"(c: any, p: any) {
    need(c, "admin"); if (!p.motivo) throw E(422, "Indica o motivo.", "motivo"); const f = await get(c.org, "func", p.id);
    await sql`delete from sess where org=${c.org} and func=${p.id}`; await aud(c, "Sessões revogadas", f.nome, p.motivo);
  },
  async "aus.guardar"(c: any, p: any) { need(c, "controlo", "admin"); if (!p.func || !p.de || !p.ate || p.ate < p.de) throw E(422, "Indica o técnico e um período válido.", "de"); await put(c.org, "aus", { id: nid(), func: p.func, de: p.de, ate: p.ate, motivo: p.motivo || "Ausência" }) },
  async "aus.apagar"(c: any, p: any) { need(c, "controlo", "admin"); await sql`delete from doc where org=${c.org} and tipo='aus' and id=${p.id}` },
  async "regras.guardar"(c: any, p: any) {
    need(c, "admin"); if (!p.nome) throw E(422, "Indica o nome da empresa.", "nome"); const o = await get("*", "org", c.org);
    Object.assign(o, { nome: p.nome, fuso: p.fuso || "Europe/Lisbon", regras: { fotos: +p.fotos || 0, assin: !!p.assin, catalogo: p.catalogo || "", ditado: !!p.ditado, custoHora: +p.custoHora || 0 } }); await put("*", "org", o); await aud(c, "Regras da organização alteradas", o.nome);
  },
  async "edoc.guardar"(c: any, p: any) {
    need(c, "controlo", "admin"); const e = await get(c.org, "equip", p.equip); if (!e) throw E(404, "Equipamento não encontrado.");
    if (!p.dados || p.dados.length > 7e6) throw E(422, "Escolhe um ficheiro até 5 MB.", "nome");
    if (p.tipo == "foto") await sql`delete from doc where org=${c.org} and tipo='edoc' and d->>'equip'=${e.id} and d->>'tipo'='foto'`;
    await put(c.org, "edoc", { id: nid(), equip: e.id, tipo: p.tipo == "foto" ? "foto" : "doc", nome: p.nome || "Documento", privado: !!p.privado, dados: p.dados, autor: c.me.nome, em: now() });
  },
  async "edoc.ver"(c: any, p: any) { const d = await get(c.org, "edoc", p.id); if (!d || (d.privado && !c.me.perfis.some((x: string) => x != "tecnico"))) throw E(404, "Documento não disponível."); return d },
  async "edoc.apagar"(c: any, p: any) { need(c, "controlo", "admin"); await sql`delete from doc where org=${c.org} and tipo='edoc' and id=${p.id}` },
  async "art.guardar"(c: any, p: any) { need(c, "controlo", "admin"); if (!p.nome) throw E(422, "Indica o nome do artigo.", "nome"); await put(c.org, "art", { ...(p.id ? await get(c.org, "art", p.id) : { id: nid() }), nome: p.nome, ref: p.ref, custo: +p.custo || 0 }) },
  async "stock.mover"(c: any, p: any) {
    need(c, "controlo", "admin"); const q = +p.q, mv = await all(c.org, "mov"), a = await get(c.org, "art", p.art);
    if (!a) throw E(422, "Escolhe o artigo.", "art"); if (!(q > 0)) throw E(422, "Indica uma quantidade positiva.", "q");
    const s = (t: string, tec?: string) => mv.filter((m: any) => m.art == p.art && m.tipo == t && (!tec || m.tec == tec)).reduce((x: number, m: any) => x + m.q, 0);
    const d: any = { id: nid(), art: p.art, tipo: p.tipo, q, tec: "", autor: c.me.nome, em: now() };
    if (p.tipo == "entrega" || p.tipo == "devolucao") {
      if (!p.tec) throw E(422, "Escolhe o técnico da viatura.", "tec"); d.tec = p.tec;
      const arm = s("entrada") - s("entrega") + s("devolucao"), van = s("entrega", p.tec) - s("aplicacao", p.tec) - s("devolucao", p.tec);
      if (p.tipo == "entrega" && q > arm) throw E(409, "O armazém só tem " + arm + ".", "q");
      if (p.tipo == "devolucao" && q > van) throw E(409, "A viatura só tem " + van + ".", "q");
    } else if (p.tipo == "reserva") {
      const n = (await all(c.org, "nota")).find((x: any) => x.num == +p.num && ["rascunho", "aberta", "progresso"].includes(x.estado));
      if (!n) throw E(422, "Indica o número de uma nota ativa.", "num"); d.nota = n.id;
    } else if (p.tipo != "entrada") throw E(400, "Movimento desconhecido.");
    await put(c.org, "mov", d); await aud(c, "Stock: " + p.tipo, q + " × " + a.nome);
  },
  async "sol.guardar"(c: any, p: any) {
    need(c, "controlo", "admin"); const v = await get(c.org, "vis", p.vis), n = v && await get(c.org, "nota", v.nota), e = n && await get(c.org, "equip", n.equip);
    if (!e || v.tipo != "conclusao" || !n.cat) throw E(422, "Só uma conclusão de uma nota com categoria e componente pode ser validada.");
    if (await get(c.org, "sol", v.id)) throw E(409, "Esta solução já está validada."); if (!p.texto) throw E(422, "Descreve a solução.", "texto");
    await put(c.org, "sol", { id: v.id, marca: e.marca, modelo: e.modelo, cat: n.cat, comp: n.comp, texto: p.texto, nota: n.num, autor: v.autor, validou: c.me.nome, em: now() });
    await aud(c, "Solução validada", e.modelo + " · " + n.cat + " · " + n.comp);
  },
  async "sol.apagar"(c: any, p: any) { need(c, "controlo", "admin"); await sql`delete from doc where org=${c.org} and tipo='sol' and id=${p.id}` },
  async exportar(c: any) { need(c, "admin"); await aud(c, "Cópia de segurança exportada", c.o.nome); return { nexo: 1, em: now(), org: c.o.nome, docs: await sql`select tipo,id,d from doc where org=${c.org}` } },
  async importar(c: any, p: any) {
    need(c, "admin"); if (!p.copia?.nexo || !Array.isArray(p.copia.docs)) throw E(422, "O ficheiro não é uma cópia do Nexo.");
    if ((await all(c.org, "nota")).length) throw E(409, "Uma cópia só pode ser reposta numa empresa sem notas. Regista uma empresa nova para a reposição.");
    for (const x of p.copia.docs) {
      if (x.tipo == "func") { x.d.ativo = false; delete x.d.convite; if (x.d.email == c.me.email) x.d.email = "" }
      await sql`insert into doc(org,tipo,id,d) values(${c.org},${x.tipo},${x.id},${J(x.d)}::text::jsonb) on conflict(org,tipo,id) do update set d=excluded.d`;
    }
    await aud(c, "Cópia de segurança reposta", p.copia.org, p.copia.docs.length + " registos de " + p.copia.em.slice(0, 10)); return { n: p.copia.docs.length };
  },
  async "aviso.lido"(c: any, p: any) { const a = await get(c.org, "aviso", p.id); if (a && !a.lido) { a.lido = true; await put(c.org, "aviso", a) } },
  async auditoria(c: any) { need(c, "admin"); return { aud: (await all(c.org, "aud")).sort((a: any, b: any) => a.em < b.em ? 1 : -1).slice(0, 200) } },
  async pesquisa(c: any, p: any) {
    const k = norm(p.serie); if (!k) throw E(422, "Indica o número de série.", "serie");
    const eq = (await all(c.org, "equip")).filter((e: any) => e.norm == k), nota = await all(c.org, "nota"), vis = await all(c.org, "vis"), out = [];
    for (const { fatura, ...e } of eq) { const l = await get(c.org, "local", e.local), ns = nota.filter((n: any) => n.equip == e.id && !["cancelada", "rascunho"].includes(n.estado)); out.push({ ...e, onde: l ? (await get(c.org, "cli", l.cli))?.nome + " · " + (l.localidade || l.morada) : "Por validar", hist: ns.map((n: any) => ({ num: n.num, criada: n.criada, cat: n.cat, comp: n.comp, pedido: n.pedido, vis: vis.filter((v: any) => v.nota == n.id && v.est != "rever").map((v: any) => ({ autor: v.autor, ini: v.ini, feito: v.feito, tipo: v.tipo })) })) }) }
    return { equip: out };
  },
  async sair(c: any, p: any, tok: string) { await sql`delete from sess where tok=${tok}` },
};

async function demo(org: string, eu: string) {
  const o = await get("*", "org", org); o.regras.catalogo = "Alimentação de papel: Gaveta 1, Gaveta 2, Rolos, Separador\nFixação: Fusor\nImagem: Tambor, Toner\nOutro: Geral"; await put("*", "org", o);
  const f: any = {}; for (const [k, n] of [["mc", "Miguel Costa"], ["as", "Ana Silva"], ["lr", "Luís Reis"]]) { f[k] = nid(); await put(org, "func", { id: f[k], nome: n, email: n.toLowerCase().replace(" ", ".").replace("í", "i") + "." + org.slice(0, 5) + "@exemplo.pt", perfis: ["tecnico"], ativo: true, convite: String(100000 + Math.floor(Math.random() * 9e5)) }) }
  const L: any = {}; for (const [n, m, l] of [["Clínica do Minho", "Rua da Estação, 18", "Monção"], ["Papelaria Central", "Largo da Feira, 4", "Valença"], ["Hotel do Parque", "Av. do Parque, 120", "Melgaço"], ["Farmácia Nova", "Rua Direita, 31", "Monção"], ["Oficina Lima", "Zona Industrial, Lote 7", "Valença"]]) { const c = nid(); L[n] = nid(); await put(org, "cli", { id: c, nome: n }); await put(org, "local", { id: L[n], cli: c, morada: m, localidade: l, contacto: "Receção" }) }
  const eq = nid(); await put(org, "equip", { id: eq, marca: "Xerox", modelo: "C505", serie: "X5C-78421", norm: "X5C-78421", local: L["Clínica do Minho"], fatura: "FT 2024/103", venda: "2024-05-06", cobertura: "Por confirmar", preto: "42100", cor: "8250", mov: [{ em: "2024-05-06T10:00:00.000Z", local: L["Clínica do Minho"], autor: "Exemplo" }] });
  for (const [m, md, s, l] of [["Brother", "MFC-L8690", "0BR-55120", "Papelaria Central"], ["HP", "LaserJet M428", "HPL-90211", "Hotel do Parque"]]) await put(org, "equip", { id: nid(), marca: m, modelo: md, serie: s, norm: s, local: L[l], cobertura: "Por confirmar", mov: [] });
  for (const [num, dia, quem, cat, comp, ped, feito] of [[971, "2026-11-12", "Ana Silva", "Alimentação de papel", "Gaveta 2", "Encravamento na gaveta 2.", "Limpeza dos rolos de alimentação e teste de impressão."], [812, "2026-09-18", "Miguel Costa", "Alimentação de papel", "Gaveta 2", "Papel não é puxado na gaveta 2.", "Substituição do separador da gaveta 2."], [601, "2026-07-03", "Luís Reis", "Fixação", "Fusor", "Folhas saem manchadas.", "Substituição do fusor."]] as any[]) {
    const id = nid(); await put(org, "nota", { id, num, equip: eq, local: L["Clínica do Minho"], pedido: ped, cat, comp, estado: "faturada", resp: ({ "Ana Silva": f.as, "Miguel Costa": f.mc, "Luís Reis": f.lr } as any)[quem], criada: dia + "T09:00:00.000Z", autor: "Exemplo", resultado: "Reparada", concluida: dia + "T11:00:00.000Z", fin: { decisao: "Faturada", ref: "FT 2026/" + num, data: dia, autor: "Exemplo", hist: [] } });
    await put(org, "vis", { id: nid(), nota: id, num: 1, autor: quem, tipo: "conclusao", ini: dia + "T09:30", min: 40, feito, resultado: "Reparada", material: [], provas: {}, recebida: dia + "T11:00:00.000Z", est: "aceite" });
  }
  await sql`insert into doc(org,tipo,id,d) values(${org},'seq','ns','{"n":47}'::jsonb)`;
}

const MANIFEST = J({ name: "Nexo · Notas de serviço", short_name: "Nexo", start_url: "/", display: "standalone", background_color: "#F3F7F9", theme_color: "#007D78", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }] });
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#007D78"/><path d="M150 380V132h52l110 160V132h50v248h-52L200 220v160z" fill="#fff"/></svg>';
const SW = "const C='nexo-3';self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(['/','/icon.svg','/manifest.json'])))});self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));self.addEventListener('fetch',e=>{if(e.request.method!='GET')return;e.respondWith(fetch(e.request).then(r=>{const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('/'))))});";

Bun.serve({
  port: +(Bun.env.PORT || 3000), maxRequestBodySize: 6e7,
  async fetch(q) {
    const u = new URL(q.url);
    if (u.pathname == "/api" && q.method == "POST") {
      try {
        const p = await q.json(), tok = q.headers.get("authorization") || "";
        for (const k in p) if (typeof p[k] == "string") p[k] = p[k].trim();
        if (PUB[p.a]) return Response.json(await PUB[p.a](p, q.headers.get("user-agent") || ""));
        const s = (await sql`select org,func from sess where tok=${tok} and ate>now()`)[0]; if (!s) throw E(401, "Sessão inválida ou expirada.");
        await sql`update sess set visto=now() where tok=${tok} and (visto is null or visto<now()-interval '1 minute')`;
        const me = await get(s.org, "func", s.func); if (!me?.ativo) throw E(401, "O teu acesso foi retirado.");
        if (!H[p.a]) throw E(404, "Ação desconhecida.");
        return Response.json((await H[p.a]({ org: s.org, me, o: await get("*", "org", s.org) }, p, tok)) ?? { ok: 1 });
      } catch (e: any) {
        if (!(e instanceof Er)) console.error(e);
        return Response.json({ erro: e instanceof Er ? e.message : "Erro interno. Nada foi alterado; tenta de novo.", campo: e.campo }, { status: e.s || 500 });
      }
    }
    if (u.pathname == "/sw.js") return new Response(SW, { headers: { "content-type": "text/javascript", "cache-control": "no-cache" } });
    if (u.pathname == "/manifest.json") return new Response(MANIFEST, { headers: { "content-type": "application/manifest+json" } });
    if (u.pathname == "/icon.svg") return new Response(ICON, { headers: { "content-type": "image/svg+xml" } });
    if (u.pathname == "/saude") return new Response("ok");
    if (u.pathname == "/.well-known/assetlinks.json") return new Response(Bun.env.ASSETLINKS || "[]", { headers: { "content-type": "application/json" } });
    return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
  },
});

var HTML = String.raw`<!doctype html><html lang="pt-PT"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#007D78"><link rel="manifest" href="/manifest.json"><link rel="icon" href="/icon.svg"><title>Nexo · Notas de serviço</title><style>
*{box-sizing:border-box}body{margin:0;background:#F3F7F9;color:#10282E;font:14px/1.45 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-variant-numeric:tabular-nums}
h1{font-size:28px;line-height:36px;margin:0 0 16px;letter-spacing:-.5px}h2{font-size:17px;line-height:24px;margin:0 0 8px}h3{font-size:13px;margin:16px 0 4px;color:#006962}p{margin:4px 0}
a{color:#006962;font-weight:600;text-decoration:none;cursor:pointer}a:hover{text-decoration:underline}.mu{color:#52656B;font-size:13px}
button{font:600 14px/1 inherit;font-family:inherit;min-height:40px;padding:0 16px;border-radius:10px;border:1px solid #B9C8CC;background:#fff;color:#006962;cursor:pointer}
button.p{background:#007D78;border-color:#007D78;color:#fff}button.p:active{background:#005F5B}button:disabled{opacity:.55}button.sel{background:#E4F6F4;border-color:#007D78}
:focus-visible{outline:2px solid #11689B;outline-offset:2px}
input,select,textarea{font:inherit;width:100%;min-height:40px;padding:8px 10px;border:1px solid #B9C8CC;border-radius:10px;background:#fff;color:#10282E}
label{display:block;font-weight:600;font-size:13px;margin:12px 0 4px}.err{color:#A3261D;font-size:13px;font-weight:600}
.card{background:#fff;border:1px solid #DCE6E8;border-radius:14px;padding:16px;margin-bottom:12px}.card.sel{border-color:#007D78;background:#E4F6F4}.clk{cursor:pointer}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.sp{justify-content:space-between}.g{display:grid;gap:16px}
.chip{display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;border-radius:99px;white-space:nowrap;background:#E9EDEE;color:#505B64}
.e-aberta{background:#FBEAE7;color:#A53E35}.e-progresso{background:#E4F6F4;color:#006C68}.e-concluida{background:#E3F2E7;color:#21663D}.e-faturada{background:#EEE9F6;color:#644797}
.warn{background:#FFF4DD;color:#864B0A;border-radius:14px;padding:12px 14px;margin:12px 0}.info{background:#E4F6F4;border-radius:14px;padding:12px 14px;margin:12px 0}
.bar{background:#10282E;color:#fff;padding:10px 16px;font-weight:600;display:flex;gap:12px;align-items:center;justify-content:space-between}
.top{background:#fff;border-bottom:1px solid #DCE6E8;min-height:64px;padding:8px 24px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.top a{padding:10px 12px;border-radius:10px;color:#10282E}.top a.at{background:#E4F6F4;color:#006962}
.logo{font-size:22px;font-weight:700;letter-spacing:-.5px;margin-right:16px}.logo b{color:#007D78}
main{padding:24px;max-width:1500px;margin:auto}.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;align-items:start}
.duo{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:24px;align-items:start}@media(max-width:1180px){.duo{grid-template-columns:1fr}}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:12px;color:#52656B;padding:8px}td{padding:10px 8px;border-top:1px solid #DCE6E8;vertical-align:top}tr.clk:hover{background:#F3F7F9}.tw{overflow-x:auto}
.bg{position:fixed;inset:0;background:#10282E88;display:flex;align-items:center;justify-content:center;padding:16px;z-index:9;overflow:auto}.dlg{background:#fff;border-radius:18px;padding:24px;width:100%;max-width:480px;max-height:96vh;overflow:auto}
.av{width:36px;height:36px;border-radius:99px;background:#E4F6F4;color:#006962;font-weight:700;display:inline-flex;align-items:center;justify-content:center;font-size:13px;flex:none}
.t{font-size:16px;line-height:24px}.t main{padding:16px 16px 96px;max-width:600px}.t h1{font-size:26px;line-height:32px}.t h2{font-size:19px}.t button{min-height:52px;font-size:16px}.t input,.t select,.t textarea{min-height:48px;font-size:16px}
.t .hora{font-size:34px;line-height:40px;font-weight:700}.nav{position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #DCE6E8;display:grid;grid-template-columns:repeat(3,1fr)}.nav a{min-height:60px;display:flex;align-items:center;justify-content:center;color:#52656B}.nav a.at{color:#006962;box-shadow:inset 0 3px #007D78}
@media print{.top,.bar,.np,.nav{display:none!important}body{background:#fff}main{padding:0}.card{border:0}}
.th{display:flex;gap:8px;flex-wrap:wrap}.th img{width:84px;height:84px;object-fit:cover;border-radius:10px;border:1px solid #DCE6E8}canvas.as{width:100%;height:150px;border:1px dashed #52656B;border-radius:10px;background:#fff;touch-action:none}
@media(prefers-reduced-motion:no-preference){button,a,.card{transition:background .18s,border-color .18s}}
</style></head><body><div id="app"></div><script>
var $=function(s){return document.querySelector(s)},LS=localStorage,S=null,Q=[],tok=LS.nxTok||'',modo=LS.nxModo||'',on=true,ocup=0,sel=null,F={q:'',tec:'',est:''},dia='',db=null,toast='',pesq=null,aud=null,NV={};
function nrm(s){if(s)['art','mov','sol','edoc'].forEach(function(k){s[k]=s[k]||[]});return s}
try{S=nrm(JSON.parse(LS.nxS||'null'))}catch(e){}
var MES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'],DS=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
var EST={rascunho:['Por atribuir','◌'],aberta:['Aberta','○'],progresso:['Em progresso','◷'],concluida:['Concluída','✓'],faturada:['Faturada','▤'],cancelada:['Cancelada','⊘']};
var MOT={material:'Aguarda material',atraso:'Atraso',orcamento:'Aguarda orçamento',cliente:'Aguarda cliente',fabricante:'Aguarda fabricante',outro:'Outro motivo'};
function h(t,a){var p=t.split('.'),e=document.createElement(p[0]||'div'),i=1,val;if(p.length>1)e.className=p.slice(1).join(' ');if(a&&typeof a=='object'&&!a.nodeType&&!Array.isArray(a)){for(var k in a){if(k.slice(0,2)=='on')e[k]=a[k];else if(k=='value')val=a[k];else if(a[k]!=null&&a[k]!==false)e.setAttribute(k,a[k])}i=2}for(;i<arguments.length;i++)ap(e,arguments[i]);if(val!=null)e.value=val;if(e.onclick&&(p[0]=='a'&&!e.getAttribute('href')||/(^| )clk( |$)/.test(e.className))){e.tabIndex=0;if(p[0]!='tr')e.setAttribute('role','button');e.onkeydown=function(v){if(v.key=='Enter'){v.preventDefault();e.click()}}}return e}
function ap(e,c){if(c==null||c===false||c==='')return;if(Array.isArray(c))c.forEach(function(x){ap(e,x)});else e.appendChild(c.nodeType?c:document.createTextNode(c))}
function agora(){var d=new Date();return new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,16)}
function fd(s){return s?+s.slice(8,10)+' '+MES[+s.slice(5,7)-1]+(s.slice(0,4)!=agora().slice(0,4)?' '+s.slice(0,4):''):'—'}
function fh(s){return s&&s.length>10?s.slice(11,16):''}function fdh(s){return fd(s)+(fh(s)?' · '+fh(s):'')}
function fm(m){m=+m||0;return m<60?m+' min':Math.floor(m/60)+' h '+('0'+m%60).slice(-2)+' min'}
function g(t,id){return (S[t]||[]).find(function(x){return x.id==id})||{}}
function cli(n){return g('cli',g('local',n.local).cli).nome||'Cliente por validar'}function loc(n){return g('local',n.local)}
function eqn(e){return e.id?(e.marca?e.marca+' ':'')+e.modelo:'—'}function ini2(s){return (s||'?').split(' ').map(function(x){return x[0]}).slice(0,2).join('').toUpperCase()}
function TS(s){return Date.parse(s.slice(0,16)+':00Z')}
function saldo(art,onde){var q=0;S.mov.forEach(function(m){if(m.art!=art)return;if(onde=='arm')q+=m.tipo=='entrada'||m.tipo=='devolucao'?m.q:m.tipo=='entrega'?-m.q:0;else if(m.tec==onde)q+=m.tipo=='entrega'?m.q:m.tipo=='aplicacao'||m.tipo=='devolucao'?-m.q:0});return q}
var FC={};
function fotoEq(e,st){var d=S.edoc.filter(function(x){return x.equip==e.id&&x.tipo=='foto'})[0];if(!d)return null;var im=h('img',{alt:'Fotografia de '+eqn(e),style:st||'width:120px;height:90px;object-fit:contain;background:#F3F7F9;border-radius:10px'}),k='nxF'+d.id;try{FC[d.id]=FC[d.id]||LS[k]}catch(x){}
 if(FC[d.id])im.src=FC[d.id];else api('edoc.ver',{id:d.id}).then(function(r){FC[d.id]=r.dados;im.src=r.dados;try{LS[k]=r.dados}catch(x){}}).catch(function(){});return im}
function docsEq(e,gerir){return S.edoc.filter(function(x){return x.equip==e.id&&x.tipo=='doc'}).map(function(d){return h('div.row.sp',h('a',{onclick:function(){api('edoc.ver',{id:d.id}).then(function(r){var a=h('a',{href:r.dados,download:r.nome});document.body.appendChild(a);a.click();a.remove()}).catch(falha)}},d.nome+(d.privado?' · só controlo':'')),gerir&&h('a',{onclick:function(){run('edoc.apagar',{id:d.id})}},'Remover'))})}
function contratoRever(e){return !!e.contratoAte&&e.contratoAte<=new Date(Date.now()+30*864e5).toISOString().slice(0,10)}
function urg(n){return n.prio=='urgente'?h('span.chip.e-aberta','! Urgente'):null}
function prazoEl(n){if(!n.prazo||['rascunho','aberta','progresso'].indexOf(n.estado)<0)return null;var h0=agora().slice(0,10),am=new Date(Date.now()+864e5).toISOString().slice(0,10);return h('span.chip'+(n.prazo<=am?'.e-aberta':''),n.prazo<h0?'Prazo ultrapassado · '+fd(n.prazo):n.prazo==h0?'Prazo: hoje':n.prazo==am?'Prazo: amanhã':'Prazo '+fd(n.prazo))}
function revDe(n){var vs=visDe(n).filter(function(v){return v.est=='aceite'});return vs.length+vs.filter(function(v){return v.corrigida}).length+(n.reab||[]).length}
function chip(n){var e=EST[n.estado]||['?',''];return h('span.chip.e-'+n.estado,e[1]+' '+e[0])}
function tem(p){return S.eu.perfis.indexOf(p)>=0}function ctl(){return tem('controlo')||tem('admin')}
function visDe(n){return S.vis.filter(function(v){return v.nota==n.id}).sort(function(a,b){return a.ini<b.ini?-1:1})}
function marcDe(n,e){return S.marc.filter(function(m){return m.nota==n.id&&(!e||m.est==e)}).sort(function(a,b){return a.ini<b.ini?-1:1})}
function prox(n){return marcDe(n,'confirmada').filter(function(m){return m.ini.slice(0,10)>=agora().slice(0,10)})[0]||marcDe(n,'confirmada').pop()}
function go(x){if(location.hash==x)render();else location.hash=x}
function falha(e){toast=e.s?e.message:'Sem ligação. Nada foi gravado. Tenta de novo quando tiveres rede.';render()}
function run(a,p){return api(a,p).then(sync).catch(falha)}
// fila local (IndexedDB) e sincronização
function idb(){return new Promise(function(ok){var r=indexedDB.open('nexo',1);r.onupgradeneeded=function(){r.result.createObjectStore('q',{keyPath:'op'})};r.onsuccess=function(){db=r.result;var q=db.transaction('q').objectStore('q').getAll();q.onsuccess=function(){Q=q.result.sort(function(a,b){return a.em<b.em?-1:1});ok()}};r.onerror=function(){ok()}})}
function qput(x){if(Q.indexOf(x)<0)Q.push(x);return new Promise(function(ok,no){if(!db)return ok();var t=db.transaction('q','readwrite');t.objectStore('q').put(x);t.oncomplete=ok;t.onerror=function(){no(new Error('Sem espaço no telemóvel para guardar. Liberta espaço e tenta de novo.'))}})}
function qdel(x){Q=Q.filter(function(y){return y!=x});if(db)db.transaction('q','readwrite').objectStore('q').delete(x.op)}
function meus(){return Q.filter(function(x){return S&&x.org==S.org.id&&x.func==S.eu.id})}
function pend(id){return meus().filter(function(x){return x.nota==id&&x.a=='vis.enviar'&&x.est!='recebido'})[0]}
var enviando=false;function envia(){if(enviando||!S)return Promise.resolve();enviando=true;var l=meus().filter(function(x){return x.est=='por enviar'});
 return l.reduce(function(pr,x){return pr.then(function(){return api(x.a,x.p).then(function(r){x.est=r.est=='rever'?'rever':'recebido';x.msg=r.conflito||'';x.rec=agora();return qput(x)},function(e){if(!e.s)throw e;if(e.s==401)throw e;x.est='falhou';x.msg=e.message;x.campo=e.campo;return qput(x)})})},Promise.resolve()).then(function(){enviando=false;meus().forEach(function(x){if(x.est=='recebido'&&x.rec<new Date(Date.now()-2*864e5).toISOString())qdel(x)})},function(e){enviando=false;throw e})}
function sync(){if(!tok)return Promise.resolve();return envia().then(function(){return api('estado')}).then(function(s){var velho=S;on=true;S=nrm(s);S.em=agora();try{LS.nxS=JSON.stringify(s)}catch(e){}
  if(velho&&velho.org.id==s.org.id)s.aviso.forEach(function(a){if(!a.lido&&!velho.aviso.some(function(b){return b.id==a.id}))notifica(a)});render(1)})
 .catch(function(e){if(e.s==401){sair('O teu acesso foi retirado ou a sessão expirou. O trabalho por enviar continua guardado neste dispositivo. Pede ajuda ao administrador.')}else{on=!!e.s;render(1)}})}
function notifica(a){try{if(window.Notification&&Notification.permission=='granted'){var n=new Notification(a.tipo,{body:a.txt,tag:a.id});n.onclick=function(){if(window.nexoDesktop)nexoDesktop.mostrar();window.focus();abreAviso(a)}}}catch(e){}}
function abreAviso(a){api('aviso.lido',{id:a.id}).catch(function(){});a.lido=true;if(g('nota',a.nota).id)go((modo=='t'?'#/n/':'#/nota/')+a.nota);else{toast='Já não tens acesso a esta nota.';render()}}
function sair(m){if(tok&&!m)api('sair').catch(function(){});tok='';S=null;delete LS.nxTok;delete LS.nxS;toast=m||'';location.hash='';render()}
// formulários
function form(cs,fn,ok,vals,cancel){var er=h('div.err',{role:'alert',style:'margin-top:8px'}),b=h('button.p',{type:'submit'},ok||'Guardar'),f;
 return f=h('form',{onsubmit:function(ev){ev.preventDefault();er.textContent='';var o={};cs.forEach(function(c){var e=f.querySelector('#f_'+c.k);o[c.k]=c.t=='check'?e.checked:e.value.trim();f.querySelector('#f_'+c.k+'_e').textContent=''});b.disabled=true;
  Promise.resolve().then(function(){return fn(o)}).then(function(){b.disabled=false},function(e){b.disabled=false;var m=e.s?e.message:'Sem ligação. Nada foi gravado e o que escreveste mantém-se. Tenta de novo.',x=e.campo&&f.querySelector('#f_'+e.campo+'_e');if(x){x.textContent=m;f.querySelector('#f_'+e.campo).focus()}else er.textContent=m})}},
  cs.map(function(c){return campo(c,vals||{})}),er,h('div.row',{style:'margin-top:16px;justify-content:flex-end'},cancel&&h('button',{type:'button',onclick:cancel},'Cancelar'),b))}
function dlg(t,cs,fn,ok,vals,intro){ocup++;function fecha(){ocup--;bg.remove()}var bg=h('div.bg',h('div.dlg',{role:'dialog','aria-modal':'true','aria-label':t},h('h2',t),intro,form(cs,function(v){return Promise.resolve(fn(v)).then(function(){fecha();return sync()})},ok,vals,fecha)));bg.onkeydown=function(v){if(v.key=='Escape')fecha()};document.body.appendChild(bg);var i=bg.querySelector('input,select,textarea');if(i)i.focus()}
function act(a,base,t,cs,ok,vals,intro){dlg(t,cs,function(v){return api(a,Object.assign({},base,v))},ok,vals,intro)}
function marcCampos(){return [{k:'tec',l:'Técnico responsável',t:'select',o:tecs()},{k:'ini',l:'Dia e início',t:'datetime-local'},{k:'dur',l:'Duração prevista (min)',t:'number',v:45},{k:'desl',l:'Deslocação prevista (min)',t:'number',v:0},{k:'ajud',l:'Segundo técnico (opcional)',t:'select',o:tecs('Nenhum')},{k:'forcar',l:'Marcar mesmo fora do horário habitual ou na pausa',t:'check'}]}
function tecs(v){return [['',v||'Escolher técnico']].concat(S.func.filter(function(f){return f.ativo&&f.perfis.indexOf('tecnico')>=0}).map(function(f){return [f.id,f.nome]}))}
function dl(a,b){return [h('h3',a),h('div',b)]}
// entrada
// ===== CONTROLO =====
function estadoBar(){var n=meus().filter(function(x){return x.est!='recebido'}).length;return [toast&&h('div.bar',{role:'alert'},h('span',toast),h('button',{onclick:function(){toast='';render()}},'Fechar')),!on&&h('div.bar',h('span',modo=='t'?'Sem rede · Guardado no telemóvel':'Sem ligação. Os dados podem estar desatualizados e as gravações estão bloqueadas.'),h('button',{onclick:sync},'Tentar de novo')),modo=='t'&&n?h('div.warn.clk',{style:'margin:0;border-radius:0',onclick:function(){go('#/fila')}},'☁ '+n+' por enviar · ver fila'):null]}
function shellC(r,c){var nl=S.aviso.filter(function(a){return !a.lido}).length,dv=S.vis.filter(function(v){return v.est=='rever'}).length,L=[['agenda','Agenda'],['quadro','Quadro'],['lista','Lista'],['clientes','Clientes'],['equipa','Equipa']];
 return [h('div.top',h('div.logo',h('b','N'),' Nexo'),L.map(function(l){return h('a'+(r==l[0]?'.at':''),{href:'#/'+l[0]},l[1])}),
  h('select',{style:'width:auto','aria-label':'Mais módulos',onchange:function(){go('#/'+this.value)}},[['','Mais…'],['equips','Equipamentos'],['stock','Stock por viatura'],['diverg','Divergências'+(dv?' ('+dv+')':'')],['analise','Operação e análise'],['org','Organização e regras']].map(function(o){return h('option',{value:o[0]},o[1])})),
  h('input',{style:'width:200px;margin-left:auto',placeholder:'Procurar nota, cliente ou série','aria-label':'Pesquisa global',value:F.q,onchange:function(){F.q=this.value;go('#/lista')}}),
  h('a'+(r=='avisos'?'.at':''),{href:'#/avisos','aria-label':'Avisos'},'🔔'+(nl?' '+nl:'')),h('button.p',{onclick:function(){go('#/nova')}},'+ Nova nota'),
  h('select',{style:'width:auto','aria-label':'Conta',onchange:function(){if(this.value=='t'){modo=LS.nxModo='t';go('#/')}else if(this.value=='s')sair()}},h('option',{value:''},ini2(S.eu.nome)+' · '+S.org.nome),tem('tecnico')&&h('option',{value:'t'},'Mudar para Técnico'),h('option',{value:'s'},'Terminar sessão'))),estadoBar(),h('main',c)]}
function filtra(n){var e=g('equip',n.equip),q=F.q.toLowerCase();return (!F.tec||n.resp==F.tec)&&(!F.est||(F.est=='porfat'?n.estado=='concluida'&&!n.fin:n.estado==F.est))&&(!q||(String(n.num)+' '+cli(n)+' '+e.serie+' '+e.modelo+' '+(g('func',n.resp).nome||'')+' '+n.pedido).toLowerCase().indexOf(q)>=0)}
function filtros(est){return h('div.row',{style:'margin-bottom:16px'},h('select',{style:'width:auto','aria-label':'Técnico',value:F.tec,onchange:function(){F.tec=this.value;render()}},tecs().map(function(o){return h('option',{value:o[0]},o[0]?o[1]:'Todos os técnicos')})),
 est&&h('select',{style:'width:auto','aria-label':'Estado',value:F.est,onchange:function(){F.est=this.value;render()}},[['','Todas as notas'],['rascunho','Por atribuir'],['aberta','Abertas'],['progresso','Em progresso'],['concluida','Concluídas'],['porfat','Por faturar'],['faturada','Faturadas'],['cancelada','Canceladas']].map(function(o){return h('option',{value:o[0]},o[1])})),
 (F.q||F.tec||F.est)&&h('button',{onclick:function(){F={q:'',tec:'',est:''};render()}},'Remover filtros'))}
function cartao(n){var m=prox(n),l=loc(n);return h('div.card.clk'+(sel==n.id?'.sel':''),{tabindex:0,onclick:function(){sel=n.id;if(innerWidth<1180)go('#/nota/'+n.id);else render()},onkeydown:function(e){if(e.key=='Enter')this.onclick()}},
 h('div.row.sp',h('b',m?fd(m.ini)+' · '+fh(m.ini):'Sem horário'),n.estado=='concluida'&&!n.fin&&h('span.chip','Por faturar')),h('div.row',urg(n),prazoEl(n)),h('div',{style:'font-weight:600'},cli(n)),h('div.mu',l.localidade||l.morada),n.estado=='progresso'&&h('div.mu',{style:'color:#006C68'},(MOT[n.motivo]||'')+(n.falta?' · '+n.falta:'')),
 h('div.row',{style:'margin-top:8px'},n.resp&&h('span.av',ini2(g('func',n.resp).nome)),h('span.mu','NS '+n.num)))}
function api(a,p){return fetch('/api',{method:'POST',headers:{'content-type':'application/json',authorization:tok},body:JSON.stringify(Object.assign({a:a},p||{}))}).then(function(r){return r.json().then(function(j){if(!r.ok){var e=new Error(j.erro||'Erro');e.s=r.status;e.campo=j.campo;throw e}return j})})}
function campo(c,vals){var id='f_'+c.k,v=vals[c.k]!=null?vals[c.k]:(c.v!=null?c.v:''),e;
 if(c.t=='select')e=h('select',{id:id},c.o.map(function(o){return h('option',{value:o[0]},o[1])}));else if(c.t=='area')e=h('textarea',{id:id,rows:3});
 else if(c.t=='check'){e=h('input',{id:id,type:'checkbox',style:'width:auto;min-height:0'});e.checked=!!v;return h('div',h('label.row',{style:'font-weight:400'},e,c.l),h('div.err',{id:id+'_e'}))}
 else e=h('input',{id:id,type:c.t||'text',placeholder:c.ph,autocomplete:c.t=='password'?'current-password':'off'});
 if(c.t!='select'||v!=='')e.value=v;return h('div',h('label',{for:id},c.l),e,c.d&&h('div.mu',c.d),h('div.err',{id:id+'_e'}))}
function entrada(){var m=location.hash.slice(2)||'entrar';function fim(r){if(r.tok){tok=LS.nxTok=r.tok;delete LS.nxS;S=null;location.hash='';return sync()}escolhe(r.vinc)}
 var cred,forms={entrar:['Entrar na organização',[{k:'email',l:'Conta de trabalho',t:'email'},{k:'pass',l:'Palavra-passe',t:'password'}],'Entrar',function(v){cred=v;return api('entrar',v).then(fim)}],
  registar:['Registar a empresa',[{k:'org',l:'Nome da empresa'},{k:'nome',l:'O teu nome'},{k:'email',l:'Email',t:'email'},{k:'pass',l:'Palavra-passe',t:'password',d:'Pelo menos 8 caracteres.'},{k:'demo',l:'Carregar dados fictícios de exemplo (clientes, técnicos e historial)',t:'check',v:1}],'Criar empresa',function(v){return api('registar',v).then(fim)}],
  convite:['Aceitar convite',[{k:'email',l:'Email',t:'email'},{k:'codigo',l:'Código do convite',d:'Pede o código ao administrador da tua empresa.'},{k:'pass',l:'Define a tua palavra-passe',t:'password'}],'Entrar',function(v){return api('convite',v).then(fim)}]},f=forms[m]||forms.entrar;
 function escolhe(vs){var b=$('#esc');b.textContent='';ap(b,[h('h3','Escolhe a organização'),vs.map(function(v){return h('button',{style:'display:block;width:100%;margin-top:8px',onclick:function(){api('entrar',Object.assign({org:v.org},cred)).then(fim)}},v.nome+' · '+v.perfis.join(', '))})])}
 return h('main',{style:'max-width:440px'},h('div.logo',{style:'margin:32px 0 24px'},h('b','N'),' Nexo'),toast&&h('div.warn',{role:'alert'},toast),h('div.card',h('h1',{style:'font-size:22px'},f[0]),form(f[1],f[3],f[2]),h('div',{id:'esc'})),
  h('p.row',m!='entrar'&&h('a',{href:'#/entrar'},'Já tenho conta'),m!='registar'&&h('a',{href:'#/registar'},'Registar uma empresa'),m!='convite'&&h('a',{href:'#/convite'},'Tenho um convite')),h('p.mu','Cada pessoa usa a sua conta. Os dados de cada empresa ficam separados.'))}
function vQuadro(){var ns=S.nota.filter(filtra),rec=new Date(Date.now()-30*864e5).toISOString(),s=g('nota',sel);
 var col=function(e,t){var l=ns.filter(function(n){return n.estado==e&&(e!='faturada'||(n.concluida||n.criada)>rec)}).sort(function(a,b){return (b.prio=='urgente')-(a.prio=='urgente')});return h('div',h('h2',EST[e][1]+' '+t+' ('+l.length+')'),l.map(cartao),!l.length&&h('p.mu','Sem notas.'))};
 return h('div',h('h1','Quadro de serviços'),filtros(),h('div.duo',h('div.cols',col('rascunho','Por atribuir'),col('aberta','Abertas'),col('progresso','Em progresso'),col('concluida','Concluídas'),col('faturada','Faturadas')),s.id?h('div.card',h('div.row.sp',h('span'),h('button',{onclick:function(){sel=null;render()}},'Fechar')),notaC(s)):h('div.card.mu','Seleciona um cartão para ver a ficha sem perder os filtros.')))}
function vLista(){var ns=S.nota.filter(filtra).sort(function(a,b){return b.num-a.num});
 return h('div',h('h1','Lista de notas'),filtros(1),h('div.card.tw',ns.length?h('table',h('tr',['Nota','Marcação','Cliente','Equipamento','Técnico','Estado'].map(function(x){return h('th',x)})),ns.map(function(n){var m=prox(n),e=g('equip',n.equip);return h('tr.clk',{tabindex:0,onclick:function(){go('#/nota/'+n.id)}},h('td',h('b',''+n.num)),h('td',m?fdh(m.ini):'—'),h('td',cli(n)),h('td',eqn(e)+' · '+(e.serie||'')),h('td',g('func',n.resp).nome||'—'),h('td',chip(n),urg(n),n.estado=='concluida'&&!n.fin&&h('span.chip',{style:'margin-left:4px'},'Por faturar')))})):h('p','Sem resultados. Remove os filtros ou corrige a pesquisa.')))}
function resumoDia(ms,t){var cf=ms.filter(function(m){return m.est!='proposta'}),trab=0,desl=0,zonas=[],risco=[],mud=0,ant,za;if(!cf.length)return null;
 cf.forEach(function(m){var z=loc(g('nota',m.nota)).localidade||'';trab+=m.dur;desl+=m.desl||0;if(z&&zonas.indexOf(z)<0)zonas.push(z);if(ant&&z!=za)mud++;if(ant&&z!=za&&TS(m.ini)-(TS(ant.ini)+ant.dur*6e4)<15*6e4)risco.push('Risco de atraso às '+fh(m.ini)+': sem tempo de deslocação entre '+za+' e '+z+'.');ant=m;za=z});
 var hh=t.horario,cap=hh?(+hh.ate.slice(0,2)*60+ +hh.ate.slice(3)-(+hh.de.slice(0,2)*60+ +hh.de.slice(3))-(hh.pd?(+hh.pa.slice(0,2)*60+ +hh.pa.slice(3)-(+hh.pd.slice(0,2)*60+ +hh.pd.slice(3))):0)):0;
 return [h('p.mu',cf.length+' visita(s) · '+fm(trab)+' de trabalho · '+fm(desl)+' de deslocação'+(zonas.length?' · '+zonas.join(', '):'')+(cap?' · ocupação '+Math.round(100*(trab+desl)/cap)+' %':'')),risco.map(function(x){return h('div.warn',x)}),mud>zonas.length-1?h('div.info','Sugestão: juntar as visitas da mesma zona reduz deslocações. Confirma as horas com os clientes antes de alterar.'):null,cap&&trab+desl>cap?h('div.warn','Dia acima da capacidade do horário habitual.'):null]}
function custoEl(n,vs,min,vv){var ch=+(S.org.regras||{}).custoHora;if(!ch||!vs.length||modo=='t')return null;var mo=min/60*ch,dm=0,pc=0;marcDe(n,'realizada').forEach(function(m){dm+=(m.desl||0)/60*ch});vs.forEach(function(v){if(v.est=='aceite')(v.pecas||[]).forEach(function(x){pc+=x.q*(+g('art',x.art).custo||0)})});var t=mo+dm+pc,ap=vv&&vv.dec&&vv.dec.d=='Aprovado'?vv.total:0;
 return h('p.mu','Custo interno estimado: '+t.toFixed(2)+' € (mão de obra '+mo.toFixed(2)+', deslocação '+dm.toFixed(2)+', peças '+pc.toFixed(2)+')'+(ap?' · Orçamento aprovado '+ap.toFixed(2)+' € · Diferença '+(ap-t).toFixed(2)+' €':'')+'. Só é fiável com tempos e custos preenchidos.')}
function vStock(){var ts=S.func.filter(function(f){return f.ativo&&f.perfis.indexOf('tecnico')>=0}),viva=function(id){return ['rascunho','aberta','progresso'].indexOf(g('nota',id).estado)>=0},NM={entrada:'Entrada no armazém',entrega:'Entrega à viatura',devolucao:'Devolução ao armazém',reserva:'Reserva',aplicacao:'Aplicação em visita'};
 function mv(tipo,ex){return function(){if(!S.art.length){toast='Cria primeiro um artigo.';return render()}act('stock.mover',{tipo:tipo},NM[tipo],[{k:'art',l:'Artigo',t:'select',o:S.art.map(function(a){return [a.id,a.nome+(a.ref?' · '+a.ref:'')]})},{k:'q',l:'Quantidade',t:'number',v:1}].concat(ex||[]),'Registar')}}
 var tc=[{k:'tec',l:'Viatura do técnico',t:'select',o:tecs()}],ped=S.nota.filter(function(n){return n.estado=='progresso'&&n.motivo=='material'});
 return h('div',h('div.row.sp',h('h1','Stock por viatura'),h('div.row',h('button',{onclick:function(){act('art.guardar',{},'Novo artigo',[{k:'nome',l:'Nome'},{k:'ref',l:'Referência'},{k:'custo',l:'Custo unitário (€), opcional',t:'number'}],'Criar')}},'+ Artigo'),h('button',{onclick:mv('entrada')},'Entrada no armazém'),h('button.p',{onclick:mv('entrega',tc)},'Entregar a viatura'),h('button',{onclick:mv('devolucao',tc)},'Devolver ao armazém'),h('button',{onclick:mv('reserva',[{k:'num',l:'Número da nota (NS)',t:'number'}])},'Reservar para nota'))),
  h('div.card.tw',S.art.length?h('table',h('tr',h('th','Artigo'),h('th','Armazém'),ts.map(function(t){return h('th','Viatura · '+t.nome)}),h('th','Reservado')),S.art.map(function(a){var rs=0;S.mov.forEach(function(m){if(m.art==a.id&&m.tipo=='reserva'&&viva(m.nota))rs+=m.q});return h('tr',h('td',h('b',a.nome),a.ref&&h('div.mu',a.ref)),h('td',''+saldo(a.id,'arm')),ts.map(function(t){var q=saldo(a.id,t.id);return h('td',q<0?h('span.chip.e-aberta',q+' · verificar'):''+q)}),h('td',rs?''+rs:'—'))})):h('p','Ainda não há artigos. Cria um artigo e regista a entrada no armazém.')),
  h('h2','Pedidos de material'),ped.map(function(n){return h('div.card.clk',{onclick:function(){go('#/nota/'+n.id)}},h('b','NS '+n.num+' · '+cli(n)),h('div',n.falta),h('div.mu',g('func',n.resp).nome))}),!ped.length&&h('p.mu','Nenhuma nota a aguardar material.'),
  h('h2',{style:'margin-top:16px'},'Movimentos recentes'),S.mov.slice().sort(function(a,b){return a.em<b.em?1:-1}).slice(0,30).map(function(m){return h('p.mu',fd(m.em)+' · '+NM[m.tipo]+' · '+m.q+' × '+(g('art',m.art).nome||'artigo')+(m.tec?' · '+g('func',m.tec).nome:'')+(m.nota?' · NS '+g('nota',m.nota).num:'')+' · '+m.autor)}),!S.mov.length&&h('p.mu','Sem movimentos.'))}
function vAgenda(){dia=dia||agora().slice(0,10);var tl=S.func.filter(function(f){return f.ativo&&f.perfis.indexOf('tecnico')>=0&&(!F.tec||f.id==F.tec)}),mv=function(k){var d=new Date(dia+'T12:00Z');d.setUTCDate(d.getUTCDate()+k);dia=d.toISOString().slice(0,10);render()};
 var sem=S.nota.filter(function(n){return n.estado=='rascunho'||((n.estado=='aberta'||n.estado=='progresso')&&!marcDe(n,'confirmada').some(function(m){return m.ini>=agora()})&&!marcDe(n,'proposta').length)});
 return h('div',h('h1','Agenda da equipa'),h('div.row',{style:'margin-bottom:16px'},h('button',{onclick:function(){mv(-1)},'aria-label':'Dia anterior'},'‹'),h('input',{type:'date',style:'width:auto','aria-label':'Dia',value:dia,onchange:function(){dia=this.value;render()}}),h('button',{onclick:function(){mv(1)},'aria-label':'Dia seguinte'},'›'),h('b',DS[new Date(dia+'T12:00Z').getUTCDay()]+', '+fd(dia))),filtros(),h('p.mu','Arrasta uma visita confirmada para outro técnico para a reatribuir. Para mudar a hora, abre a nota.'),
  h('div.cols',tl.map(function(t){var ms=S.marc.filter(function(m){return (m.tec==t.id||m.ajud==t.id)&&m.ini.slice(0,10)==dia&&(m.est=='confirmada'||m.est=='proposta'||m.est=='realizada')}).sort(function(a,b){return a.ini<b.ini?-1:1}),au=S.aus.filter(function(u){return u.func==t.id&&dia>=u.de&&dia<=u.ate})[0];
   return h('div',{ondragover:function(e){e.preventDefault()},ondrop:function(e){e.preventDefault();var x=g('marc',e.dataTransfer.getData('text'));if(x.id&&x.tec!=t.id)run('marc.guardar',{id:x.id,nota:x.nota,tec:t.id,ini:x.ini,dur:x.dur,desl:x.desl,ajud:x.ajud==t.id?'':x.ajud,agora:agora()})}},h('h2',t.nome),au&&h('div.warn','Ausente · '+au.motivo),resumoDia(ms,t),ms.map(function(m){var n=g('nota',m.nota),f=new Date(new Date(m.ini+':00Z').getTime()+m.dur*6e4).toISOString().slice(11,16);return h('div.card.clk',{style:m.est=='proposta'?'border-style:dashed':'',draggable:m.est=='confirmada'&&m.tec==t.id?'true':null,ondragstart:function(e){e.dataTransfer.setData('text',m.id)},onclick:function(){go('#/nota/'+n.id)}},h('b',fh(m.ini)+' – '+f+(m.ajud==t.id?' · segundo técnico':'')),h('div',cli(n)),h('div.mu',(loc(n).localidade||'')+' · NS '+n.num),m.est=='proposta'&&h('span.chip','Proposta por confirmar'),m.est=='realizada'&&h('span.chip.e-concluida','✓ Realizada'))}),!ms.length&&!au&&h('p.mu','Não há visitas para este dia.'))}),
   h('div',h('h2','Sem horário ('+sem.length+')'),sem.map(cartao),!sem.length&&h('p.mu','Nada por marcar.'))))}
function notaC(n){var e=g('equip',n.equip),l=loc(n),vs=visDe(n),ms=marcDe(n),o=S.orc.filter(function(x){return x.nota==n.id})[0],vv=o&&o.vers[o.vers.length-1],viva=['rascunho','aberta','progresso'].indexOf(n.estado)>=0,tot=0,aj=0,mat=[];
 vs.forEach(function(v){if(v.est!='rever'&&v.est!='ignorada'){tot+=v.min;aj+=v.minAj||0;(v.material||[]).forEach(function(x){mat.push(x)})}});
 var marcF=marcCampos();
 return h('div',h('div.row.sp',h('h1',{style:'margin:0'},'NS '+n.num),h('div.row',urg(n),prazoEl(n),chip(n))),h('p',{style:'font-weight:600'},cli(n)),h('p.mu',(l.morada||'')+' · '+(l.localidade||'')+(n.contacto?' · '+n.contacto:'')),n.serie&&h('p',h('span.chip','↻ Série de manutenção planeada')),
  n.estado=='progresso'&&h('div.info',h('b',MOT[n.motivo]||'Em espera'),n.motivoTxt&&h('div',n.motivoTxt),n.falta&&h('div','Falta: '+n.falta),n.revisao&&h('div','Próxima revisão: '+fd(n.revisao))),
  n.cancel&&h('div.warn','Cancelada por '+n.cancel.autor+' · '+n.cancel.motivo),
  n.rep&&h('div.warn',h('b','Possível avaria repetida'),h('div',fd(n.rep.em)+' · NS '+n.rep.num+(n.rep.autor?' · '+n.rep.autor:'')),h('div',n.rep.sol||'Sem solução registada nessa nota.'),h('a',{href:'#/equip/'+e.id},'Ver historial')),
  dl('Pedido',n.pedido),dl('Categoria e componente',(n.cat||'—')+' · '+(n.comp||'—')),dl('Equipamento',h('a',{href:'#/equip/'+e.id},eqn(e)+' · '+e.serie)),dl('Responsável',g('func',n.resp).nome||'Por atribuir'),
  h('h3','Marcações'),ms.map(function(m){return h('div.card',h('div.row.sp',h('b',fdh(m.ini)+' · '+fm(m.dur)),h('span.chip',{proposta:'Regresso proposto',confirmada:'Confirmada',realizada:'Realizada',cancelada:'Cancelada',devolvida:'Devolvida'}[m.est])),h('div.mu',g('func',m.tec).nome+(m.ajud?' com '+g('func',m.ajud).nome:'')+(m.mat?' · Material a levar: '+m.mat:'')),
   m.est=='proposta'&&h('div.row',{style:'margin-top:8px'},h('button.p',{onclick:function(){act('marc.decidir',{id:m.id,acao:'confirmar'},'Confirmar regresso',[marcF[0],marcF[1],marcF[2],{k:'mat',l:'Material a levar',v:n.falta},marcF[5]],'Confirmar regresso',m,h('p.mu','Proposto pelo técnico. Verifica material, disponibilidade e a hora com o cliente.'))}},'Confirmar regresso'),h('button',{onclick:function(){act('marc.decidir',{id:m.id,acao:'devolver'},'Devolver para revisão',[{k:'motivo',l:'Motivo'},{k:'contacto',l:'Próximo contacto',t:'date'}],'Devolver')}},'Devolver')))}),!ms.length&&h('p.mu','Sem marcações.'),
  h('h3','Visitas'),vs.map(function(v){var ax=S.anx.filter(function(a){return a.vis==v.id}),pv=v.provas||{},esp=(pv.fotos||0)+(pv.assin?1:0);return h('div.card',h('div.row.sp',h('b','Visita '+v.num+' · '+fdh(v.ini)),v.est=='rever'&&h('a.chip.e-aberta',{href:'#/diverg'},'A rever')),h('div.mu',v.autor+' · '+(v.tipo=='conclusao'?'Conclusão · '+v.resultado:MOT[v.motivo])+' · '+fm(v.min)+(v.minAj?' · Segundo técnico '+(g('func',v.ajud).nome||'')+' '+fm(v.minAj):'')),h('p',v.feito),v.falta&&h('p.mu','Falta: '+v.falta),(v.material||[]).length>0&&h('p.mu','Material: '+v.material.join(', ')),(v.preto||v.cor)&&h('p.mu','Contadores: preto '+(v.preto||'—')+' · cor '+(v.cor||'—')),v.orig&&h('p.mu','Relato original: '+v.orig),g('sol',v.id).id?h('p',h('span.chip.e-concluida','✓ Solução verificada pela equipa')):v.tipo=='conclusao'&&v.est=='aceite'&&ctl()&&n.cat&&modo!='t'?h('p',h('a',{onclick:function(){act('sol.guardar',{vis:v.id},'Validar como solução da equipa',[{k:'texto',l:'Solução verificada',t:'area',v:v.feito}],'Validar',null,h('p.mu',eqn(e)+' · '+n.cat+' · '+n.comp+'. Fica sugerida aos técnicos em avarias iguais neste modelo.'))}},'Validar como solução')):null,
   esp>0&&h('p.mu','Comprovativos: '+ax.length+' de '+esp+' recebidos'+(ax.length<esp?' · em falta':'')),pv.dispensa&&h('p.mu','Sem comprovativos: '+pv.dispensa),ax.map(function(a){return h('button',{style:'margin-right:8px',onclick:function(){api('anx.ver',{id:a.id}).then(function(r){ocup++;var b=h('div.bg',{onclick:function(){ocup--;b.remove()}},h('div.dlg',h('h2',r.tipo=='assin'?'Assinatura'+(r.nome?' · '+r.nome:''):'Fotografia'),h('img',{src:r.dados,style:'max-width:100%',alt:r.tipo})));document.body.appendChild(b)}).catch(falha)}},a.tipo=='assin'?'Ver assinatura':'Ver fotografia')}))}),!vs.length&&h('p.mu','Ainda sem visitas.'),
  (vs.length>1||aj>0)&&h('div.info','Tempo técnico: '+fm(tot)+' · '+vs.length+' visita(s) · um único pedido'+(aj?' · Mão de obra com segundo técnico: '+fm(tot+aj):'')+(mat.length?' · Material: '+mat.join(', '):'')),
  custoEl(n,vs,tot+aj,vv),h('h3','Orçamento'),o?h('div.card',h('b','OR '+('00'+o.num).slice(-3)),o.pedido&&h('p.mu','Pedido de '+o.pedido.autor+': '+o.pedido.diag+(o.pedido.pecas?' · '+o.pedido.pecas:'')+(o.pedido.min?' · '+fm(o.pedido.min):'')),o.vers.map(function(x){return h('p','V'+x.n+' · '+x.est+' · Material '+x.mat.toFixed(2)+' € · Mão de obra '+x.mo.toFixed(2)+' € · Deslocação '+x.desl.toFixed(2)+' € · Total '+x.total.toFixed(2)+' € antes de impostos'+(x.dec?' · '+x.dec.d+' ('+x.dec.canal+', '+fd(x.dec.em)+', '+x.dec.autor+')'+(x.dec.seg?' · '+x.dec.seg:''):' · Sem resposta'))})):h('p.mu','Sem orçamento.'),
  n.fin&&h('div.info',h('b','Decisão financeira: '+n.fin.decisao),h('div',n.fin.ref?n.fin.ref+' · '+fd(n.fin.data):n.fin.motivo),h('div.mu',n.fin.autor+' · '+fd(n.fin.em)),(n.fin.hist||[]).map(function(x){return h('div.mu','Anterior: '+(x.ref||x.motivo)+' · '+x.autor)})),
  (n.corr||[]).map(function(x){return h('p.mu','Correção pedida por '+x.autor+': '+x.texto)}),(n.envios||[]).map(function(x){return h('p.mu','Relatório (revisão '+x.rev+') enviado para '+x.para+' · '+fd(x.em)+' · '+x.autor)}),
  ctl()&&h('div.row',{style:'margin-top:16px'},
   viva&&h('button.p',{onclick:function(){var m=prox(n)||{};act('marc.guardar',{nota:n.id,agora:agora()},'Atribuir e marcar',marcF,'Confirmar',{tec:m.tec||n.resp,ini:m.ini,dur:m.dur,desl:m.desl,ajud:m.ajud},h('p.mu',cli(n)+' · '+(l.morada||'')))}},n.resp?'Reatribuir ou remarcar':'Atribuir e marcar'),
   viva&&h('button',{onclick:function(){go('#/nova/'+n.id)}},'Editar pedido'),
   viva&&h('button',{onclick:function(){act('nota.cancelar',{id:n.id},'Cancelar a NS '+n.num+'?',[{k:'motivo',l:'Motivo do cancelamento'}].concat(n.serie?[{k:'futuras',l:'Cancelar também as futuras desta série',t:'check'}]:[]),'Cancelar nota',null,h('p.mu','As visitas futuras são libertadas e os envolvidos avisados. Uma visita entretanto recebida fica preservada para revisão.'))}},'Cancelar nota'),
   n.estado!='cancelada'&&n.estado!='faturada'&&h('button',{onclick:function(){act('orc.versao',o?{id:o.id}:{nota:n.id},'Orçamento · nova versão',[{k:'desc',l:'Diagnóstico e trabalho',t:'area',v:o&&o.pedido?o.pedido.diag:''},{k:'mat',l:'Material (€)',t:'number'},{k:'mo',l:'Mão de obra (€)',t:'number'},{k:'desl',l:'Deslocação (€)',t:'number'},{k:'val',l:'Validade',t:'date'},{k:'cond',l:'Condições'}],'Guardar versão',null,vv&&h('p.mu','A versão anterior fica substituída e a nova exige resposta própria.'))}},o?'Nova versão do orçamento':'Criar orçamento'),
   vv&&!vv.dec&&h('button',{onclick:function(){act('orc.decisao',{id:o.id},'Resposta do cliente · V'+vv.n,[{k:'decisao',l:'Decisão',t:'select',o:[['Aprovado','Aprovado'],['Recusado','Recusado']]},{k:'canal',l:'Canal (telefone, email, presencial)'},{k:'seg',l:'Se recusado: seguimento',t:'select',o:[['','—'],['Cobrar diagnóstico','Cobrar diagnóstico'],['Encerrar intervenção','Encerrar intervenção'],['Emitir alternativa','Emitir alternativa']]}],'Registar resposta')}},'Registar resposta'),
   (n.estado=='concluida'||n.estado=='faturada')&&h('button.p',{onclick:function(){act('nota.fechar',{id:n.id},'Fecho financeiro · NS '+n.num,[{k:'tipo',l:'Tratamento',t:'select',o:n.estado=='faturada'?[['fatura','Fatura emitida externamente']]:[['fatura','Fatura emitida externamente'],['dispensa','Sem cobrança (garantia, contrato ou cortesia)']]},{k:'ref',l:'Referência da fatura',ph:'FT 2026/812'},{k:'data',l:'Data de emissão',t:'date'},{k:'motivo',l:'Justificação (obrigatória sem cobrança)'}],n.estado=='faturada'?'Corrigir referência':'Confirmar fecho',n.fin,h('p.mu','A aplicação regista a fatura emitida noutro programa. Tempo técnico: '+fm(tot)+'.'))}},n.estado=='faturada'?'Corrigir referência':'Fecho financeiro'),
   vs.length>0&&n.estado!='cancelada'&&h('button',{onclick:function(){go('#/doc/'+n.id)}},'Relatório para o cliente'),
   n.estado=='concluida'&&h('button',{onclick:function(){act('nota.correcao',{id:n.id},'Pedir correção ao técnico',[{k:'texto',l:'O que deve ser corrigido',t:'area'}],'Pedir correção',null,h('p.mu','O relato original não é reescrito.'))}},'Pedir correção'),
   n.estado=='concluida'&&tem('admin')&&h('button',{onclick:function(){act('nota.reabrir',{id:n.id},'Reabrir a NS '+n.num,[{k:'motivo',l:'Motivo da reabertura'}],'Reabrir')}},'Reabrir')))}
function vNova(id){ocup=1;var a=id?g('nota',id):{},box=h('div'),cat=(S.org.regras.catalogo||'').split('\n').map(function(x){return x.split(':')});
 function lado(){var e=g('equip',$('#f_equip').value);box.textContent='';if(!e.id)return;var at=S.nota.filter(function(n){return n.equip==e.id&&n.id!=id&&['rascunho','aberta','progresso'].indexOf(n.estado)>=0}),c=$('#f_cat').value,k=$('#f_comp').value;
  var r=S.nota.filter(function(n){return n.equip==e.id&&n.id!=id&&c&&n.cat==c&&n.comp==k&&n.estado!='cancelada'&&n.estado!='rascunho'}).sort(function(x,y){return x.criada<y.criada?1:-1})[0];
  ap(box,[at.map(function(n){return h('div.warn',h('b','Já existe uma nota ativa para esta série'),h('div','NS '+n.num+' · '+EST[n.estado][0]+' · '+n.pedido),h('a',{href:'#/nota/'+n.id},'Consultar a nota'),h('div.mu','Confirma se é outro pedido antes de abrir.'))}),r&&h('div.warn',h('b','Última nota semelhante'),h('div','NS '+r.num+' · '+fd(r.criada))),dl('Cliente e local',cli(e)+' · '+(g('local',e.local).morada||'')),dl('Dados da venda',(e.fatura||'Sem fatura registada')+(e.venda?' · '+fd(e.venda):'')),dl('Cobertura',e.cobertura||'Por confirmar'),dl('Contrato',e.contrato?e.contrato+(e.contratoAte?' · até '+fd(e.contratoAte):''):'Sem contrato')])}
 var cs=[{k:'equip',l:'Equipamento (série)',t:'select',o:[['','Escolher por série ou cliente']].concat(S.equip.filter(function(e){return !e.prov}).sort(function(a,b){return cli(a)<cli(b)?-1:1}).map(function(e){return [e.id,e.serie+' · '+eqn(e)+' · '+cli(e)]}))},{k:'pedido',l:'Pedido do cliente',t:'area'},{k:'cat',l:'Categoria',t:'select',o:[['','—']].concat(cat.map(function(x){return [x[0].trim(),x[0].trim()]}))},{k:'comp',l:'Componente',ph:'Ex.: Gaveta 2'},{k:'contacto',l:'Contacto no local'},{k:'prio',l:'Prioridade',t:'select',o:[['normal','Normal'],['urgente','Urgente']]},{k:'prazo',l:'Prazo acordado com o cliente',t:'date'}];
 if(!id){var mc=marcCampos();mc[0].d='Sem técnico, o pedido fica guardado como rascunho por atribuir.';cs=cs.concat(mc,[{k:'rep',l:'Repetir (manutenção planeada)',t:'select',o:[['','Não repetir'],['m','Todos os meses'],['t','De 3 em 3 meses'],['s','De 6 em 6 meses'],['a','Todos os anos']],d:'Cada ocorrência origina a sua própria nota.'},{k:'ate',l:'Repetir até',t:'date'}])}
 var f=form(cs,function(v){return api('nota.guardar',Object.assign({id:id},v)).then(function(r){ocup=0;NV={};if(r.serie)toast='Série criada: '+r.serie.criadas+' notas.'+(r.serie.semHora?' Sem horário (colisão ou fora do horário habitual): '+r.serie.semHora+'. Marca na agenda.':'');return sync().then(function(){go('#/nota/'+r.id)})})},id?'Guardar':'Abrir nota',id?a:NV,function(){ocup=0;NV={};history.back()});
 f.addEventListener('change',lado);f.addEventListener('input',function(e){if(!id)NV[e.target.id.slice(2)]=e.target.type=='checkbox'?e.target.checked:e.target.value});setTimeout(lado);
 return h('div',h('h1',id?'Editar NS '+a.num:'Nova nota'),h('div.duo',h('div.card',f),h('div.card',h('h2','Verificações'),box,h('div.row',{style:'margin-top:16px'},h('button',{onclick:function(){ocup=0;dEquip()}},'Novo equipamento'),h('button',{onclick:function(){ocup=0;dCli()}},'Novo cliente')))))}
function dCli(c){act('cli.guardar',{id:c&&c.id},c?'Editar cliente':'Novo cliente',[{k:'nome',l:'Nome'},{k:'nif',l:'NIF'},{k:'tel',l:'Telefone'},{k:'email',l:'Email para relatórios',t:'email'}].concat(c?[]:[{k:'morada',l:'Morada do primeiro local'},{k:'localidade',l:'Localidade'},{k:'contacto',l:'Contacto no local'}]),'Guardar',c)}
function dLocal(l,c){act('local.guardar',{id:l&&l.id,cli:c},l?'Editar local':'Novo local',[{k:'morada',l:'Morada'},{k:'localidade',l:'Localidade'},{k:'contacto',l:'Contacto no local'}],'Guardar',l)}
function dEquip(e){act('equip.guardar',{id:e&&e.id},e?'Editar equipamento':'Novo equipamento',[{k:'marca',l:'Marca'},{k:'modelo',l:'Modelo'},{k:'serie',l:'Número de série',d:'Zeros iniciais são preservados.'},{k:'local',l:'Cliente e local',t:'select',o:[['','Escolher']].concat(S.local.map(function(l){return [l.id,g('cli',l.cli).nome+' · '+l.morada]})),d:e?'Mudar o local cria um movimento datado; as notas anteriores não são alteradas.':''},{k:'fatura',l:'Fatura de venda'},{k:'venda',l:'Data de venda',t:'date'},{k:'cobertura',l:'Cobertura',t:'select',o:[['Por confirmar','Por confirmar'],['Em garantia','Em garantia'],['Contrato','Contrato'],['Sem cobertura','Sem cobertura']],d:'A data isolada não decide a cobrança: o controlo valida.'},{k:'preto',l:'Contador a preto'},{k:'cor',l:'Contador a cores'},{k:'contrato',l:'Contrato de manutenção',ph:'Ex.: Manutenção anual'},{k:'contratoAte',l:'Contrato válido até',t:'date'},{k:'confirmar',l:'A mesma série existe noutra marca: confirmo que é outro equipamento',t:'check'}],'Guardar',e)}
function vClientes(){return h('div',h('div.row.sp',h('h1','Clientes e locais'),h('button.p',{onclick:function(){dCli()}},'+ Novo cliente')),S.cli.slice().sort(function(a,b){return a.nome<b.nome?-1:1}).map(function(c){return h('div.card',h('div.row.sp',h('h2',c.nome),h('div.row',h('button',{onclick:function(){dCli(c)}},'Editar'),h('button',{onclick:function(){dLocal(null,c.id)}},'+ Local'))),h('p.mu',[c.nif&&'NIF '+c.nif,c.tel].filter(Boolean).join(' · ')),
 S.local.filter(function(l){return l.cli==c.id}).map(function(l){return h('div',{style:'border-top:1px solid #DCE6E8;padding:8px 0'},h('div.row.sp',h('b',l.morada+' · '+(l.localidade||'')),h('a',{onclick:function(){dLocal(l,c.id)}},'Editar local')),l.contacto&&h('div.mu',l.contacto),S.equip.filter(function(e){return e.local==l.id}).map(function(e){return h('div',h('a',{href:'#/equip/'+e.id},eqn(e)+' · '+e.serie))}))}))}),!S.cli.length&&h('p','Ainda não há clientes.'))}
function vEquips(){var q=F.q.toLowerCase();return h('div',h('div.row.sp',h('h1','Equipamentos'),h('button.p',{onclick:function(){dEquip()}},'+ Novo equipamento')),h('div.card.tw',h('table',h('tr',['Série','Equipamento','Cliente e local','Cobertura'].map(function(x){return h('th',x)})),S.equip.filter(function(e){return !q||(e.serie+eqn(e)+cli(e)).toLowerCase().indexOf(q)>=0}).map(function(e){return h('tr.clk',{onclick:function(){go('#/equip/'+e.id)}},h('td',h('b',e.serie)),h('td',eqn(e)),h('td',e.prov?h('span.chip.e-aberta','Ficha provisória · validar'):cli(e)+' · '+(g('local',e.local).localidade||'')),h('td',(e.cobertura||'—')+(e.contrato?' · '+e.contrato:''),contratoRever(e)&&h('span.chip.e-aberta',{style:'margin-left:6px'},'Contrato a rever')))}))))}
function histEl(e,exc){var ns=S.nota.filter(function(n){return n.equip==e.id&&n.id!=exc&&n.estado!='cancelada'&&n.estado!='rascunho'}).sort(function(a,b){return a.criada<b.criada?1:-1});
 return ns.length?ns.map(function(n){var vs=visDe(n).filter(function(v){return v.est!='rever'}),ant=n.local!=e.local;return h('div.card',h('div.row.sp',h('b',fd(n.criada)+' · NS '+n.num),n.estado?chip(n):null),h('div.mu',(n.cat||'—')+' · '+(n.comp||'—')+(ant?' · Titular anterior':'')),h('p',n.pedido),vs.map(function(v){return h('p.mu',v.autor+' · '+fd(v.ini)+' · '+v.feito)}),!vs.length&&h('p.mu','Sem intervenção registada.'),modo!='t'&&!ant&&h('a',{href:'#/nota/'+n.id},'Abrir nota'))}):h('p.mu','Sem notas anteriores.')}
function ficheiros(e){var ff=h('input',{type:'file',accept:'image/*',style:'display:none','aria-label':'Fotografia do equipamento',onchange:function(){var im=new Image();im.onload=function(){var s=Math.min(1,600/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=im.width*s;c.height=im.height*s;c.getContext('2d').drawImage(im,0,0,c.width,c.height);run('edoc.guardar',{equip:e.id,tipo:'foto',nome:'Fotografia',dados:c.toDataURL('image/jpeg',.7)})};im.src=URL.createObjectURL(ff.files[0])}}),
 fd2=h('input',{type:'file',style:'display:none','aria-label':'Documento do equipamento',onchange:function(){var f=fd2.files[0],fr=new FileReader();fr.onload=function(){dlg('Juntar documento',[{k:'nome',l:'Nome do documento',v:f.name},{k:'privado',l:'Só para o controlo (por exemplo, comprovativo de venda)',t:'check'}],function(v){return api('edoc.guardar',{equip:e.id,tipo:'doc',nome:v.nome,privado:v.privado,dados:fr.result})},'Guardar')};fr.readAsDataURL(f)}});
 return h('div.row',{style:'margin:8px 0'},ff,fd2,h('button',{onclick:function(){ff.click()}},'Fotografia'),h('button',{onclick:function(){fd2.click()}},'Juntar documento'))}
function vEquip(id){var e=g('equip',id);if(!e.id)return h('p','Equipamento não encontrado.');return h('div',h('div.row.sp',h('h1','Equipamento · '+eqn(e)),h('div.row',h('button',{onclick:function(){dEquip(e)}},e.prov?'Validar ficha':'Editar ou transferir'),h('button.p',{onclick:function(){go('#/nova')}},'Nova nota'))),h('div.duo',h('div',h('h2','Historial por série'),histEl(e)),h('div.card',fotoEq(e,'width:100%;max-height:220px;object-fit:contain;background:#F3F7F9;border-radius:10px'),ficheiros(e),dl('Série',e.serie),dl('Cliente e local',e.prov?'Ficha provisória criada por '+e.autor+(e.obs?' · '+e.obs:''):cli(e)+' · '+(g('local',e.local).morada||'')),dl('Venda',(e.fatura||'—')+(e.venda?' · '+fd(e.venda):'')),dl('Cobertura',e.cobertura||'Por confirmar'),dl('Contrato',e.contrato?[e.contrato+(e.contratoAte?' · até '+fd(e.contratoAte):''),contratoRever(e)&&h('span.chip.e-aberta',{style:'margin-left:8px'},'A rever')]:'Sem contrato'),dl('Contadores','Preto '+(e.preto||'—')+' · Cor '+(e.cor||'—')),h('h3','Documentos'),docsEq(e,1),!S.edoc.some(function(x){return x.equip==e.id&&x.tipo=='doc'})&&h('p.mu','Sem documentos.'),h('h3','Movimentos'),(e.mov||[]).map(function(m){var l=g('local',m.local);return h('p.mu',fd(m.em)+' · '+(g('cli',l.cli).nome||'')+' · '+(l.localidade||l.morada||''))}))))}
function vAvisos(){var l=S.aviso.slice().sort(function(a,b){return a.em<b.em?1:-1});return h('div',h('div.row.sp',h('h1',modo=='t'?'Avisos':'Centro de avisos'),modo!='t'&&window.Notification&&Notification.permission!='granted'&&h('button',{onclick:function(){Notification.requestPermission().then(render)}},'Ativar avisos junto ao relógio')),
 modo!='t'&&window.Notification&&Notification.permission=='granted'&&h('p.mu','Os avisos aparecem junto ao relógio enquanto o Nexo estiver aberto, mesmo minimizado.'),l.map(function(a){return h('div.card.clk',{style:a.lido?'':'border-color:#007D78',tabindex:0,onclick:function(){abreAviso(a)}},h('div.row.sp',h('b',(a.lido?'':'● ')+a.tipo),h('span.mu',fd(a.em)+' · '+new Date(a.em).toLocaleTimeString('pt-PT').slice(0,5))),h('div',a.txt))}),!l.length&&h('p','Sem avisos.'))}
function vEquipa(){var adm=tem('admin'),fc=[{k:'nome',l:'Nome'},{k:'email',l:'Email de trabalho',t:'email'},{k:'admin',l:'Administrador',t:'check'},{k:'controlo',l:'Controlo',t:'check'},{k:'tecnico',l:'Técnico',t:'check'},{k:'inativo',l:'Acesso desativado',t:'check'},{k:'hdias',l:'Semana habitual',t:'select',o:[['','Sem horário definido'],['5','Segunda a sexta'],['6','Segunda a sábado'],['7','Todos os dias']]},{k:'hde',l:'Início do dia',t:'time',v:'09:00'},{k:'hate',l:'Fim do dia',t:'time',v:'18:00'},{k:'pde',l:'Pausa: início',t:'time'},{k:'pate',l:'Pausa: fim',t:'time'}];
 return h('div',h('div.row.sp',h('h1','Equipa e acessos'),adm&&h('button.p',{onclick:function(){act('func.guardar',{},'Novo funcionário',fc,'Criar',{tecnico:1},h('p.mu','É gerado um código de convite para a pessoa definir a sua palavra-passe.'))}},'+ Novo funcionário')),
 h('div.card.tw',h('table',h('tr',['Funcionário','Perfis','Acesso',''].map(function(x){return h('th',x)})),S.func.map(function(f){return h('tr',h('td',h('b',f.nome),h('div.mu',f.email)),h('td',f.perfis.join(', '),f.horario&&h('div.mu',f.horario.de+' – '+f.horario.ate+(f.horario.pd?' · pausa '+f.horario.pd+' – '+f.horario.pa:''))),h('td',f.ativo?(f.convite?'Convite por aceitar · código '+f.convite:'Ativo'):'Desativado',(f.disp||[]).map(function(x){return h('div.mu',(x.d||'Dispositivo')+' · último acesso '+(!x.v?'por registar':new Date(x.v).toLocaleString('pt-PT',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})))})),h('td',adm&&h('div.row',h('button',{onclick:function(){act('func.guardar',{id:f.id},'Editar acesso',fc,'Guardar',{nome:f.nome,email:f.email,admin:f.perfis.indexOf('admin')>=0,controlo:f.perfis.indexOf('controlo')>=0,tecnico:f.perfis.indexOf('tecnico')>=0,inativo:!f.ativo,hdias:f.horario?''+f.horario.dias.length:'',hde:f.horario&&f.horario.de,hate:f.horario&&f.horario.ate,pde:f.horario&&f.horario.pd,pate:f.horario&&f.horario.pa},h('p.mu','Desativar não apaga a autoria das intervenções.'))}},'Editar'),h('button',{onclick:function(){act('func.revogar',{id:f.id},'Revogar sessões de '+f.nome,[{k:'motivo',l:'Motivo (ex.: dispositivo perdido)'}],'Revogar',null,h('p.mu','Os dispositivos deixam de consultar dados. O trabalho que nunca saiu do telefone pode não ser recuperável.'))}},'Revogar sessões'))))}))),
 h('div.row.sp',h('h2','Disponibilidade e ausências'),h('button',{onclick:function(){act('aus.guardar',{},'Nova ausência',[{k:'func',l:'Técnico',t:'select',o:tecs()},{k:'de',l:'De',t:'date'},{k:'ate',l:'Até',t:'date'},{k:'motivo',l:'Motivo',v:'Férias'}],'Guardar')}},'+ Ausência')),
 S.aus.map(function(u){var af=S.marc.filter(function(m){return m.tec==u.func&&m.est=='confirmada'&&m.ini.slice(0,10)>=u.de&&m.ini.slice(0,10)<=u.ate});return h('div.card',h('div.row.sp',h('b',g('func',u.func).nome+' · '+fd(u.de)+' a '+fd(u.ate)+' · '+u.motivo),h('button',{onclick:function(){run('aus.apagar',{id:u.id})}},'Remover')),af.length?h('div.warn',af.length+' visita(s) por redistribuir: ',af.map(function(m){var n=g('nota',m.nota);return h('a',{href:'#/nota/'+n.id},'NS '+n.num+' ('+fdh(m.ini)+') ')})):h('p.mu','Sem visitas afetadas.'))}),!S.aus.length&&h('p.mu','Sem ausências registadas.'))}
function copiaEl(){var fi=h('input',{type:'file',accept:'.json,application/json','aria-label':'Ficheiro de cópia',onchange:function(){var fr=new FileReader();fr.onload=function(){var c;try{c=JSON.parse(fr.result)}catch(e){toast='O ficheiro não é uma cópia do Nexo.';return render()}api('importar',{copia:c}).then(function(r){toast='Cópia reposta: '+r.n+' registos. Os funcionários ficaram desativados até reveres os acessos.';return sync()}).catch(falha)};fr.readAsText(fi.files[0])}});
 return h('div',h('h2',{style:'margin-top:24px'},'Cópia de segurança'),h('p.mu','Exporta todos os dados desta empresa, incluindo fotografias e assinaturas, para um ficheiro. Guarda-o em local seguro: contém dados de clientes.'),h('button',{onclick:function(){api('exportar').then(function(r){var a=h('a',{href:URL.createObjectURL(new Blob([JSON.stringify(r)],{type:'application/json'})),download:'nexo-copia-'+agora().slice(0,10)+'.json'});document.body.appendChild(a);a.click();a.remove();toast='Cópia exportada: '+r.docs.length+' registos.';render()}).catch(falha)}},'Exportar cópia'),
  h('label',{for:'cp'},'Repor uma cópia (só numa empresa sem notas, para ensaiar a recuperação em separado)'),(fi.id='cp',fi))}
function vOrg(){var r=S.org.regras||{};if(tem('admin')&&!aud){aud=[];api('auditoria').then(function(x){aud=x.aud;render()}).catch(function(){})}
 return h('div',h('h1','Organização e regras'),h('div.duo',h('div.card',tem('admin')?form([{k:'nome',l:'Empresa'},{k:'fuso',l:'Fuso horário'},{k:'fotos',l:'Fotografias exigidas para concluir',t:'number'},{k:'assin',l:'Exigir assinatura do cliente para concluir',t:'check'},{k:'catalogo',l:'Catálogo de avarias',t:'area',d:'Uma categoria por linha, no formato «Categoria: componente, componente».'},{k:'ditado',l:'Permitir ditar o relato (o áudio é processado pelo serviço de voz do browser, fora do Nexo)',t:'check'},{k:'custoHora',l:'Custo interno por hora de mão de obra (€), opcional',t:'number',d:'Serve só para a estimativa de custo por nota.'}],function(v){return api('regras.guardar',v).then(function(){toast='Regras guardadas. Aplicam-se às novas conclusões.';return sync()})},'Guardar regras',{nome:S.org.nome,fuso:S.org.fuso,fotos:r.fotos,assin:r.assin,catalogo:r.catalogo,ditado:r.ditado,custoHora:r.custoHora||''}):h('p','Apenas administradores alteram as regras.'),tem('admin')&&copiaEl()),
  h('div.card',h('h2','Auditoria'),(aud||[]).slice(0,60).map(function(a){return h('p.mu',fd(a.em)+' · '+a.autor+' ('+a.perfis.join(', ')+') · '+a.acao+' · '+a.alvo+(a.det?' · '+a.det:''))}),!tem('admin')&&h('p.mu','Reservada a administradores.'))))}
function vDiverg(){var l=S.vis.filter(function(v){return v.est=='rever'});return h('div',h('h1','Resolver divergências'),h('p.mu','O trabalho em conflito nunca é descartado. Cada decisão fica registada com autor, hora e motivo.'),l.map(function(v){var n=g('nota',v.nota);return h('div.card',h('div.row.sp',h('h2','NS '+n.num+' · '+cli(n)),h('span.chip.e-aberta','A rever')),h('p',h('b',v.conflito)),h('p.mu','Visita de '+v.autor+' · '+fdh(v.ini)+' · recebida a '+fd(v.recebida)+' · Responsável atual: '+(g('func',n.resp).nome||'—')),
 v.versoes?v.versoes.map(function(x,i){return h('p','Versão '+(i+1)+' · '+x.autor+': '+x.feito)}):h('p',v.feito),h('div.row',h('button.p',{onclick:function(){act('vis.resolver',{id:v.id},'Resolver divergência',[{k:'decisao',l:'Resolução',t:'select',o:[['manter','Manter a visita no historial da nota'],['ignorar','Não considerar esta visita']]}].concat(v.versoes?[{k:'final',l:'Relato final',t:'select',o:v.versoes.map(function(x,i){return [i,'Versão '+(i+1)+' · '+x.autor]})}]:[]).concat([{k:'just',l:'Justificação'}]),'Registar decisão')}},'Resolver'),h('a',{href:'#/nota/'+n.id},'Ver nota')))}),!l.length&&h('p','Sem divergências por resolver.'))}
var docAx={};
function vDoc(id){var n=g('nota',id);if(!n.id)return h('p','Nota não encontrada.');var e=g('equip',n.equip),l=loc(n),c=g('cli',l.cli),vs=visDe(n).filter(function(v){return v.est=='aceite'}),tot=0,ax=S.anx.filter(function(a){return vs.some(function(v){return v.id==a.vis})}),inc=ax.filter(function(a){return docAx[a.id]});
 vs.forEach(function(v){tot+=v.min+(v.minAj||0)});
 return h('div',{style:'max-width:800px'},h('div.np.card',h('h2','Relatório para o cliente'),h('p.mu','Escolhe os comprovativos que o cliente pode ver. Os restantes ficam privados. Dados de faturação e notas internas não entram no relatório.'),
  ax.map(function(a,i){var cb=h('input',{type:'checkbox',style:'width:auto;min-height:0',onchange:function(){if(cb.checked)api('anx.ver',{id:a.id}).then(function(r){docAx[a.id]=r;render()}).catch(falha);else{delete docAx[a.id];render()}}});cb.checked=!!docAx[a.id];return h('label.row',{style:'font-weight:400'},cb,a.tipo=='assin'?'Assinatura do cliente':'Fotografia '+(i+1))}),!ax.length&&h('p.mu','Sem comprovativos recebidos.'),
  h('div.row',{style:'margin-top:12px'},h('button.p',{onclick:function(){window.print()}},'Imprimir ou guardar em PDF'),h('button',{onclick:function(){dlg('Enviar relatório ao cliente',[{k:'para',l:'Email do destinatário',t:'email',v:c.email},{k:'repetir',l:'Registar novo envio mesmo que esta revisão já tenha sido enviada a este destinatário',t:'check'}],function(v){return api('nota.envio',{id:id,para:v.para,repetir:v.repetir,anexos:inc.length}).then(function(r){location.href='mailto:'+encodeURIComponent(v.para)+'?subject='+encodeURIComponent(S.org.nome+' · Relatório da nota de serviço NS '+n.num)+'&body='+encodeURIComponent('Segue em anexo o relatório da intervenção (NS '+n.num+', revisão '+r.rev+').')})},'Registar e abrir o email',null,h('p.mu','Guarda primeiro o PDF. O Nexo regista o envio e abre o teu programa de email com o destinatário preenchido; o PDF anexa-se aí.'))}},'Registar envio por email'),h('a',{href:'#/nota/'+id},'Voltar à nota')),
  (n.envios||[]).map(function(x){return h('p.mu','Revisão '+x.rev+' enviada para '+x.para+' · '+fd(x.em)+' · '+x.autor)})),
  h('div.card',h('div.row.sp',h('h1',{style:'margin:0'},S.org.nome),h('div',{style:'text-align:right'},h('b','Nota de serviço NS '+n.num),h('div.mu','Revisão '+revDe(n)+' · '+fd(agora())))),
   dl('Cliente',c.nome+(c.nif?' · NIF '+c.nif:'')),dl('Local',(l.morada||'')+' · '+(l.localidade||'')),dl('Equipamento',eqn(e)+' · Série '+e.serie),dl('Pedido',n.pedido),h('h3','Intervenções'),
   vs.map(function(v){return h('div',{style:'border-top:1px solid #DCE6E8;padding:8px 0'},h('b','Visita '+v.num+' · '+fdh(v.ini)+' · '+v.autor+' · '+fm(v.min+(v.minAj||0))),h('p',v.feito),(v.material||[]).length>0&&h('p.mu','Material: '+v.material.join(', ')))}),
   dl('Resultado',n.resultado||EST[n.estado][0]),dl('Tempo total de mão de obra',fm(tot)),inc.length>0&&[h('h3','Comprovativos'),h('div.th',inc.map(function(a){return h('img',{src:docAx[a.id].dados,alt:a.tipo=='assin'?'Assinatura do cliente':'Fotografia',style:a.tipo=='assin'?'width:260px;height:auto':'width:180px;height:180px'})}))]))}
function vAnalise(){var mes=agora().slice(0,7),cs=S.nota.filter(function(n){return (n.concluida||'').slice(0,7)==mes}),t=0,p1=0;cs.forEach(function(n){var vs=visDe(n).filter(function(v){return v.est=='aceite'});vs.forEach(function(v){t+=v.min});if(vs.length==1)p1++});
 var k=function(a,b,c,f){return h('div.card'+(f?'.clk':''),{onclick:f},h('div.mu',a),h('div',{style:'font-size:28px;font-weight:700'},b),h('div.mu',c))},pf=S.nota.filter(function(n){return n.estado=='concluida'&&!n.fin}).length,sd=S.nota.filter(function(n){return n.estado=='progresso'&&!marcDe(n,'confirmada').some(function(m){return m.ini>=agora()})}).length;
 return h('div',h('h1','Operação e análise'),h('p.mu',MES[+mes.slice(5)-1]+' de '+mes.slice(0,4)+' · Organização atual · '+cs.length+' serviços concluídos no período'),h('div.cols',k('Tempo médio de execução',cs.length?fm(Math.round(t/cs.length)):'—','Por serviço concluído · exclui deslocações'),k('Resolvidos à primeira visita',cs.length?Math.round(100*p1/cs.length)+' %':'—',p1+' de '+cs.length),k('Avarias recorrentes',''+S.nota.filter(function(n){return n.rep&&n.criada.slice(0,7)==mes}).length,'Notas do mês com possível repetição'),k('Por faturar',''+pf,'Concluídas sem decisão financeira',function(){F.est='porfat';go('#/lista')}),k('Em progresso sem regresso marcado',''+sd,'A aguardar data ou revisão',function(){F.est='progresso';go('#/lista')}),k('Prazos em risco',''+S.nota.filter(function(n){var x=prazoEl(n);return x&&x.className.indexOf('e-aberta')>=0}).length,'Notas ativas com prazo até amanhã ou ultrapassado'),k('Contratos a rever',''+S.equip.filter(contratoRever).length,'Terminam nos próximos 30 dias ou já terminaram',function(){F.q='';go('#/equips')}),k('Divergências',''+S.vis.filter(function(v){return v.est=='rever'}).length,'Visitas a rever',function(){go('#/diverg')})),h('h2',{style:'margin-top:24px'},'Base de conhecimento'),h('p.mu','Soluções validadas pela equipa, por modelo e componente. Para acrescentar, abre uma nota concluída e escolhe «Validar como solução».'),S.sol.map(function(x){return h('div.card',h('div.row.sp',h('b',(x.marca?x.marca+' ':'')+x.modelo+' · '+x.cat+' · '+x.comp),h('a',{onclick:function(){run('sol.apagar',{id:x.id})}},'Remover')),h('p',x.texto),h('p.mu','NS '+x.nota+' · '+x.autor+' · validada por '+x.validou+' · '+fd(x.em)))}),!S.sol.length&&h('p.mu','Ainda sem soluções validadas.'))}
// ===== TÉCNICO =====
function ajudo(n){return S.marc.some(function(m){return m.nota==n.id&&m.ajud==S.eu.id&&m.est=='confirmada'})}
function minhas(){return S.nota.filter(function(n){return (n.resp==S.eu.id||ajudo(n))&&(n.estado=='aberta'||n.estado=='progresso')&&!(pend(n.id)&&pend(n.id).p.tipo=='conclusao')})}
function shellT(r,c){return [estadoBar(),h('main',c),h('div.nav',[['','Serviços'],['ag','Agenda'],['p','Pesquisa']].map(function(l){return h('a'+(r==l[0]?'.at':''),{href:'#/'+l[0]},l[1])}))]}
function rota(l){return h('a',{href:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent((l.morada||'')+' '+(l.localidade||'')),target:'_blank',rel:'noopener'},'Rota')}
function linhaT(n,m){var l=loc(n);return h('div.card.clk',{tabindex:0,onclick:function(){go('#/n/'+n.id)}},h('div.row.sp',h('b',m?(m.ini.slice(0,10)==agora().slice(0,10)?'':fd(m.ini)+' · ')+fh(m.ini):'Sem hora'),h('div.row',urg(n),pend(n.id)?h('span.chip','☁ Por enviar'):chip(n))),h('div',{style:'font-weight:600'},cli(n)),h('div.mu',(l.morada||'')+' · '+(l.localidade||'')),h('div.mu',eqn(g('equip',n.equip))+' · NS '+n.num+(m&&marcDe(n).indexOf(m)>0?' · Regresso':'')))}
function topoT(){var nl=S.aviso.filter(function(a){return !a.lido}).length;return h('div.row.sp',{style:'margin-bottom:12px'},h('select',{style:'width:auto','aria-label':'Conta',onchange:function(){if(this.value=='c'){modo=LS.nxModo='c';go('#/quadro')}else if(this.value=='f')go('#/fila');else if(this.value=='s')sair()}},h('option',{value:''},S.eu.nome),h('option',{value:'f'},'Fila de envio'),ctl()&&h('option',{value:'c'},'Mudar para Controlo'),h('option',{value:'s'},'Terminar sessão')),h('a',{href:'#/av','aria-label':'Avisos',style:'padding:12px'},'🔔'+(nl?' '+nl:'')))}
function vDia(){var hj=agora().slice(0,10),ms=S.marc.filter(function(m){return (m.tec==S.eu.id||m.ajud==S.eu.id)&&m.est=='confirmada'&&m.ini.slice(0,10)==hj&&minhas().some(function(n){return n.id==m.nota})}).sort(function(a,b){return a.ini<b.ini?-1:1}),p=ms[0],n=p&&g('nota',p.nota),l=n&&loc(n);
 var fut=S.marc.filter(function(m){return (m.tec==S.eu.id||m.ajud==S.eu.id)&&m.est=='confirmada'&&m.ini.slice(0,10)>hj}).sort(function(a,b){return a.ini<b.ini?-1:1})[0],outras=minhas().filter(function(x){return !ms.some(function(m){return m.nota==x.id})});
 return h('div',topoT(),h('h1','O meu dia'),h('p.mu',DS[new Date().getDay()]+', '+fd(hj)),p?h('div.info',h('div',{style:'color:#006962;font-weight:600'},'Próxima visita'),h('div.hora',fh(p.ini)),h('div',{style:'font-weight:600'},cli(n)),h('div.mu',(l.morada||'')+' · '+(l.localidade||'')),h('div.mu',eqn(g('equip',n.equip))+' · NS '+n.num),h('div.row',{style:'margin-top:12px'},h('button.p',{style:'flex:1',onclick:function(){go('#/n/'+n.id)}},'Abrir nota'),rota(l))):h('div.card','Não há visitas para este dia.'+(fut?' Próxima data: '+fdh(fut.ini)+'.':'')),
  ms.length>1&&[h('h2','A seguir'),ms.slice(1).map(function(m){return linhaT(g('nota',m.nota),m)})],outras.length>0&&[h('h2',{style:'margin-top:24px'},'Outros serviços ativos'),outras.map(function(x){return linhaT(x,prox(x))})],h('p.mu','Dados guardados às '+fh(S.em)+(on?'':' · sem rede')))}
function vAg(){dia=dia||agora().slice(0,10);var d0=new Date(dia+'T12:00Z');d0.setUTCDate(d0.getUTCDate()-(d0.getUTCDay()+6)%7);var ms=S.marc.filter(function(m){return (m.tec==S.eu.id||m.ajud==S.eu.id)&&m.ini.slice(0,10)==dia&&(m.est=='confirmada'||m.est=='proposta')}).sort(function(a,b){return a.ini<b.ini?-1:1});
 return h('div',h('h1','Agenda'),h('div.row',{style:'flex-wrap:nowrap;gap:4px'},[0,1,2,3,4,5,6].map(function(i){var d=new Date(d0);d.setUTCDate(d.getUTCDate()+i);var s=d.toISOString().slice(0,10);return h('button'+(s==dia?'.sel':''),{style:'flex:1;padding:0','aria-label':fd(s),onclick:function(){dia=s;render()}},'STQQSSD'[i]+' '+ +s.slice(8))})),
  h('div.row',{style:'margin:8px 0 16px'},h('button',{onclick:function(){d0.setUTCDate(d0.getUTCDate()-7);dia=d0.toISOString().slice(0,10);render()}},'‹ Semana'),h('button',{onclick:function(){d0.setUTCDate(d0.getUTCDate()+7);dia=d0.toISOString().slice(0,10);render()}},'Semana ›')),h('h2',fd(dia)),
  ms.map(function(m){var n=g('nota',m.nota);return n.id?h('div',linhaT(n,m),m.est=='proposta'&&h('p.mu','Regresso proposto · a confirmar pelo controlo')):null}),!ms.length&&h('div.card','Não há visitas para este dia.'),h('p.mu','Dados guardados às '+fh(S.em)))}
function vNotaT(id){var n=g('nota',id),q=meus().filter(function(x){return x.nota==id&&x.est=='rever'})[0];if(!n.id||(n.resp!=S.eu.id&&!ajudo(n)))return h('div',h('a',{href:'#/'},'‹ O meu dia'),h('h1','A rever'),q?h('div.warn',h('b',q.msg),h('p','O teu trabalho foi recebido e está preservado. Não repitas o registo: o controlo vai confirmar quem regressa.')):h('p','Já não tens acesso a esta nota.'));
 var e=g('equip',n.equip),l=loc(n),p=pend(id),m=prox(n),vs=visDe(n),r=n.rep;
 return h('div',h('div.row.sp',h('a',{href:'#/'},'‹ NS '+n.num),p?h('span.chip','☁ Por enviar'):chip(n)),h('h1',cli(n)),h('p.mu',(l.localidade||'')+' · Visita '+(vs.length+1)),h('div.card',h('div.row',fotoEq(e),h('div',h('b',eqn(e)),h('div.mu','Série '+e.serie))),docsEq(e)),
  p&&h('div.warn.clk',{onclick:function(){go('#/fila')}},p.est=='falhou'?'O envio falhou: '+p.msg+' Toca para corrigir.':'Visita guardada no telemóvel. O controlo só recebe o aviso depois do envio.'),
  h('h2','Pedido'),h('p',n.pedido),(n.corr||[]).slice(-1).map(function(x){return h('div.warn',h('b','Correção pedida pelo controlo'),h('div',x.texto))}),
  r&&h('div.warn',h('b','Possível avaria repetida'),h('div',fd(r.em)+' · NS '+r.num+(r.autor?' · '+r.autor:'')),h('div',r.sol||'Sem solução registada nessa nota.'),h('a',{onclick:function(){act('nota.naoRep',{id:n.id},'Outro problema',[{k:'motivo',l:'Porque não é a mesma avaria'}],'Assinalar')}},'É outro problema')),
  S.sol.filter(function(x){return x.modelo==e.modelo&&x.cat==n.cat&&x.comp==n.comp}).map(function(x){return h('div.info',h('b','Solução verificada pela equipa'),h('div',x.texto),h('div.mu','NS '+x.nota+' · '+x.autor+' · validada por '+x.validou+' · '+fd(x.em)+'. Confirma o diagnóstico antes de aplicar.'))}),
  h('a',{href:'#/h/'+e.id+'/'+n.id},'Ver historial ›'),m&&h('div.card',{style:'margin-top:12px'},h('b',fdh(m.ini)),h('div.mu',(l.morada||'')+' · '+(l.localidade||'')),m.mat&&h('div','Material a levar: '+m.mat),rota(l)),
  vs.map(function(v){return h('div.card',h('b','Visita '+v.num+' · '+fd(v.ini)+' · '+fm(v.min)),h('div.mu',v.autor),h('p',v.feito),v.falta&&h('p.mu','Pendente: '+v.falta),v.autorId==S.eu.id&&h('a',{onclick:function(){act('vis.corrigir',{id:v.id,vbase:v.v},'Corrigir relato',[{k:'feito',l:'O que foi feito',t:'area'}],'Guardar correção',v)}},'Corrigir relato'))}),
  n.resp!=S.eu.id&&h('div.info','Vais como segundo técnico de '+g('func',n.resp).nome+'. Só o responsável regista e conclui a visita.'),
  !p&&n.resp==S.eu.id&&h('div.row',{style:'margin-top:16px'},h('button',{style:'flex:1',onclick:function(){var op=crypto.randomUUID();dlg('Pedir orçamento',[{k:'diag',l:'Diagnóstico',t:'area'},{k:'pecas',l:'Material a orçamentar'},{k:'min',l:'Tempo estimado (min)',t:'number'}],function(v){if(!v.diag){var er=new Error('Descreve o diagnóstico.');er.s=422;er.campo='diag';throw er}return qput({op:op,org:S.org.id,func:S.eu.id,a:'orc.pedir',nota:n.id,num:n.num,p:Object.assign({op:op,nota:n.id},v),est:'por enviar',em:agora()})},'Guardar pedido',null,h('p.mu','O controlo trata dos valores e regista a decisão do cliente.'))}},'Pedir orçamento'),h('button.p',{style:'flex:1',onclick:function(){go('#/v/'+n.id)}},vs.length?'Iniciar visita '+(vs.length+1):'Registar visita')))}
function vHist(eid,nid){var e=g('equip',eid);return h('div',h('a',{href:'#/n/'+nid},'‹ Voltar à nota'),h('h1','Historial'),h('p.mu',eqn(e)+' · '+e.serie+' · dados guardados às '+fh(S.em)),histEl(e,nid))}
function vVis(id){ocup=1;var n=g('nota',id),eqv=g('equip',n.equip),K='nxR'+id,R={},m=prox(n),rg=S.org.regras||{},prev=visDe(n);try{R=JSON.parse(LS[K]||'{}')}catch(e){}
 if(!R.ini){R.ini=agora();R.min=20;R.fotos=[];R.rdata=''}
 function sv(){try{LS[K]=JSON.stringify(R)}catch(e){toast='Sem espaço para guardar o rascunho. Remove fotografias ou liberta espaço.'}}
 function inp(k,l,t,ex){var e=t=='area'?h('textarea',{id:'r_'+k,rows:3}):h('input',Object.assign({id:'r_'+k,type:t||'text'},ex||{}));e.value=R[k]||'';e.oninput=function(){R[k]=e.value;sv()};return h('div',h('label',{for:'r_'+k},l),e,h('div.err',{id:'e_'+k}))}
 function erro(k,t){var x=$('#e_'+k);if(x){x.textContent=t;var i=$('#r_'+k);if(i)i.focus();x.scrollIntoView({block:'center'})}return false}
 function guarda(tipo){document.querySelectorAll('.err').forEach(function(x){x.textContent=''});if(!R.feito||!R.feito.trim())return erro('feito','Descreve o que foi feito.');
  var p={nota:id,tipo:tipo,ini:R.ini,min:R.min,minAj:m&&m.ajud?R.minAj:0,ajud:m&&m.ajud||'',preto:R.preto||'',cor:R.cor||'',feito:R.feito.trim(),pecas:R.pecas||[],material:(R.mat||'').split('\n').map(function(x){return x.trim()}).filter(Boolean)};
  if(tipo=='progresso'){if(!R.motivo)return erro('motivo','Escolhe o motivo.');if(R.motivo=='outro'&&!(R.motivoTxt||'').trim())return erro('motivoTxt','Explica o motivo.');if(!(R.falta||'').trim())return erro('falta','Indica o que falta.');
   if(R.semData){if(!R.revisao)return erro('revisao','Define uma data de revisão.');p.revisao=R.revisao}else{if(!R.rdata||!R.rhora)return erro('rdata','Propõe o dia e a hora do regresso.');p.regresso=R.rdata+'T'+R.rhora;if(p.regresso<=R.ini)return erro('rdata','Escolhe uma data posterior à visita.')}
   p.motivo=R.motivo;p.motivoTxt=R.motivoTxt;p.falta=R.falta.trim();return fila(p)}
  if(!R.resultado)return erro('resultado','Indica o resultado técnico.');if(R.teste)p.feito+=' Teste final: '+R.teste;p.resultado=R.resultado;p.provas={fotos:(R.fotos||[]).length,assin:!!R.assin,dispensa:(R.dispensa||'').trim()};
  if(!p.provas.dispensa&&(p.provas.fotos<(+rg.fotos||0)||(rg.assin&&!R.assin)))return erro('dispensa','A organização exige '+(+rg.fotos||0)+' fotografia(s)'+(rg.assin?' e assinatura':'')+'. Junta-as ou indica o motivo da dispensa.');
  var tt=p.min*1;prev.forEach(function(v){tt+=v.min});ocup++;var bg=h('div.bg',h('div.dlg',h('h2','Concluir a NS '+n.num+'?'),h('p','Resultado: '+p.resultado),prev.map(function(v){return h('p.mu','Visita '+v.num+' · '+fd(v.ini)+' · '+fm(v.min))}),h('p.mu','Esta visita · '+fd(p.ini)+' · '+fm(p.min)),h('p','Tempo total: '+fm(tt)+(p.material.length?' · Material: '+p.material.join(', '):'')+(p.pecas.length?' · Peças da viatura: '+p.pecas.map(function(x){return x.q+' × '+g('art',x.art).nome}).join(', '):'')),h('p','Comprovativos: '+p.provas.fotos+' fotografia(s)'+(p.provas.assin?' e assinatura':'')+(p.provas.dispensa?' · dispensa: '+p.provas.dispensa:'')),h('div.row',{style:'margin-top:16px'},h('button',{style:'flex:1',onclick:function(){ocup--;bg.remove()}},'Voltar a editar'),h('button.p',{style:'flex:1',onclick:function(){ocup--;bg.remove();fila(p)}},'Confirmar fecho'))));document.body.appendChild(bg)}
 function pecasEl(){var disp=S.art.filter(function(a){return saldo(a.id,S.eu.id)>0});R.pecas=R.pecas||[];if(!disp.length&&!R.pecas.length)return null;var sa=h('select',{'aria-label':'Artigo da viatura'},disp.map(function(a){return h('option',{value:a.id},a.nome+' · '+saldo(a.id,S.eu.id)+' na viatura')})),sq=h('input',{type:'number',min:1,style:'width:90px','aria-label':'Quantidade',value:1});
  return h('div',h('label','Peças da viatura'),R.pecas.map(function(x,i){return h('div.row.sp',h('span',x.q+' × '+(g('art',x.art).nome||'artigo')),h('a',{onclick:function(){R.pecas.splice(i,1);sv();render()}},'Remover'))}),disp.length>0&&h('div.row',{style:'flex-wrap:nowrap'},sa,sq,h('button',{type:'button',onclick:function(){if(+sq.value>0){R.pecas.push({art:sa.value,q:+sq.value});sv();render()}}},'Juntar')),h('div.mu','A baixa na viatura é feita uma só vez, quando o servidor aceita a visita.'))}
 function fila(p){var op=crypto.randomUUID(),t=agora(),b={org:S.org.id,func:S.eu.id,nota:id,num:n.num,est:'por enviar'};p.op=op;var l=[Object.assign({op:op,a:'vis.enviar',p:p,em:t,rasc:R},b)];
  if(p.tipo=='conclusao'){(R.fotos||[]).forEach(function(f,i){l.push(Object.assign({op:op+'-f'+i,a:'anx.enviar',p:{op:op+'-f'+i,vis:op,tipo:'foto',dados:f},em:t+'a'+i},b))});if(R.assin)l.push(Object.assign({op:op+'-as',a:'anx.enviar',p:{op:op+'-as',vis:op,tipo:'assin',nome:R.assinNome,dados:R.assin},em:t+'b'},b))}
  Promise.all(l.map(qput)).then(function(){delete LS[K];ocup=0;go('#/fila');sync()},function(e){toast=e.message;render()})}
 var modoV=R.modo||'',mot=h('div.row',Object.keys(MOT).map(function(k){return h('button'+(R.motivo==k?'.sel':''),{type:'button',style:'flex:1 1 30%','aria-pressed':R.motivo==k,onclick:function(){R.motivo=k;sv();render()}},MOT[k].replace('Aguarda ',''))}));
 function fotos(){return h('div',h('div.th',(R.fotos||[]).map(function(f,i){return h('div',h('img',{src:f,alt:'Fotografia '+(i+1)}),h('div',h('a',{onclick:function(){R.fotos.splice(i,1);sv();render()}},'Remover')))})),h('label',{for:'r_foto'},'Fotografias (antes e depois)'),h('input',{id:'r_foto',type:'file',accept:'image/*',capture:'environment',multiple:'',onchange:function(){[].forEach.call(this.files,function(fl){var im=new Image();im.onload=function(){var s=Math.min(1,1000/Math.max(im.width,im.height)),c=document.createElement('canvas');c.width=im.width*s;c.height=im.height*s;c.getContext('2d').drawImage(im,0,0,c.width,c.height);R.fotos.push(c.toDataURL('image/jpeg',.6));sv();render()};im.src=URL.createObjectURL(fl)})}}))}
 function assin(){if(R.assin)return h('div',h('label','Assinatura do cliente'),h('img',{src:R.assin,alt:'Assinatura recolhida',style:'max-width:100%;border:1px solid #DCE6E8;border-radius:10px'}),h('a',{onclick:function(){R.assin='';sv();render()}},'Limpar assinatura'));
  var c=h('canvas.as',{width:560,height:150,'aria-label':'Área de assinatura'}),x=c.getContext('2d'),d=0;x.lineWidth=2;function pt(e){var r=c.getBoundingClientRect();return [(e.clientX-r.left)*560/r.width,(e.clientY-r.top)*150/r.height]}
  c.onpointerdown=function(e){d=1;x.beginPath();var p=pt(e);x.moveTo(p[0],p[1])};c.onpointermove=function(e){if(d){var p=pt(e);x.lineTo(p[0],p[1]);x.stroke()}};c.onpointerup=function(){d=0;R.assin=c.toDataURL('image/png');sv()};
  return h('div',h('label','Assinatura do cliente (após ler o resumo)'),c)}
 return h('div',h('div.row.sp',h('a',{href:'#/n/'+id,onclick:function(){ocup=0}},'‹ NS '+n.num),h('span.chip','Rascunho')),h('h1','Registar visita'),h('p.mu','Visita '+(prev.length+1)+' · '+cli(n)+' · guardado ao escrever'),
  inp('ini','Início da visita','datetime-local'),inp('feito','O que foi feito','area'),rg.ditado&&(window.SpeechRecognition||window.webkitSpeechRecognition)?h('button',{type:'button',style:'margin-top:8px',onclick:function(){var r=new (window.SpeechRecognition||window.webkitSpeechRecognition)();r.lang='pt-PT';r.onresult=function(e){R.feito=((R.feito||'')+' '+e.results[0][0].transcript).trim();sv();render()};r.onerror=function(){toast='Não foi possível ditar. Escreve com o teclado.';render()};r.start()}},'Ditar o relato (revê o texto antes de guardar)'):null,inp('min','Tempo técnico (minutos, sem deslocação)','number',{min:0}),eqv.preto||eqv.cor?h('div',{style:'display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))'},inp('preto','Contador a preto','number',{min:0}),inp('cor','Contador a cores','number',{min:0})):null,m&&m.ajud?inp('minAj','Tempo do segundo técnico, '+g('func',m.ajud).nome+' (minutos)','number',{min:0}):null,inp('mat','Material aplicado (um por linha)','area',{placeholder:'2 × rolo de alimentação'}),pecasEl(),
  h('div.row',{style:'margin:20px 0'},h('button'+(modoV=='progresso'?'.sel':''),{style:'flex:1',onclick:function(){R.modo='progresso';sv();render()}},'Em progresso'),h('button'+(modoV=='conclusao'?'.sel':''),{style:'flex:1',onclick:function(){R.modo='conclusao';sv();render()}},'Concluir')),
  modoV=='progresso'&&h('div',h('h2','Em progresso'),h('label','Motivo'),mot,h('div.err',{id:'e_motivo'}),R.motivo=='outro'&&inp('motivoTxt','Explica o motivo'),inp('falta','O que falta','area'),
   !R.semData&&[h('h3','Regresso proposto · a confirmar pelo controlo'),h('div',{style:'display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(130px,1fr))'},inp('rdata','Dia','date'),inp('rhora','Hora','time'))],
   h('label.row',{style:'font-weight:400'},(function(){var c=h('input',{type:'checkbox',style:'width:auto;min-height:0',onchange:function(){R.semData=c.checked;sv();render()}});c.checked=!!R.semData;return c})(),'Sem data plausível: definir revisão interna'),R.semData&&inp('revisao','Data de revisão','date'),
   h('button.p',{style:'width:100%;margin-top:20px',onclick:function(){guarda('progresso')}},on?'Guardar e enviar':'Guardar no telemóvel')),
  modoV=='conclusao'&&h('div',h('h2','Concluir serviço'),h('label',{for:'r_resultado'},'Resultado técnico'),(function(){var s=h('select',{id:'r_resultado',onchange:function(){R.resultado=s.value;sv()}},['','Reparada','Substituição ou troca','Sem avaria detetada','Impossível reparar'].map(function(o){return h('option',{value:o},o||'Escolher')}));s.value=R.resultado||'';return s})(),h('div.err',{id:'e_resultado'}),inp('teste','Teste final'),
   h('h2',{style:'margin-top:20px'},'Comprovativos'),fotos(),assin(),R.assin&&inp('assinNome','Quem assinou'),inp('dispensa','Sem comprovativos? Indica o motivo'),h('p.mu',(R.fotos||[]).length+' fotografia(s)'+(R.assin?' e assinatura':'')+' guardadas no dispositivo'),
   h('button.p',{style:'width:100%;margin-top:20px',onclick:function(){guarda('conclusao')}},'Rever fecho')))}
function vFila(){var l=meus().slice().reverse(),T={'por enviar':'Por enviar · a aguardar ligação',recebido:'Recebido pelo servidor',falhou:'Falhou',rever:'Recebido · a aguardar revisão do controlo'},N={'vis.enviar':'Visita','anx.enviar':'Anexo','orc.pedir':'Pedido de orçamento'};
 return h('div',h('a',{href:'#/'},'‹ O meu dia'),h('h1','Fila de envio'),h('p.mu',(on?'Ligação ativa':'Sem rede')+' · última sincronização às '+fh(S.em)),h('button',{style:'width:100%;margin-bottom:16px',onclick:sync},'Tentar agora'),
 l.map(function(x){return h('div.card',h('div.row.sp',h('b',N[x.a]+(x.a=='vis.enviar'?' · '+(x.p.tipo=='conclusao'?'Conclusão':'Em progresso'):x.a=='anx.enviar'?' · '+(x.p.tipo=='assin'?'assinatura':'fotografia'):'')+' · NS '+x.num),h('span.chip'+(x.est=='recebido'?'.e-concluida':x.est=='falhou'?'.e-aberta':''),x.est=='recebido'?'✓':'☁')),h('div',T[x.est]),x.msg&&h('div.err',x.msg),x.est=='por enviar'&&x.a=='vis.enviar'&&h('p.mu',x.p.tipo=='conclusao'?'O controlo ainda não recebeu o aviso. Podes continuar o dia.':'O controlo recebe o pedido assim que a rede voltar.'),
  x.est=='falhou'&&h('div.row',{style:'margin-top:8px'},x.rasc&&h('button',{onclick:function(){LS['nxR'+x.nota]=JSON.stringify(x.rasc);meus().filter(function(y){return y.op.indexOf(x.op)==0}).forEach(qdel);go('#/v/'+x.nota)}},'Editar e repetir'),h('button',{onclick:function(){x.est='por enviar';x.msg='';qput(x).then(sync)}},'Repetir envio')))}),!l.length&&h('div.card','Nada por enviar.'))}
function lerEtiqueta(){ocup++;var v=h('video',{autoplay:'',playsinline:'',muted:'',style:'width:100%;border-radius:10px;background:#000'}),msg=h('p.mu','Aponta a câmara ao código de barras ou QR da etiqueta.'),lido=h('div'),st,tm,bg;
 function fecha(){ocup--;clearInterval(tm);if(st)st.getTracks().forEach(function(t){t.stop()});bg.remove()}
 function manual(t){msg.textContent=t+' Introduz o número manualmente.';v.remove()}
 bg=h('div.bg',h('div.dlg',{role:'dialog','aria-label':'Ler etiqueta'},h('h2','Ler etiqueta'),v,msg,lido,h('div.row',{style:'margin-top:16px'},h('button',{style:'flex:1',onclick:fecha},'Escrever a série'))));document.body.appendChild(bg);
 if(!window.BarcodeDetector||!navigator.mediaDevices)return manual('Este dispositivo não lê etiquetas pela câmara.');
 var det=new BarcodeDetector();navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}}).then(function(s){st=s;v.srcObject=s;tm=setInterval(function(){det.detect(v).then(function(r){if(!r[0])return;clearInterval(tm);var x=r[0].rawValue;lido.textContent='';ap(lido,[h('h3','Resultado detetado'),h('p',{style:'font-size:22px;font-weight:700'},x),h('p.mu','Verifica os caracteres antes de pesquisar.'),h('button.p',{style:'width:100%',onclick:function(){fecha();api('pesquisa',{serie:x}).then(function(q){pesq=q;pesq.q=x;render()}).catch(falha)}},'Confirmar leitura')])}).catch(function(){})},600)},function(){manual('Sem permissão para usar a câmara.')})}
function vPesq(){var cs=[{k:'serie',l:'Número de série',d:'Escreve tal como está na etiqueta. Os zeros iniciais contam.'}];
 return h('div',h('h1','Procurar equipamento'),on?form(cs,function(v){return api('pesquisa',v).then(function(r){pesq=r;pesq.q=v.serie;render()})},'Procurar',pesq&&{serie:pesq.q}):h('div.warn','A pesquisa livre precisa de rede. Sem ligação, podes consultar os equipamentos das notas guardadas:'),
  on&&h('button',{style:'width:100%;margin:12px 0',onclick:lerEtiqueta},'Ler etiqueta com a câmara'),
  !on&&S.equip.map(function(e){return h('div.card',h('b',eqn(e)),h('div.mu','Série '+e.serie),histEl(e))}),
  on&&pesq&&(pesq.equip.length?pesq.equip.map(function(e){return h('div.card',h('h2',eqn(e)),h('div.mu','Série '+e.serie),dl('Local atual',e.onde),dl('Venda e cobertura',(e.venda?fd(e.venda)+' · ':'')+(e.cobertura||'Por confirmar')),dl('Contadores',(e.preto||'—')+' a preto · '+(e.cor||'—')+' a cores'),h('h3','Historial'),e.hist.sort(function(a,b){return a.criada<b.criada?1:-1}).map(function(n){return h('div',{style:'border-top:1px solid #DCE6E8;padding:8px 0'},h('b',fd(n.criada)+' · NS '+n.num),h('div.mu',(n.cat||'—')+' · '+(n.comp||'—')),h('div',n.pedido),n.vis.map(function(v){return h('div.mu',v.autor+' · '+v.feito)}))}),!e.hist.length&&h('p.mu','Sem notas anteriores.'))})
   :h('div.card',h('p','Sem resultados para «'+pesq.q+'». Corrige a série ou propõe uma ficha provisória para o controlo validar.'),h('button',{onclick:function(){act('equip.guardar',{prov:1},'Ficha provisória',[{k:'marca',l:'Marca'},{k:'modelo',l:'Modelo'},{k:'serie',l:'Número de série',v:pesq.q},{k:'obs',l:'Onde está e observações'}],'Propor ficha')}},'Propor ficha provisória'))))}
// arranque
function render(suave){if(suave&&(ocup||(document.activeElement&&document.activeElement.closest('form'))))return;var A=$('#app'),r=location.hash.slice(2).split('/');A.textContent='';ocup=0;document.querySelectorAll('.bg').forEach(function(b){b.remove()});
 if(!tok||!S){document.body.className='';ap(A,tok?h('main','A carregar… É necessária uma sincronização inicial com rede.',h('p',h('a',{onclick:function(){sair()}},'Terminar sessão'))):entrada());return}
 if(!modo||(modo=='c'&&!ctl())||(modo=='t'&&!tem('tecnico')))modo=ctl()&&(innerWidth>700||!tem('tecnico'))?'c':'t';document.body.className=modo=='t'?'t':'';
 if(modo=='t'){var vt={'':vDia,ag:vAg,p:vPesq,fila:vFila,av:vAvisos,n:function(){return vNotaT(r[1])},h:function(){return vHist(r[1],r[2])},v:function(){return vVis(r[1])}};ap(A,shellT(r[0],(vt[r[0]]||vDia)()))}
 else{var vc={quadro:vQuadro,agenda:vAgenda,lista:vLista,clientes:vClientes,equipa:vEquipa,equips:vEquips,avisos:vAvisos,org:vOrg,diverg:vDiverg,analise:vAnalise,nova:function(){return vNova(r[1])},nota:function(){var n=g('nota',r[1]);return n.id?h('div.card',{style:'max-width:760px'},notaC(n)):h('p','Nota não encontrada.')},stock:vStock,equip:function(){return vEquip(r[1])},doc:function(){return vDoc(r[1])}};ap(A,shellC(r[0]||'quadro',(vc[r[0]]||vQuadro)()))}}
window.onhashchange=function(){render()};window.addEventListener('online',sync);window.addEventListener('offline',function(){on=false;render(1)});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(function(){});
idb().then(function(){render();sync();setInterval(sync,15000)});
</script></body></html>`;
