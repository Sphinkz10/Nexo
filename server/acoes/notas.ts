// Notas de serviço, marcações, regressos e fecho financeiro.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "../base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "../regras";

export default {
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
} as any;
