const U='http://localhost:3939/api';let ok=0,ko=0;
const api=async(tok,a,p={})=>{const r=await fetch(U,{method:'POST',headers:{'content-type':'application/json',authorization:tok||''},body:JSON.stringify({a,...p})});return {s:r.status,...await r.json()}};
const T=(n,c,x)=>{c?ok++:ko++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' -> '+JSON.stringify(x)))};
const R=Math.random().toString(36).slice(2,7);
// org A with demo, org B same account
let r=await api('', 'registar',{org:'Assistência Minho',nome:'Sofia Lima',email:`sofia${R}@ex.pt`,pass:'segredo123',demo:true});const A=r.tok;T('registar A',!!A,r);
r=await api('', 'registar',{org:'Outra Empresa',nome:'Sofia Lima',email:`sofia${R}@ex.pt`,pass:'segredo123'});const B=r.tok;T('registar B mesma conta',!!B&&r.vinc.length==2,r);
r=await api('', 'entrar',{email:`sofia${R}@ex.pt`,pass:'segredo123'});T('W01 duas empresas pede escolha',!r.tok&&r.vinc.length==2,r);
let sa=await api(A,'estado'),sb=await api(B,'estado');
// T01 isolation: create same serial in B
const eqA=sa.equip.find(e=>e.serie=='X5C-78421');
r=await api(B,'cli.guardar',{nome:'Cliente B',morada:'Rua B',localidade:'Braga'});sb=await api(B,'estado');
r=await api(B,'equip.guardar',{marca:'Xerox',modelo:'C505',serie:'X5C-78421',local:sb.local[0].id});T('T01 mesma série noutra empresa aceite',r.s==200,r);
sb=await api(B,'estado');T('T01 B não vê notas/equip de A',sb.nota.length==0&&sb.equip.length==1&&sb.cli.length==1,{n:sb.nota.length});
r=await api(B,'pesquisa',{serie:' x5c-78421 '});T('T01 pesquisa B só devolve o seu',r.equip.length==1&&r.equip[0].hist.length==0,r);
// tecnico Miguel via convite
const mig=sa.func.find(f=>f.nome=='Miguel Costa'), ana=sa.func.find(f=>f.nome=='Ana Silva');
r=await api('', 'convite',{email:mig.email,codigo:'000000',pass:'tecnico123'});T('convite errado recusado',r.s==403,r);
r=await api('', 'convite',{email:mig.email,codigo:mig.convite,pass:'tecnico123'});const M=r.tok;T('convite aceite',!!M,r);
r=await api('', 'convite',{email:ana.email,codigo:ana.convite,pass:'tecnico123'});const AN=r.tok;
// T02 permissions
r=await api(M,'func.guardar',{nome:'X',email:'x@x.pt',tecnico:true});T('T02 técnico não gere acessos',r.s==403,r);
// T03/T05 create NS 1048
r=await api(A,'nota.guardar',{equip:eqA.id,pedido:'O papel encrava na gaveta 2.',cat:'Alimentação de papel',comp:'Gaveta 2',tec:mig.id,ini:'2026-12-21T09:30',dur:45});const N=r.id;T('W05 nota criada com nº 1048',r.num==1048,r);
r=await api(A,'nota.guardar',{equip:eqA.id,pedido:'outro',cat:'Fixação',comp:'Fusor',tec:mig.id,ini:'2026-12-21T09:45',dur:30});T('W06 colisão recusada mantendo formulário',r.s==409&&r.campo=='ini',r);
sa=await api(A,'estado');let n=sa.nota.find(x=>x.id==N);T('T06 alerta repetida aponta NS 971 com solução',n.rep&&n.rep.num==971&&/Limpeza/.test(n.rep.sol),n.rep);
r=await api(M,'nota.fechar',{id:N,tipo:'fatura',ref:'x',data:'2026-12-21'});T('T02 técnico não fatura',r.s==403,r);
let sm=await api(M,'estado');T('técnico vê a sua nota e historial técnico',sm.nota.some(x=>x.id==N)&&sm.nota.filter(x=>x.equip==eqA.id).length==4&&!sm.equip[0].fatura&&sm.aviso.some(a=>a.tipo=='Nova atribuição'),{n:sm.nota.length});
let san=await api(AN,'estado');T('técnico não recebe dados financeiros',san.nota.every(x=>!x.fin)&&!san.nota.some(x=>x.id==N&&x.resp),san.nota.length);
// T08 validation
r=await api(M,'vis.enviar',{op:'op1'+R,nota:N,tipo:'progresso',ini:'2026-12-21T09:30',min:20,feito:'Retirei o papel encravado.',motivo:'material',falta:''});T('T08 sem «o que falta» recusa com campo',r.s==422&&r.campo=='falta',r);
sa=await api(A,'estado');T('T08 nota mantém-se aberta',sa.nota.find(x=>x.id==N).estado=='aberta'&&sa.vis.filter(v=>v.nota==N).length==0);
r=await api(M,'vis.enviar',{op:'op1'+R,nota:N,tipo:'progresso',ini:'2026-12-21T09:30',min:20,feito:'Retirei o papel encravado.',motivo:'material',falta:'Substituir dois rolos',regresso:'2026-12-20T10:00'});T('regresso anterior à visita recusado',r.s==422,r);
// T07: controlo ocupa a vaga antes
r=await api(A,'nota.guardar',{equip:sa.equip.find(e=>e.serie=='0BR-55120').id,pedido:'Instalação',tec:mig.id,ini:'2026-12-23T10:00',dur:60});T('T24 série com zero inicial preservada',sa.equip.some(e=>e.serie=='0BR-55120'));
const P={op:'op1'+R,nota:N,tipo:'progresso',ini:'2026-12-21T09:30',min:20,feito:'Retirei o papel encravado.',motivo:'material',falta:'Substituir dois rolos',regresso:'2026-12-23T10:00'};
r=await api(M,'vis.enviar',P);T('A07 visita em progresso aceite',r.est=='aceite'&&r.estado=='progresso',r);
r=await api(M,'vis.enviar',P);T('T11 reenvio devolve resultado anterior',r.repetido&&r.est=='aceite',r);
sa=await api(A,'estado');T('T11 só uma visita e um aviso',sa.vis.filter(v=>v.nota==N).length==1&&sa.aviso.filter(a=>a.nota==N&&a.tipo=='Regresso por confirmar').length==1);
let prop=sa.marc.find(m=>m.nota==N&&m.est=='proposta');
r=await api(A,'marc.decidir',{id:prop.id,acao:'confirmar'});T('T07 vaga ocupada: proposta não confirma',r.s==409,r);
sa=await api(A,'estado');T('T07 proposta continua por tratar',sa.marc.find(m=>m.id==prop.id).est=='proposta');
r=await api(A,'marc.decidir',{id:prop.id,acao:'confirmar',ini:'2026-12-23T11:30',mat:'2 rolos de alimentação'});T('T07 nova hora confirmada',r.s==200,r);
r=await api(A,'marc.decidir',{id:prop.id,acao:'confirmar'});T('T07 sem segunda confirmação',r.s==409,r);
sm=await api(M,'estado');T('A13 técnico vê regresso confirmado com material',sm.marc.some(m=>m.nota==N&&m.est=='confirmada'&&m.mat)&&sm.aviso.some(a=>a.tipo=='Regresso confirmado'));
// T05 second visit concluding
r=await api(M,'vis.enviar',{op:'op2'+R,nota:N,tipo:'conclusao',ini:'2026-12-23T11:30',min:45,feito:'Substituí os rolos da gaveta 2.',resultado:'Reparada',material:['2 × rolo de alimentação'],provas:{fotos:2,assin:true}});T('A16 conclusão aceite',r.est=='aceite'&&r.estado=='concluida',r);
r=await api(M,'anx.enviar',{op:'op2'+R+'-f0',vis:'op2'+R,tipo:'foto',dados:'data:image/jpeg;base64,AAAA'});
sa=await api(A,'estado');n=sa.nota.find(x=>x.id==N);const vs=sa.vis.filter(v=>v.nota==N);
T('T05 duas visitas, 65 min, um pedido',vs.length==2&&vs.reduce((a,v)=>a+v.min,0)==65&&n.estado=='concluida');
T('T12 anexos: 1 de 3 recebido identificável',sa.anx.filter(a=>a.vis=='op2'+R).length==1);
T('aviso Serviço concluído único com NS·cliente·técnico',sa.aviso.filter(a=>a.tipo=='Serviço concluído'&&a.nota==N).length==1&&/NS 1048 · Clínica do Minho · Miguel Costa/.test(sa.aviso.find(a=>a.tipo=='Serviço concluído').txt));
// T17 / T16
r=await api(A,'nota.fechar',{id:N,tipo:'fatura',ref:'',data:''});T('T17 faturar sem referência impedido',r.s==422,r);
r=await api(A,'nota.fechar',{id:N,tipo:'fatura',ref:'FT 2026/812',data:'2026-12-23'});T('W15 faturada',r.s==200,r);
r=await api(A,'nota.fechar',{id:N,tipo:'fatura',ref:'FT 2026/813',data:'2026-12-23'});sa=await api(A,'estado');n=sa.nota.find(x=>x.id==N);T('T17 correção preserva referência original',n.fin.ref=='FT 2026/813'&&n.fin.hist[0].ref=='FT 2026/812',n.fin);
// T04 fecho direto + T06 fusor + T16 dispensa
r=await api(A,'nota.guardar',{equip:eqA.id,pedido:'Folhas manchadas',cat:'Imagem',comp:'Tambor',tec:mig.id,ini:'2026-12-28T09:00'});const N2=r.id;
sa=await api(A,'estado');T('T06 outra avaria não herda alerta',!sa.nota.find(x=>x.id==N2).rep);
r=await api(M,'vis.enviar',{op:'op3'+R,nota:N2,tipo:'conclusao',ini:'2026-12-28T09:00',min:20,feito:'Limpeza do tambor.',resultado:'Reparada',provas:{}});
sa=await api(A,'estado');T('T04 fecho direto: uma visita, um aviso',sa.vis.filter(v=>v.nota==N2).length==1&&sa.aviso.filter(a=>a.nota==N2&&a.tipo=='Serviço concluído').length==1);
r=await api(A,'nota.fechar',{id:N2,tipo:'dispensa',motivo:''});T('T16 dispensa exige justificação',r.s==422,r);
r=await api(A,'nota.fechar',{id:N2,tipo:'dispensa',motivo:'Contrato de manutenção'});sa=await api(A,'estado');n=sa.nota.find(x=>x.id==N2);T('T16 sem cobrança mantém Concluída com motivo',n.estado=='concluida'&&n.fin.decisao=='Dispensada');
// T13 reassign while offline
r=await api(A,'nota.guardar',{equip:eqA.id,pedido:'Ruído',cat:'Outro',comp:'Geral',tec:mig.id,ini:'2026-12-29T09:00'});const N3=r.id;
r=await api(A,'marc.guardar',{nota:N3,tec:ana.id,ini:'2026-12-29T14:00',dur:45,agora:'2026-12-20T00:00'});T('reatribuição',r.s==200,r);
r=await api(M,'vis.enviar',{op:'op4'+R,nota:N3,tipo:'conclusao',ini:'2026-12-29T09:10',min:30,feito:'Apertei o painel.',resultado:'Reparada',provas:{}});T('T13 visita preservada a rever',r.est=='rever',r);
sa=await api(A,'estado');n=sa.nota.find(x=>x.id==N3);T('T13 nota não muda de estado; aviso de conflito',n.estado=='aberta'&&n.resp==ana.id&&sa.aviso.some(a=>a.tipo=='Conflito de atribuição'&&a.nota==N3)&&sa.vis.find(v=>v.id=='op4'+R).feito=='Apertei o painel.');
sm=await api(M,'estado');T('T13 técnico antigo deixa de ver a nota',!sm.nota.some(x=>x.id==N3&&x.resp));
r=await api(A,'vis.resolver',{id:'op4'+R,decisao:'manter',just:''});T('W19 exige justificação',r.s==422);
r=await api(A,'vis.resolver',{id:'op4'+R,decisao:'manter',just:'Confirmado com o cliente'});T('W19 resolvida',r.s==200,r);
// T14 cancel with pending
r=await api(A,'nota.guardar',{equip:eqA.id,pedido:'Teste',cat:'Outro',comp:'Geral',tec:mig.id,ini:'2026-12-30T09:00'});const N4=r.id;
r=await api(A,'nota.cancelar',{id:N4,motivo:'Cliente desistiu'});sa=await api(A,'estado');T('T14 agenda liberta a vaga',sa.marc.filter(m=>m.nota==N4).every(m=>m.est=='cancelada'));
r=await api(M,'vis.enviar',{op:'op5'+R,nota:N4,tipo:'conclusao',ini:'2026-12-30T09:10',min:10,feito:'Feito.',resultado:'Reparada',provas:{}});sa=await api(A,'estado');T('T14 visita tardia não reabre',r.est=='rever'&&sa.nota.find(x=>x.id==N4).estado=='cancelada');
// T03 active note warning data
T('T03 nota ativa na mesma série visível',sa.nota.some(x=>x.equip==eqA.id&&x.estado=='aberta'));
// T15 quotes
r=await api(M,'orc.pedir',{op:'or1'+R,nota:N3,diag:'x'});T('orçamento só do responsável',r.s==403,r);
r=await api(AN,'orc.pedir',{op:'or1'+R,nota:N3,diag:'Rolos gastos',pecas:'2 rolos',min:45});const r2=await api(AN,'orc.pedir',{op:'or1'+R,nota:N3,diag:'Rolos gastos'});T('A18 pedido idempotente',r.num&&r2.repetido,r2);
sa=await api(A,'estado');const o=sa.orc.find(x=>x.nota==N3);
await api(A,'orc.versao',{id:o.id,mat:36,mo:24});await api(A,'orc.decisao',{id:o.id,decisao:'Aprovado',canal:'telefone'});
await api(A,'orc.versao',{id:o.id,mat:40,mo:24});sa=await api(A,'estado');const oo=sa.orc.find(x=>x.id==o.id);T('T15 V2 exige resposta própria; V1 auditável',oo.vers.length==2&&oo.vers[0].dec.d=='Aprovado'&&oo.vers[0].est=='Substituída'&&!oo.vers[1].dec,oo.vers);
// T23
const v1=sa.vis.find(v=>v.id=='op3'+R);
r=await api(M,'vis.corrigir',{id:v1.id,vbase:v1.v,feito:'Limpeza do tambor e teste.'});const r3=await api(A,'vis.corrigir',{id:v1.id,vbase:v1.v,feito:'Limpeza completa.'});sa=await api(A,'estado');const vv=sa.vis.find(v=>v.id==v1.id);T('T23 duas versões até resolução',vv.est=='rever'&&vv.versoes.length==2,vv);
// T18 revoke
r=await api(A,'func.revogar',{id:mig.id,motivo:'Dispositivo perdido'});r=await api(M,'estado');T('T18 sessão revogada bloqueia consultas',r.s==401,r);
r=await api(A,'func.guardar',{id:ana.id,nome:ana.nome,email:ana.email,tecnico:true,inativo:true});r=await api(AN,'estado');T('acesso desativado',r.s==401);r=await api('', 'entrar',{email:ana.email,pass:'tecnico123'});T('W01 acesso retirado explica',r.s==403&&/retirado/.test(r.erro),r);
r=await api(A,'auditoria');T('auditoria com autor e perfil',r.aud.length>10&&r.aud[0].autor&&r.aud[0].perfis);
r=await api(A,'nota.reabrir',{id:N,motivo:'x'});T('faturada não reabre',r.s==409,r);
// equip transfer
sa=await api(A,'estado');const outro=sa.local.find(l=>l.id!=eqA.local);r=await api(A,'equip.guardar',{...eqA,local:outro.id});sa=await api(A,'estado');T('T22 transferência cria movimento; notas antigas mantêm local',sa.equip.find(e=>e.id==eqA.id).mov.length==2&&sa.nota.find(x=>x.id==N).local==eqA.local);
console.log(ok+' ok, '+ko+' falhas');
