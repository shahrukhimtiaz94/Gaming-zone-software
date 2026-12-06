import {readApiResponse} from './api-response.js';
import {VoiceAssistant} from './voice.js';
import {AIChatAssistant} from './ai-agent.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let state,user,tab='live',refreshPending=null,pollBackoffUntil=0,lastHistoryRefresh=0;
async function api(path,data,signal,keepalive=false){const r=await fetch('/api/'+path,{...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{}),...(signal?{signal}:{}),...(keepalive?{keepalive:true}:{})});return readApiResponse(r);}
function error(e){$('#error').textContent=e.message;}
const remainingBill=s=>Math.max(0,bill(s)-(s.paid_amount||0));
import {bookingPrice,priceDurations,sessionBill as bill,stationPrices} from './pricing.js';
const money=n=>'Rs '+Math.round(n).toLocaleString(),hours=n=>(n/3600000).toFixed(1)+'h';
function range(){const d=new Date();if($('#period').value==='day')d.setHours(0,0,0,0);else if($('#period').value==='week'){d.setDate(d.getDate()-6);d.setHours(0,0,0,0);}else{d.setDate(1);d.setHours(0,0,0,0);}return +d;}
function elapsed(s,from=0){return Math.max(0,Math.min(Date.now(),s.end,s.stopped??Infinity)-Math.max(s.start,from));}
async function init(){try{const s=await api('status');user=s.user;$('#auth').hidden=!!user;$('#dashboard').hidden=!user;$('#logout').hidden=!user;if(!user){$('#auth').innerHTML=`<div class="panel narrow"><h2>${s.setup?'Create owner account':'Welcome back'}</h2><p>${s.setup?'Server SETUP_KEY se pehla owner banayein.':'Apne staff ya owner account se login karein.'}</p><form id="login">${s.setup?'<label>Setup key<input name="key" type="password" required></label>':''}<label>Name<input name="name" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="primary">${s.setup?'Create owner':'Sign in'}</button></form></div>`;$('#login').onsubmit=async e=>{e.preventDefault();try{await api(s.setup?'setup':'login',Object.fromEntries(new FormData(e.target)));await init();}catch(e){error(e);}};return;}$('#identity').textContent=user.name+' · '+user.role;await refresh();}catch(e){error(e);}}
async function refresh(background=false){
 if(!user||background&&(document.hidden||Date.now()<pollBackoffUntil))return;
 if(refreshPending){
  if(background)return refreshPending;
  await refreshPending;
  if(!user)return;
  if(refreshPending)return refresh(false);
 }
 refreshPending=(async()=>{try{const history=!background||Date.now()-lastHistoryRefresh>=300000;const next=await api('state?history='+(history?'1':'0')+'&historyFrom='+(tab==='reports'?range():new Date().setHours(0,0,0,0))+'&audit='+(!background&&tab==='audit'?'1':'0'));state={...state,...next,sessions:next.sessions??state?.sessions??[],audit:next.audit??state?.audit??[]};if(history)lastHistoryRefresh=Date.now();pollBackoffUntil=0;$('#error').textContent='';render();}catch(e){if(e.code==='FIREBASE_QUOTA_EXCEEDED')pollBackoffUntil=Date.now()+300000;error(e);}finally{refreshPending=null;}})();
 return refreshPending;
}
function render(){renderBookingPrices();renderDeviceSettings();$('#floorCounts').textContent=state.devices.filter(d=>d.kind==='PC').length+' PCs · '+state.devices.filter(d=>d.kind==='PS5').length+' PlayStations · auto sync 30s';const now=Date.now(),today=new Date().setHours(0,0,0,0);const busy=state.devices.filter(d=>d.session).length;const daily=state.sessions.filter(s=>s.start>=today);$('#stats').innerHTML=[['ACTIVE SESSIONS',busy+'/'+state.devices.length,'Live booking status'],['AVAILABLE STATIONS',state.devices.length-busy,'Ready for a new session'],['TODAY’S BOOKINGS',money(daily.reduce((a,s)=>a+bill(s),0)),'Booked value · not cash received'],['TODAY’S ELAPSED',hours(state.sessions.reduce((a,s)=>a+elapsed(s,today),0)),'Session time · not verified PC use']].map(([a,b,c])=>`<div class="stat"><small>${a}</small><strong>${b}</strong><span>${c}</span></div>`).join('');
const selected=$('#station').value;$('#station').innerHTML=state.devices.map(d=>`<option value="${d.id}">${esc(d.name)}${d.session?' · Busy':''}</option>`).join('');if(selected)$('#station').value=selected;
$('#devices').innerHTML=state.devices.map(d=>{const s=d.session;return `<article class="device ${s?'busy':''}"><div class="top"><h3>${d.kind==='PS5'?'♜':'▣'} ${esc(d.name)}</h3><span class="pill">${s?'● IN SESSION':'○ AVAILABLE'}</span></div><p>${d.kind==='PS5'?'Manual PS5 control':!d.agent?'Agent not paired':!d.agent.online?'Agent offline / awaiting connection':'Agent: '+esc(d.agent.state)+' (reported)'}</p>${s?`<div class="timer">${Math.ceil((s.end-now)/60000)} <small>min left</small></div><div class="sub">${esc(s.customer)} · ${money(bill(s))}</div><p>${d.kind==='PC'?(d.agent?.online&&d.agent.session_id===s.id&&d.agent.session_end===s.end?'Agent ne latest time receive kiya (reported)':'Latest time agent tak pohanchna baqi hai'):''}</p><button data-extend="${s.id}">+ Time barhayein</button><button data-stop="${s.id}">End session</button>`:`<div class="idle">Waiting for next player</div><div class="sub">${money(d.rate)} / hour</div><button data-select="${d.id}">+ Book station</button>`}</article>`;}).join('');
$('#requestCount').textContent=`(${state.requests.length})`;$('#requests').innerHTML=state.requests.map(r=>`<div class="request"><strong>${esc(r.customer)} · ${esc(state.devices.find(d=>d.id===r.device_id)?.name||'Removed station')}</strong><p>${r.minutes} minutes · ${money(bookingPrice(stationPrices(state.prices,state.devices.find(d=>d.id===r.device_id)),r.minutes,state.devices.find(d=>d.id===r.device_id)?.rate||0))}</p><button data-approve="${r.id}">Approve & start</button><button data-reject="${r.id}">Reject</button></div>`).join('')||'<p>No pending requests.</p>';
const from=range(),ss=state.sessions.filter(s=>s.start>=from);$('#usage').innerHTML=state.devices.map(d=>{const rows=state.sessions.filter(s=>s.device_id===d.id&&Math.min(s.end,s.stopped??Infinity)>from);return `<div class="usage"><h2>${esc(d.name)}</h2><p>${hours(rows.reduce((a,s)=>a+elapsed(s,from),0))} elapsed · ${hours(ss.filter(s=>s.device_id===d.id).reduce((a,s)=>a+s.end-s.start,0))} booked</p></div>`;}).join('');$('#history').innerHTML=ss.map(s=>`<tr><td>${esc(s.customer)}<small>${esc(s.device)}</small></td><td>${new Date(s.start).toLocaleString()}</td><td>${hours(s.end-s.start)}</td><td>${hours(elapsed(s))}</td><td>${money(bill(s))}</td><td>${s.paid?'Received':`${money(s.paid_amount||0)} received · ${money(remainingBill(s))} due ${user.role==='owner'?`<button data-pay="${s.id}">Mark balance received</button>`:''}`}</td><td>${esc(s.staff)}${s.stopped===null?`<button data-extend="${s.id}">+ Time</button>`:''}</td></tr>`).join('')||'<tr><td colspan="7">Is period mein koi session nahi.</td></tr>';$('#events').innerHTML=user.role!=='owner'?'<p>Owner access required.</p>':state.audit.map(a=>`<div class="event"><small>${new Date(a.time).toLocaleString()} · ${esc(a.actor)}</small>${esc(a.action)}</div>`).join('')||'<p>No activity yet.</p>';}
$('nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(!b)return;tab=b.dataset.tab;document.querySelectorAll('.tab').forEach(s=>s.hidden=s.id!==tab);document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x===b));$('#title').textContent=b.textContent.trim().slice(1).trim();if(tab==='reports'||tab==='audit')void refresh();};$('nav button').classList.add('active');
$('#booking').onsubmit=async e=>{e.preventDefault();if(assistant.submitting)return;assistant.stop();try{await api('request',Object.fromEntries(new FormData(e.target)));e.target.customer.value='';await refresh();}catch(e){error(e);}};
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;try{if(b.dataset.extend){const id=Number(b.dataset.extend);const s=state.devices.find(d=>d.session?.id===id)?.session??state.sessions.find(s=>s.id===id);if(!s)return;const answer=prompt('Kitne extra minutes? (5–720)', '60');if(answer===null)return;const minutes=Number(answer);if(!Number.isInteger(minutes)||minutes<5||minutes>720)throw Error('5 se 720 minutes enter karein.');if(!confirm(`${s.customer}: ${minutes} minutes aur ${money(bookingPrice(stationPrices(state.prices,(state.allDevices??state.devices).find(d=>d.id===s.device_id)),minutes,s.rate))} extra approve karein? Offline PC ko naya time connection ke baad milega.`))return;b.disabled=true;try{const result=await api('extend',{id:s.id,minutes,expectedEnd:s.end});await refresh();alert(result.message);}finally{b.disabled=false;}return;}if(b.dataset.select){assistant.stop();$('#station').value=b.dataset.select;$('#booking input').focus();}for(const action of ['approve','reject','stop','pay'])if(b.dataset[action]){if(action!=='reject'&&!confirm(action==='approve'?'Session approve karke timer shuru karein?':action==='pay'?'Payment receive ho gayi hai?':'Session abhi end karein? Full booked bill rahega.'))return;await api(action,{id:b.dataset[action]});await refresh();}}catch(e){error(e);}});
$('#staff').onsubmit=async e=>{e.preventDefault();try{await api('staff',Object.fromEntries(new FormData(e.target)));e.target.reset();alert('Staff account created');await refresh();}catch(e){error(e);}};$('#logout').onclick=async()=>{bookingAssistant.stop();aiAssistant.clear();$('#voiceLog').replaceChildren();$('#deviceKey').value='';$('#keyBox').hidden=true;await api('logout',{});user=null;state=undefined;lastHistoryRefresh=0;await init();};$('#period').onchange=()=>void refresh();
setInterval(()=>{$('#clock').textContent=new Date().toLocaleString('en-PK',{dateStyle:'full',timeStyle:'short'});},1000);setInterval(()=>void refresh(true),30000);init();

$('#pair').onsubmit=async e=>{e.preventDefault();if(!confirm('Is PC ki purani key band ho jayegi. Nayi key banayein?'))return;try{const r=await api('device-key',{device:Number(e.target.device.value)});$('#deviceKey').value=r.key;$('#deviceKey').type='password';$('#keyBox').hidden=false;await refresh();}catch(e){error(e);}};
$('#showKey').onclick=()=>{$('#deviceKey').type=$('#deviceKey').type==='password'?'text':'password';};
$('#revoke').onclick=async()=>{if(!confirm('PC ki key revoke karein? Agent next contact par block karega; offline PC expiry tak chal sakta hai.'))return;try{await api('device-key',{device:Number($('#pair [name=device]').value),revoke:true});$('#deviceKey').value='';$('#keyBox').hidden=true;await refresh();}catch(e){error(e);}};

let assistant;
const voiceOptions={
 synthesize:(text,signal)=>api('voice/speak',{text},signal),
 getDevices:async()=>{const next=await api('state?history=0&audit=0');state={...state,...next,sessions:state?.sessions||[],audit:state?.audit||[]};render();return next.devices.map(d=>({...d,bookingPrices:stationPrices(next.prices,d)}));},
 createRequest:async draft=>{await api('request',draft);await refresh();},
 onFields:draft=>{if(draft.device!==null)$('#station').value=String(draft.device);if(draft.minutes!==null)$('#booking [name=minutes]').value=draft.minutes;if(draft.customer)$('#booking [name=customer]').value=draft.customer;},
 onMessage:(role,text)=>{const row=document.createElement('p');const label=document.createElement('strong');label.textContent=role==='you'?'You: ':'Assistant: ';row.append(label,document.createTextNode(text));$('#voiceLog').append(row);while($('#voiceLog').children.length>12)$('#voiceLog').firstElementChild.remove();row.scrollIntoView({block:'nearest'});},
 onStatus:text=>{$('#dashboardAIStatus').textContent=text;$('#voiceNote').textContent=text;$('#voice').setAttribute('aria-pressed',String(assistant.active));},
 onSubmitting:busy=>{$('#booking button').disabled=busy;$('#voice').disabled=busy;$('#voiceRetry').disabled=busy;$('#voicePreview').disabled=busy;$('#aiSend').disabled=busy;$('#aiCheck').disabled=busy;},
 onWakeHeard:text=>{const heard='Naam ka intezar · Suna: '+String(text).slice(0,100);$('#wakeHeard').textContent=heard;if(assistant.handsFreeEnabled&&!assistant.active){$('#dashboardWakeHeard').hidden=false;$('#dashboardWakeHeard').textContent=heard;}},
 onHandsFree:enabled=>{if(!enabled){$('#dashboardWakeHeard').textContent='';$('#dashboardWakeHeard').hidden=true;}$('#dashboardAI').setAttribute('aria-pressed',String(enabled));$('#dashboardAI').textContent='✦ '+($('#wakeName').value.trim()||'Maya')+' AI · Hands-free '+(enabled?'ON':'OFF');$('#dashboardAI').classList.toggle('enabled',enabled);$('#handsFree').setAttribute('aria-pressed',String(enabled));$('#handsFree').textContent=enabled?'⏹ Hands-free off karein':'🎙 Hands-free on karein';$('#handsFreeState').textContent=enabled?'Mic enabled: naam lene par conversation shuru. OK thanks par wake mode; hands-free off par mic aur auto-booking band.':'Hands-free off. Microphone band hai.';},
 wakeWord:()=>$('#wakeName').value.trim()||'Maya',
 language:()=>$('#voiceLanguage').value,voiceName:()=>$('#voiceChoice').value
};
const bookingAssistant=new VoiceAssistant(voiceOptions);
const aiAssistant=new AIChatAssistant({...voiceOptions,
 handsFreeControl:body=>api('assistant/handsfree',body,undefined,body.mode==='disable'),
 onAutoBooking:state=>{if(state.warning||state.pending==='disable'||state.confirmed||state.enabled)$('#dashboardAIStatus').textContent=state.warning||(state.pending==='disable'?'Mic band hai. Server-off confirmation ka intezar hai.':state.confirmed?'Hands-free aur auto-booking server par OFF hain.':'Auto-booking ON. Paas se di gayi PC booking command session start kar sakti hai.');$('#autoBookingState').textContent=state.warning||(state.enabled?'AUTO-BOOKING ON: poori details par PC session khud start hoga. Koi bhi paas se command de sakta hai.':state.pending==='enable'?'Auto-booking on ho rahi hai…':state.pending==='disable'?'Mic band hai. Server par auto-booking off hone ki tasdeeq ho rahi hai…':'Auto-booking OFF. Staff confirmation zaroori hai.');if(state.pending==='enable'){$('#handsFree').textContent='Cancel hands-free';$('#dashboardAI').textContent='◌ Maya AI · Connecting…';}},
 onExecutions:async bookings=>{await refresh();for(const b of bookings){const row=document.createElement('p');row.textContent=`AUTO START: ${b.device}, ${b.customer}, ${b.minutes} minutes, Rs ${b.bill}. Agent delivery dashboard par check karein.`;$('#voiceLog').append(row);}},
 chat:(body,signal)=>api('assistant/chat',body,signal),onActions:cards=>{
 $('#aiActions').replaceChildren();for(const card of cards){const row=document.createElement('div');row.className='request';const text=document.createElement('p');text.textContent=card.summary;const button=document.createElement('button');button.textContent=card.action==='pay'?'Owner: payment received confirm karein':['update_rate','add_station','rename_station','archive_station','restore_station'].includes(card.action)?'Owner: station change confirm karein':'Staff: action confirm karein';button.dataset.aiConfirm=card.id;button.dataset.summary=card.summary;row.append(text,button);$('#aiActions').append(row);}
}});
assistant=aiAssistant;
$('#assistantMode').onchange=()=>{assistant.stop();assistant=$('#assistantMode').value==='ai'?aiAssistant:bookingAssistant;$('#aiChat').hidden=assistant!==aiAssistant;$('#voiceNote').textContent=assistant===aiAssistant?'Real AI: apna sawal bol kar ya type karke poochein.':'Basic booking dialogue: PC, duration aur naam batayein.';};
$('#aiChat').onsubmit=async e=>{e.preventDefault();const input=$('#aiMessage'),text=input.value.trim();if(!text||aiAssistant.submitting)return;input.value='';await aiAssistant.send(text);};
$('#aiCheck').onclick=async()=>{assistant.stop();await aiAssistant.send('Hello. Connection test: reply briefly in Roman Urdu with the required speech translations. Do not use any tools or prepare actions.');};
$('#aiClear').onclick=()=>{aiAssistant.clear();$('#voiceLog').replaceChildren();};
document.addEventListener('click',async e=>{const button=e.target.closest('[data-ai-confirm]');if(!button)return;const wasActive=assistant.active,resumeConversation=wasActive||assistant.handsFreeEnabled;assistant.stop(undefined,true);if(!confirm(button.dataset.summary+'\nIs action ko ab apply karein?')){if(resumeConversation){assistant.active=true;assistant.listen();}return;}button.disabled=true;try{const result=await api('assistant/confirm',{id:button.dataset.aiConfirm});button.closest('.request').remove();await refresh();await aiAssistant.confirmed(result,assistant===aiAssistant&&resumeConversation);if(assistant!==aiAssistant){if(wasActive){assistant.active=true;assistant.listen();}else if(assistant.handsFreeEnabled)assistant.queueListening(assistant.turn,'wake');}}catch(e){error(e);button.disabled=false;if(resumeConversation){assistant.active=true;assistant.listen();}}});

const toggleHandsFree=()=>{if(assistant!==aiAssistant){assistant.stop();assistant=aiAssistant;$('#assistantMode').value='ai';$('#aiChat').hidden=false;}if(assistant.handsFreeEnabled||assistant.enablingHandsFree)assistant.stop();else void assistant.enableHandsFree();};$('#handsFree').onclick=toggleHandsFree;$('#dashboardAI').onclick=toggleHandsFree;
$('#wakeName').onchange=()=>{assistant.stop('Naam badal gaya. Hands-free dobara on karein.');try{localStorage.setItem('nexusWakeNameV3',$('#wakeName').value.trim());}catch{}};
try{const saved=localStorage.getItem('nexusWakeNameV3');if(saved&&saved.length<=30)$('#wakeName').value=saved;}catch{}
$('#voice').onclick=()=>assistant.start();$('#voicePreview').onclick=()=>assistant.preview();$('#voiceRetry').onclick=()=>assistant.listen();$('#voiceStop').onclick=()=>assistant.stop();
$('#voiceLanguage').onchange=()=>assistant.stop('Zaban badal gayi. Talk to assistant se dobara shuru karein.');
$('#voiceChoice').onchange=()=>assistant.stop('Voice badal gayi. Talk to assistant se dobara shuru karein.');
$('#booking').addEventListener('input',e=>{if(e.isTrusted&&assistant.active)assistant.stop('Form manually change hua. Voice band hai; form submit karein ya assistant dobara shuru karein.');});
function loadVoices(){const selected=$('#voiceChoice').value;$('#voiceChoice').replaceChildren(new Option('Free browser / system voice',''));for(const voice of window.speechSynthesis?.getVoices()||[])$('#voiceChoice').add(new Option(`${voice.name} (${voice.lang})`,voice.name));if(selected)$('#voiceChoice').value=selected;}
loadVoices();window.speechSynthesis?.addEventListener('voiceschanged',loadVoices);

function pauseHiddenMicrophone(){if(document.hidden){bookingAssistant.stop('Tab background mein hai. Mic band hai; wapas aakar hands-free dobara enable karein.');aiAssistant.stop('Tab background mein hai. Mic band hai; wapas aakar hands-free dobara enable karein.');}}
document.addEventListener('visibilitychange',pauseHiddenMicrophone);
window.addEventListener('pagehide',()=>{bookingAssistant.stop();aiAssistant.stop();});

function renderDeviceSettings(){
 const owner=user?.role==='owner';$('#addDevice').hidden=!owner;
 const selected=$('#pairDevice').value;$('#pairDevice').replaceChildren(...state.devices.filter(d=>d.kind==='PC').map(d=>new Option(`${d.name} — device ID ${d.id}`,String(d.id))));if([...$('#pairDevice').options].some(o=>o.value===selected))$('#pairDevice').value=selected;
 // Do not replace owner inputs while editing a rate/name during the periodic refresh.
 if($('#deviceSettings').contains(document.activeElement))return;
 $('#deviceSettings').replaceChildren();for(const d of state.allDevices||state.devices){
  const row=document.createElement('form');row.className='device-setting';row.dataset.deviceId=d.id;
  const heading=document.createElement('strong');heading.textContent=`${d.name} · ${d.kind} · ID ${d.id}${d.archived?' · Removed':''}`;
  const name=document.createElement('input');name.name='name';name.value=d.name;name.maxLength=40;name.required=true;name.disabled=!owner||Boolean(d.archived);name.setAttribute('aria-label',d.name+' name');
  const rate=document.createElement('input');rate.name='rate';rate.type='number';rate.min='1';rate.max='100000';rate.value=d.rate;rate.required=true;rate.disabled=!owner||Boolean(d.archived);rate.setAttribute('aria-label',d.name+' hourly rate');
  const save=document.createElement('button');save.textContent='Save';save.type='submit';save.disabled=!owner||Boolean(d.archived);
  const remove=document.createElement('button');remove.type='button';remove.textContent=d.archived?'Restore':'Remove';remove.disabled=!owner;
  row.append(heading,name,rate,save,remove);$('#deviceSettings').append(row);
  row.onsubmit=async e=>{e.preventDefault();try{await api('devices',{mode:'update',id:d.id,name:name.value,rate:Number(rate.value)});document.activeElement?.blur();await refresh();}catch(e){error(e);}};
  remove.onclick=async()=>{if(!confirm(d.archived?`${d.name} restore karein?`:`${d.name} remove karein? Purani reports retained rahengi. Running/pending booking ho to removal reject hogi.`))return;try{await api('devices',{mode:d.archived?'restore':'archive',id:d.id});document.activeElement?.blur();await refresh();}catch(e){error(e);}};
 }
}
const priceForm=$('#bookingPrices');
const priceScopeLabel=document.createElement('label');
priceScopeLabel.textContent='Apply prices to';
const priceScope=document.createElement('select');
priceScopeLabel.append(priceScope);
priceForm.append(priceScopeLabel);
priceScope.onchange=()=>{
 delete priceForm.dataset.editing;
 $('#bookingPriceStatus').textContent='';
 renderBookingPrices();
};
for(const minutes of priceDurations){
 const label=document.createElement('label');
 label.textContent=minutes===120?'2 hours':minutes===180?'3 hours':minutes+' minutes';
 const input=document.createElement('input');
 Object.assign(input,{name:String(minutes),type:'number',min:1,max:100000,required:minutes!==120});
 label.append(input);
 priceForm.append(label);
}
const savePrices=document.createElement('button');
savePrices.className='primary';
savePrices.textContent='Save booking prices';
priceForm.append(savePrices);
priceForm.oninput=event=>{if(event.target===priceScope)return;priceForm.dataset.editing='true';$('#bookingPriceStatus').textContent='';};
function renderBookingPrices(){
 $('#bookingPricePanel').hidden=user.role!=='owner';
 if(user.role!=='owner'||priceForm.dataset.editing)return;
 const selected=priceScope.value;
 const pcs=state.devices.filter(d=>d.kind==='PC');
 priceScope.replaceChildren(new Option('All PCs',''),...pcs.map(d=>new Option(d.name,String(d.id))));
 priceScope.value=pcs.some(d=>String(d.id)===selected)?selected:'';
 const station=pcs.find(d=>String(d.id)===priceScope.value);
 const prices=station?stationPrices(state.prices,station):state.prices?.all;
 for(const minutes of priceDurations)priceForm.elements.namedItem(String(minutes)).value=prices?.[minutes]??'';
}
priceForm.onsubmit=async event=>{
 event.preventDefault();
 const deviceId=priceScope.value?Number(priceScope.value):null;
 if(deviceId===null&&Object.keys(state.prices?.byDevice??{}).length&&!confirm('All PCs ke individual prices replace karein?'))return;
 savePrices.disabled=true;
 try{
  const prices=Object.fromEntries([...new FormData(priceForm)].filter(([,value])=>value!=='').map(([key,value])=>[key,Number(value)]));
  const result=await api('booking-prices',{prices,deviceId});
  state.prices=result.prices;
  delete priceForm.dataset.editing;
  $('#bookingPriceStatus').textContent='Booking prices saved.';
  await refresh();
 }catch(e){error(e);}finally{savePrices.disabled=false;}
};
$('#addDevice').onsubmit=async e=>{e.preventDefault();try{const body=Object.fromEntries(new FormData(e.target));await api('devices',{mode:'add',...body,rate:Number(body.rate)});e.target.reset();e.target.rate.value='300';await refresh();}catch(e){error(e);}};
