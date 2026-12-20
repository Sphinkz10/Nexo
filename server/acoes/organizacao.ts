// Equipa, acessos, regras, avisos, auditoria e cópias de segurança.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "../base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "../regras";

export default {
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
  async "aus.apagar"(c: any, p: any) { need(c, "controlo", "admin"); await sql`delete from ausencia where org=${c.org} and id=${p.id}` },
  async "regras.guardar"(c: any, p: any) {
    need(c, "admin"); if (!p.nome) throw E(422, "Indica o nome da empresa.", "nome"); const o = await get("*", "org", c.org);
    Object.assign(o, { nome: p.nome, fuso: p.fuso || "Europe/Lisbon", regras: { fotos: +p.fotos || 0, assin: !!p.assin, catalogo: p.catalogo || "", ditado: !!p.ditado, custoHora: +p.custoHora || 0 } }); await put("*", "org", o); await aud(c, "Regras da organização alteradas", o.nome);
  },
  async exportar(c: any) { need(c, "admin"); await aud(c, "Cópia de segurança exportada", c.o.nome); return { nexo: 1, em: now(), org: c.o.nome, docs: await exportarDocs(c.org) } },
  async importar(c: any, p: any) {
    need(c, "admin"); if (!p.copia?.nexo || !Array.isArray(p.copia.docs)) throw E(422, "O ficheiro não é uma cópia do Nexo.");
    if ((await all(c.org, "nota")).length) throw E(409, "Uma cópia só pode ser reposta numa empresa sem notas. Regista uma empresa nova para a reposição.");
    for (const x of p.copia.docs.filter((x: any) => TAB[x.tipo]).sort((a: any, b: any) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo))) {
      if (x.tipo == "func") { x.d.ativo = false; delete x.d.convite; if (x.d.email == c.me.email) x.d.email = "" }
      await importarDoc(c.org, x);
    }
    await aud(c, "Cópia de segurança reposta", p.copia.org, p.copia.docs.length + " registos de " + p.copia.em.slice(0, 10)); return { n: p.copia.docs.length };
  },
  async "aviso.lido"(c: any, p: any) { const a = await get(c.org, "aviso", p.id); if (a && !a.lido) { a.lido = true; await put(c.org, "aviso", a) } },
  async auditoria(c: any) { need(c, "admin"); return { aud: (await all(c.org, "aud")).sort((a: any, b: any) => a.em < b.em ? 1 : -1).slice(0, 200) } },
  async sair(c: any, p: any, tok: string) { await sql`delete from sess where tok=${tok}` },
} as any;
