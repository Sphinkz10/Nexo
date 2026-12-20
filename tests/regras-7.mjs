// Integridade na base de dados: transações, referências e isolamento entre empresas.
const U='http://localhost:3939/api';let ok=0,ko=0;
const api=async(tok,a,p={})=>{const r=await fetch(U,{method:'POST',headers:{'content-type':'application/json',authorization:tok||''},body:JSON.stringify({a,...p})});return {s:r.status,...await r.json()}};
const T=(n,c,x)=>{c?ok++:ko++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' -> '+JSON.stringify(x)))};
const R=Math.random().toString(36).slice(2,7);
let r=await api('', 'registar',{org:'Integridade A',nome:'Sofia Lima',email:`s7${R}@ex.pt`,pass:'segredo123',demo:true});const A=r.tok;
r=await api('', 'registar',{org:'Integridade B',nome:'Sofia Lima',email:`s7${R}@ex.pt`,pass:'segredo123'});const B=r.tok;
const sa=await api(A,'estado');const eqA=sa.equip[0];
// cópia com uma nota que aponta para um equipamento que não existe na empresa B
const copia={nexo:1,em:new Date().toISOString(),org:'x',docs:[{tipo:'cli',id:'c1',d:{nome:'Cliente válido'}},{tipo:'nota',id:'n1',d:{num:5001,equip:eqA.id,pedido:'aponta para equipamento de outra empresa',estado:'aberta',criada:new Date().toISOString()}}]};
r=await api(B,'importar',{copia});T('referência a registo de outra empresa recusada pela base de dados',r.s==409,r);
let sb=await api(B,'estado');T('transação: nada fica gravado quando um registo falha',sb.cli.length==0&&sb.nota.length==0,{cli:sb.cli.length,nota:sb.nota.length});
r=await api(B,'importar',{copia:{...copia,docs:[copia.docs[0]]}});sb=await api(B,'estado');T('a parte válida entra quando está sozinha',r.s==200&&sb.cli.length==1,r);
// anexo de visita inexistente
const mig=sa.func.find(f=>f.nome=='Miguel Costa');const M=(await api('', 'convite',{email:mig.email,codigo:mig.convite,pass:'tecnico123'})).tok;
r=await api(M,'anx.enviar',{op:'z'+R,vis:'nao-existe',tipo:'foto',dados:'data:image/jpeg;base64,AAAA'});T('anexo sem visita recebida fica na fila',r.s==409,r);
// numeração única mesmo com pedidos em simultâneo
const rs=await Promise.all([1,2,3,4,5,6].map(i=>api(A,'nota.guardar',{equip:eqA.id,pedido:'Simultânea '+i})));
const nums=rs.map(x=>x.num);T('numeração de notas sem repetições em pedidos simultâneos',rs.every(x=>x.s==200)&&new Set(nums).size==6,nums);
// envio repetido em simultâneo: uma só visita
r=await api(A,'nota.guardar',{equip:eqA.id,pedido:'Duplo envio',cat:'Outro',comp:'Geral',tec:mig.id,ini:'2026-12-21T09:30'});const N=r.id;
const P={op:'d'+R,nota:N,tipo:'conclusao',ini:'2026-12-21T09:30',min:10,feito:'Feito.',resultado:'Reparada',provas:{}};
const dup=await Promise.all([api(M,'vis.enviar',P),api(M,'vis.enviar',P),api(M,'vis.enviar',P)]);
const s2=await api(A,'estado');T('envios simultâneos iguais: uma visita e um aviso',s2.vis.filter(v=>v.nota==N).length==1&&s2.aviso.filter(a=>a.nota==N&&a.tipo=='Serviço concluído').length==1&&dup.some(x=>x.est=='aceite'),dup.map(x=>x.s));
r=await api(M,'vis.enviar',P);T('reenvio posterior devolve o resultado guardado',r.repetido&&r.est=='aceite',r);
console.log(ok+' ok, '+ko+' falhas');
