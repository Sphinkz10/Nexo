// Clientes, locais, equipamentos e os seus documentos.
import { sql, E, Er, J, now, nid, norm, T, HM, row, all, get, put, seq, TAB, ORDEM, exportarDocs, importarDoc } from "../base";
import { need, aud, avisa, idem, colide, rep, nomeCli, disp, REGRAS, marcar, aplica } from "../regras";

export default {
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
      if (!p.local || !await get(c.org, "local", p.local)) throw E(422, "Indica o cliente e local onde está instalado.", "local");
      if (!a || a.local != p.local) e.mov = [...(e.mov || []), { em: now(), local: p.local, de: a?.local || null, autor: c.me.nome }];
      Object.assign(e, { local: p.local, fatura: p.fatura, venda: p.venda, cobertura: p.cobertura || "Por confirmar", preto: p.preto, cor: p.cor, contrato: p.contrato || "", contratoAte: p.contratoAte || "", prov: false });
    } else { if (a) throw E(403, "Só o controlo altera a ficha do equipamento."); e.prov = true; e.obs = p.obs; e.autor = c.me.nome }
    await put(c.org, "equip", e); await aud(c, a ? "Equipamento alterado" : "Equipamento criado", e.modelo + " · " + e.serie);
    return { id: e.id };
  },
  async "edoc.guardar"(c: any, p: any) {
    need(c, "controlo", "admin"); const e = await get(c.org, "equip", p.equip); if (!e) throw E(404, "Equipamento não encontrado.");
    if (!p.dados || p.dados.length > 7e6) throw E(422, "Escolhe um ficheiro até 5 MB.", "nome");
    if (p.tipo == "foto") await sql`delete from documento where org=${c.org} and d->>'equip'=${e.id} and d->>'tipo'='foto'`;
    await put(c.org, "edoc", { id: nid(), equip: e.id, tipo: p.tipo == "foto" ? "foto" : "doc", nome: p.nome || "Documento", privado: !!p.privado, dados: p.dados, autor: c.me.nome, em: now() });
  },
  async "edoc.ver"(c: any, p: any) { const d = await get(c.org, "edoc", p.id); if (!d || (d.privado && !c.me.perfis.some((x: string) => x != "tecnico"))) throw E(404, "Documento não disponível."); return d },
  async "edoc.apagar"(c: any, p: any) { need(c, "controlo", "admin"); await sql`delete from documento where org=${c.org} and id=${p.id}` },
} as any;
