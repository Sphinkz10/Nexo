// Base de dados e utilitários comuns. Cada entidade tem a sua tabela, com chaves e
// referências verificadas pelo PostgreSQL; os restantes atributos ficam em JSON (coluna d).
import { SQL } from "bun";
import { AsyncLocalStorage } from "node:async_hooks";

const raiz = new SQL(Bun.env.DATABASE_URL!);
const als = new AsyncLocalStorage<any>();
// Dentro de um pedido, todas as instruções usam a mesma transação.
export const sql: any = (s: any, ...v: any[]) => (als.getStore() || raiz)(s, ...v);
export const emTransacao = (f: () => Promise<any>) => raiz.begin((tx: any) => als.run(tx, f));

export class Er extends Error { s: number; campo?: string; constructor(s: number, m: string, campo?: string) { super(m); this.s = s; this.campo = campo } }
export const E = (s: number, m: string, c?: string) => new Er(s, m, c);
export const J = (x: any) => JSON.stringify(x), now = () => new Date().toISOString(), nid = () => crypto.randomUUID().replace(/-/g, "").slice(0, 14);
export const norm = (s: any) => String(s || "").replace(/\s+/g, "").toUpperCase(), T = (s: string) => Date.parse(s.slice(0, 16) + ":00Z");
export const row = (r: any) => ({ ...r.d, id: r.id, v: r.v });
export const HM = (s: string) => +s.slice(0, 2) * 60 + +s.slice(3, 5);

// tipo -> [tabela, { atributo que referencia: tipo referenciado }], por ordem de dependência.
export const TAB: Record<string, [string, Record<string, string>]> = {
  func: ["funcionario", {}],
  cli: ["cliente", {}],
  local: ["local_servico", { cli: "cli" }],
  equip: ["equipamento", { local: "local" }],
  art: ["artigo", {}],
  nota: ["nota", { equip: "equip", local: "local", resp: "func" }],
  marc: ["marcacao", { nota: "nota", tec: "func", ajud: "func" }],
  vis: ["visita", { nota: "nota", autorId: "func" }],
  anx: ["anexo", { vis: "vis" }],
  orc: ["orcamento", { nota: "nota" }],
  aviso: ["aviso", { nota: "nota" }],
  aud: ["auditoria", {}],
  aus: ["ausencia", { func: "func" }],
  mov: ["movimento", { art: "art", nota: "nota", vis: "vis", tec: "func" }],
  sol: ["solucao", {}],
  edoc: ["documento", { equip: "equip" }],
  seq: ["sequencia", {}],
};
export const ORDEM = Object.keys(TAB);
const tb = (tipo: string) => { if (!TAB[tipo]) throw E(400, "Tipo de registo desconhecido."); return sql(TAB[tipo][0]) };

export const all = async (org: string, tipo: string) => (await sql`select id,v,d from ${tb(tipo)} where org=${org}`).map(row);
export const get = async (org: string, tipo: string, id: string) => {
  const r = tipo == "org" ? await sql`select id,v,d from org where id=${id || ""}` : await sql`select id,v,d from ${tb(tipo)} where org=${org} and id=${id || ""}`;
  return r[0] ? row(r[0]) : null;
};
export const put = async (org: string, tipo: string, o: any) => {
  const { id, v, ...d } = o, j = J(d);
  if (v) {
    const r = tipo == "org" ? await sql`update org set d=${j}::text::jsonb,v=v+1 where id=${id} and v=${v} returning v` : await sql`update ${tb(tipo)} set d=${j}::text::jsonb,v=v+1 where org=${org} and id=${id} and v=${v} returning v`;
    if (!r.length) throw E(409, "Este registo foi alterado entretanto por outra pessoa. Atualiza e tenta de novo."); o.v = r[0].v;
  } else {
    if (tipo == "org") await sql`insert into org(id,d) values(${id},${j}::text::jsonb)`; else await sql`insert into ${tb(tipo)}(org,id,d) values(${org},${id},${j}::text::jsonb)`;
    o.v = 1;
  }
  return o;
};
export const seq = async (org: string, k: string) => (await sql`insert into sequencia(org,id,d) values(${org},${k},'{"n":1}'::jsonb) on conflict(org,id) do update set d=jsonb_build_object('n',(sequencia.d->>'n')::int+1) returning d`)[0].d.n;
export const exportarDocs = async (org: string) => { const docs: any[] = []; for (const t of ORDEM) for (const r of await sql`select id,d from ${tb(t)} where org=${org}`) docs.push({ tipo: t, id: r.id, d: r.d }); return docs };
export const importarDoc = (org: string, x: any) => sql`insert into ${tb(x.tipo)}(org,id,d) values(${org},${x.id},${J(x.d)}::text::jsonb) on conflict(org,id) do update set d=excluded.d`;

// Cria as tabelas (se faltarem) e, uma única vez, passa os dados do formato antigo (tabela doc) para as novas.
export async function preparar() {
  await raiz`create table if not exists conta(email text primary key,hash text)`;
  await raiz`create table if not exists sess(tok text primary key,org text,func text,ate timestamptz)`;
  await raiz`alter table sess add column if not exists disp text`;
  await raiz`alter table sess add column if not exists visto timestamptz`;
  await raiz`create table if not exists op(org text,id text,r jsonb,primary key(org,id))`;
  await raiz`create table if not exists org(id text primary key,v int not null default 1,d jsonb not null)`;
  for (const tipo of ORDEM) {
    const [t, refs] = TAB[tipo];
    let cols = "", fks = "";
    for (const [k, alvo] of Object.entries(refs)) {
      const c = "r_" + k.toLowerCase();
      cols += `, ${c} text generated always as (nullif(d->>'${k}','')) stored`;
      fks += `, constraint ${t}_${c} foreign key (org, ${c}) references ${TAB[alvo][0]}(org, id) deferrable initially deferred`;
    }
    await raiz.unsafe(`create table if not exists ${t}(org text not null references org(id), id text not null, v int not null default 1, d jsonb not null${cols}, primary key(org, id)${fks})`);
    for (const k of Object.keys(refs)) await raiz.unsafe(`create index if not exists ${t}_i_${k.toLowerCase()} on ${t}(org, r_${k.toLowerCase()})`);
  }
  await raiz`create unique index if not exists nota_numero on nota(org, ((d->>'num')::int))`;
  await raiz`create unique index if not exists funcionario_email on funcionario(org, lower(d->>'email')) where coalesce(d->>'email','')<>''`;
  if (!(await raiz`select to_regclass('public.doc') t`)[0].t) return;
  await raiz.begin(async (tx: any) => {
    await tx`set constraints all immediate`;
    let n = 0, falhas = 0;
    for (const r of await tx`select id,v,d from doc where org='*' and tipo='org'`) await tx`insert into org(id,v,d) values(${r.id},${r.v},${J(r.d)}::text::jsonb) on conflict do nothing`;
    for (const tipo of ORDEM) for (const r of await tx`select org,id,v,d from doc where tipo=${tipo} and org<>'*'`) {
      try { await tx.savepoint((sp: any) => sp`insert into ${sp(TAB[tipo][0])}(org,id,v,d) values(${r.org},${r.id},${r.v},${J(r.d)}::text::jsonb) on conflict do nothing`); n++ }
      catch (e: any) { falhas++; console.error("migracao: registo ignorado", tipo, r.org, r.id, e.message) }
    }
    await tx`alter table doc rename to doc_antigo`;
    console.log("migracao: " + n + " registos passados para as novas tabelas, " + falhas + " ignorados (ficam em doc_antigo)");
  });
}
