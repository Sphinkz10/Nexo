// Regras partilhadas: permissões, auditoria, avisos, envios repetidos, colisões de agenda e avarias repetidas.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "./base";

export const need = (c: any, ...ps: string[]) => { if (!ps.some(p => c.me.perfis.includes(p))) throw E(403, "O teu perfil não permite esta operação.") };
export const aud = (c: any, acao: string, alvo: string, det?: any) => put(c.org, "aud", { id: nid(), autor: c.me.nome, perfis: c.me.perfis, acao, alvo, det: det || "", em: now() });
export const avisa = (org: string, para: string, tipo: string, n: any, txt: string) => put(org, "aviso", { id: nid(), para, tipo, nota: n.id, txt, em: now(), lido: false });
export const idem = async (c: any, op: string, f: () => Promise<any>) => {
  if (!op) throw E(400, "Falta o identificador da operação.");
  const r = await sql`select r from op where org=${c.org} and id=${op}`;
  if (r.length) return { ...r[0].r, repetido: true };
  const out = await f();
  await sql`insert into op(org,id,r) values(${c.org},${op},${J(out)}::text::jsonb) on conflict do nothing`;
  return out;
};
export const colide = async (org: string, tec: string, ini: string, dur: number, exc?: string, desl = 0, forcar = false) => {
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
export const rep = (n: any, notas: any[], vis: any[]) => {
  if (n.naoRep || !n.cat) return null;
  const c = notas.filter(x => x.equip == n.equip && x.id != n.id && !["cancelada", "rascunho"].includes(x.estado) && x.cat == n.cat && x.comp == n.comp && (!n.criada || x.criada < n.criada)).sort((a, b) => a.criada < b.criada ? 1 : -1)[0];
  if (!c) return null;
  const s = vis.filter(v => v.nota == c.id && v.tipo == "conclusao" && v.est != "rever").pop();
  return { nota: c.id, num: c.num, em: c.criada, autor: s?.autor, sol: s?.feito || "" };
};
export const nomeCli = async (org: string, n: any) => { const l = await get(org, "local", n.local); const k = l && await get(org, "cli", l.cli); return k?.nome || "" };
export const disp = (ua = "") => /Electron/.test(ua) ? "Nexo para Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone ou iPad" : /Windows/.test(ua) ? "Windows (browser)" : /Mac/.test(ua) ? "Mac" : "Outro dispositivo";
export const REGRAS = { fotos: 0, assin: false, catalogo: "Elétrica: Alimentação, Placa, Cablagem\nMecânica: Motor, Rolamentos, Estrutura\nConsumíveis: Filtros, Peças de desgaste\nOutro: Geral" };

export async function marcar(c: any, n: any, p: any, m?: any) {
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

export async function aplica(c: any, v: any) {
  for (const [i, x] of (v.pecas || []).entries()) { const id = v.id + "-m" + i; if (!await get(c.org, "mov", id)) await put(c.org, "mov", { id, art: x.art, tipo: "aplicacao", q: +x.q, tec: v.autorId, nota: v.nota, vis: v.id, autor: v.autor, em: now() }) }
}
