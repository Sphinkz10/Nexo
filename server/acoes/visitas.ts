// Visitas do técnico, comprovativos e orçamentos.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "../base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "../regras";

export default {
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
  "anx.enviar": (c: any, p: any) => idem(c, p.op, async () => { need(c, "tecnico"); if (!p.dados || p.dados.length > 3e6) throw E(422, "Anexo inválido ou demasiado grande."); if (!await get(c.org, "vis", p.vis)) throw E(409, "A visita deste anexo ainda não chegou ao servidor. O anexo continua guardado no telemóvel."); await put(c.org, "anx", { id: p.op, vis: p.vis, tipo: p.tipo, nome: p.nome || "", dados: p.dados, em: now() }); return { ok: 1 } }),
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
    if (!p.id && !await get(c.org, "nota", p.nota)) throw E(404, "Nota não encontrada.");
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
} as any;
