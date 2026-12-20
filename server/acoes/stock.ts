// Stock por viatura e base de conhecimento.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "../base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "../regras";

export default {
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
  async "sol.apagar"(c: any, p: any) { need(c, "controlo", "admin"); await sql`delete from solucao where org=${c.org} and id=${p.id}` },
} as any;
