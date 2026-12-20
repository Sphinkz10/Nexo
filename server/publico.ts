// Ações sem sessão: registar a empresa, entrar e aceitar um convite.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "./base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "./regras";
import { demo } from "./demo";

export const PUB: any = {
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
    const fs = await sql`select org,id,d from funcionario where d->>'email'=${email} and (d->>'ativo')::boolean`;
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
    const fs = await sql`select org,id,v,d from funcionario where d->>'email'=${email} and d->>'convite'=${cod}`;
    if (!cod || !fs.length) throw E(403, "Convite inválido. Confirma o email e o código com o administrador.");
    if (String(p.pass || "").length < 8) throw E(422, "A palavra-passe precisa de pelo menos 8 caracteres.", "pass");
    const ct = (await sql`select hash from conta where email=${email}`)[0];
    if (ct) { if (!await Bun.password.verify(p.pass, ct.hash)) throw E(403, "Este email já tem conta. Usa a palavra-passe dessa conta para aceitar o convite.", "pass") }
    else await sql`insert into conta values(${email},${await Bun.password.hash(p.pass)})`;
    for (const f of fs) { const o = row(f); delete o.convite; await put(f.org, "func", o) }
    return PUB.entrar({ email, pass: p.pass, org: fs[0].org }, ua);
  },
};
