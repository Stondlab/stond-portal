/* Gestão · Site e WhatsApp: visitas e cliques no WhatsApp dos sites dos clientes, com a origem (UTM).
   Tabela site_events (supabase/sql/site_events.sql); o site envia pela função site_track (ver /t.js). */
(function(){
  const g=GROUPS.find(([t])=>t==='Resultados');if(g&&!g[1].some(([k])=>k==='site'))g[1].push(['site','Site e WhatsApp']);
  let EV=null,CLR=[],busy=false,ERR='';
  // Clarity (tabela site_clarity, função clarity-sync): JSON do Clarity por dia; leitura tolerante aos nomes dos campos
  const nm=s=>String(s||'').toLowerCase().replace(/[^a-z]/g,'');
  const met=(data,m)=>((data||[]).find(x=>nm(x.metricName)===nm(m))||{}).information||[];
  const nv=(o,ks)=>{for(const k of ks){const v=parseFloat(o?.[k]);if(!isNaN(v))return v}return 0};
  const seg=s=>s>=60?Math.floor(s/60)+' min '+String(Math.round(s%60)).padStart(2,'0')+' s':Math.round(s)+' s';
  function clarityBloco(c,dias){
    const L=CLR.filter(r=>r.client_id===c&&new Date(r.day+'T12:00:00').getTime()>=Date.now()-dias*864e5);
    const proj=(L.find(r=>r.project_id)||CLR.find(r=>r.client_id===c&&r.project_id)||{}).project_id;
    if(!proj)return '';
    const link=`<a class="btn" style="margin-top:12px;display:inline-flex" href="https://clarity.microsoft.com/projects/view/${esc(proj)}/dashboard" target="_blank" rel="noopener">Ver gravações e mapas de calor no Clarity ↗</a>`;
    const G=L.filter(r=>r.kind==='geral');
    if(!G.length)return `<div class="dg-c" style="margin-top:16px"><div class="dg-h"><b>Comportamento no site · Clarity</b></div><div class="empty">A primeira leitura do Clarity chega amanhã às 6h. Os números são guardados um dia por vez.</div>${link}</div>`;
    let ses=0,bots=0,ativo=0,rol=0,nr=0,raiva=0,mortos=0,volta=0;
    G.forEach(r=>{const t=met(r.data,'Traffic')[0]||{};const s=nv(t,['totalSessionCount']);ses+=s;bots+=nv(t,['totalBotSessionCount']);
      const e=met(r.data,'EngagementTime')[0]||{};ativo+=nv(e,['activeTime','totalTime'])*s;
      const sd=met(r.data,'ScrollDepth')[0]||{};if(s){rol+=nv(sd,['averageScrollDepth','scrollDepth'])*s;nr+=s}
      raiva+=nv(met(r.data,'RageClickCount')[0],['subTotal','sessionsCount']);mortos+=nv(met(r.data,'DeadClickCount')[0],['subTotal','sessionsCount']);
      volta+=nv(met(r.data,'QuickbackClick')[0],['subTotal','sessionsCount'])});
    const soma=(kind,dim)=>{const m={};L.filter(r=>r.kind===kind).forEach(r=>met(r.data,'Traffic').forEach(i=>{const k=i[dim]||'(sem)';m[k]=(m[k]||0)+nv(i,['totalSessionCount'])}));return Object.entries(m).sort((a,b)=>b[1]-a[1]).slice(0,10)};
    const pg=k=>{try{const u=new URL(k);return (u.pathname.replace(/\/$/,'')||'/')==='/'?'Home':u.pathname}catch(e){return k}};
    const t2=(tit,rows,f=x=>x)=>rows.length?`<div class="dg-c" style="margin-top:16px"><div class="dg-h"><b>${tit}</b><small>Clarity</small></div><div class="dg-t"><table><tr><th></th><th class="n">Sessões</th></tr>${rows.map(([k,v])=>`<tr><td>${esc(f(k))}</td><td class="n">${v}</td></tr>`).join('')}</table></div></div>`:'';
    const pgs={};soma('pagina','URL').forEach(([k,v])=>{const p=pg(k);pgs[p]=(pgs[p]||0)+v});
    return `<div class="dg-c" style="margin-top:16px"><div class="dg-h"><b>Comportamento no site · Clarity</b><small>${G.length} dia(s) lido(s)</small></div>
      <div class="bento" style="margin-top:8px">
       <div class="bx"><span class="lb">Sessões</span><div class="num">${ses}</div><span class="ft">${bots} de robôs, fora da conta</span></div>
       <div class="bx"><span class="lb">Tempo ativo médio</span><div class="num">${ses?seg(ativo/ses):'–'}</div><span class="ft">por sessão</span></div>
       <div class="bx"><span class="lb">Rolagem média</span><div class="num">${nr?Math.round(rol/nr)+'%':'–'}</div><span class="ft">da página</span></div>
       <div class="bx"><span class="lb">Cliques de raiva</span><div class="num">${raiva}</div><span class="ft">${mortos} cliques mortos · ${volta} voltas rápidas</span></div>
      </div>${link}</div>`+t2('Sessões por aparelho',soma('aparelho','Device'))+t2('Sessões por página',Object.entries(pgs).sort((a,b)=>b[1]-a[1]))+t2('Sessões por origem',soma('origem','Source'));
  }
  const PAL={dm:'Direct',bio:'Bio',story:'Stories',stories:'Stories',post:'Post',reels:'Reels',anuncio:'Anúncio',pagina:'Página',status:'Status'};
  const FON={instagram:'Instagram',facebook:'Facebook',whatsapp:'WhatsApp','meta-ads':'Anúncio Meta',site:'Site'};
  function origem(e){
    if(!e.source)return e.ref?'Sem UTM · '+e.ref:'Direto / sem origem';
    const f=FON[e.source]||e.source,m=PAL[e.medium]||e.medium;
    return [f,m,e.campaign?e.campaign.toUpperCase():''].filter(Boolean).join(' · ');
  }
  const pag=p=>{p=String(p||'/').replace(/\/$/,'')||'/';return p==='/'?'Home':p.replace(/^\//,'/')};
  const hora=s=>{const d=new Date(s);return d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})+' '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})};
  async function load(){if(busy)return;busy=true;ERR='';
    try{const since=new Date(Date.now()-90*864e5).toISOString();
      const {data,error}=await sb.from('site_events').select('*').gte('at',since).order('at',{ascending:false}).limit(10000);
      if(error)throw new Error(error.message);EV=data||[];
      const cr=await sb.from('site_clarity').select('*').gte('day',since.slice(0,10)).order('day',{ascending:false}).limit(2000);CLR=cr.data||[];
    }catch(x){EV=[];ERR=x.message}busy=false;render()}
  V.site=()=>{
    if(!EV){load();return shell(topb('Site e WhatsApp','Carregando…'))}
    const c=fv('sc',CL()[0]?.id),dias=+fv('sd','30'),lim=Date.now()-dias*864e5;
    const E=EV.filter(e=>e.client_id===c&&new Date(e.at).getTime()>=lim);
    const vis=E.filter(e=>e.kind==='visita'),zap=E.filter(e=>e.kind==='whatsapp');
    const pessoas=new Set(vis.map(e=>e.visitor).filter(Boolean)).size||vis.length;
    const tx=pessoas?Math.round(new Set(zap.map(e=>e.visitor).filter(Boolean)).size/pessoas*100):0;
    const by=(L,f)=>{const m={};L.forEach(e=>{const k=f(e);m[k]=m[k]||{v:new Set(),n:0,z:0};if(e.kind==='visita'){m[k].n++;m[k].v.add(e.visitor||e.id)}else m[k].z++});return Object.entries(m).sort((a,b)=>b[1].v.size-a[1].v.size||b[1].z-a[1].z)};
    const tab=(tit,rows)=>`<div class="dg-c" style="margin-top:16px"><div class="dg-h"><b>${tit}</b></div><div class="dg-t"><table><tr><th></th><th class="n">Pessoas</th><th class="n">Visitas</th><th class="n">WhatsApp</th></tr>${rows.map(([k,r])=>`<tr><td>${esc(k)}</td><td class="n">${r.v.size}</td><td class="n">${r.n}</td><td class="n">${r.z}</td></tr>`).join('')}</table></div></div>`;
    const ult=zap.slice(0,40);
    return shell(topb('Site e WhatsApp','Quem entrou no site, de onde veio e quem clicou para chamar no WhatsApp.')+`
     <div class="filters">${segF('sc',CL().map(k=>[k.id,k.name]))}${segF('sd',[['30','30 dias'],['7','7 dias'],['1','Hoje'],['90','90 dias']])}</div>
     ${ERR?`<div class="empty">Não consegui ler os dados (${esc(ERR)}).</div>`:''}
     <div class="bento" style="margin-top:14px">
      <div class="bx"><span class="lb">Pessoas no site</span><div class="num">${pessoas}</div><span class="ft">${vis.length} visitas a páginas</span></div>
      <div class="bx"><span class="lb">Cliques no WhatsApp</span><div class="num">${zap.length}</div><span class="ft">${tx}% das pessoas clicaram</span></div>
     </div>
     ${clarityBloco(c,dias)}
     ${E.length?tab('Por origem',by(E,origem))+tab('Por página',by(E,e=>pag(e.page)))+
      `<div class="dg-c" style="margin-top:16px"><div class="dg-h"><b>Últimos cliques no WhatsApp</b><small>Use a hora para achar a conversa no WhatsApp</small></div><div class="dg-t"><table><tr><th>Quando</th><th>Página</th><th>Botão</th><th>Origem</th></tr>${ult.map(e=>`<tr><td>${hora(e.at)}</td><td>${esc(pag(e.page))}</td><td>${esc(e.label||'')}</td><td>${esc(origem(e))}</td></tr>`).join('')||'<tr><td colspan="4">Nenhum clique ainda.</td></tr>'}</table></div></div>`
      :'<div class="empty">Ainda não chegou nenhuma visita deste cliente no período. Os dados aparecem assim que o site estiver enviando para a Stond.</div>'}`);
  };
})();
