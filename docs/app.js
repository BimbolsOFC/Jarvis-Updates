import {newPhone,normalizeCode,derivePhoneKey,hex,sha,seal,open} from './crypto.js';
import {DeliveryQueue} from './delivery.js';
const RELAY='https://jarvis-phone-relay.outgoingring2.chatgpt.site', $=id=>document.getElementById(id);
let pairing=null,cipher=null,epoch='',online=false,polling=false,timer=null,delay=2000,voice=false,recognition=null,speaking=false,lastEvent=0,firstSnapshot=true,seq=0,promptInstall=null,screenPending=false,sending=false,locale='en-GB';
const pending=new Map(),seenResults=new Set();
let delivery=new DeliveryQueue(),protocol=1,lastFinished='',taskSnapshotSeen=false,deliveryWarning='',activeTask=false,screenAllowed=true;
async function saveDelivery(){if(pairing){pairing.outbox=delivery.saved();if(pairing.remember)await stored('put',pairing)}}
function showTasks(status){
  protocol=status.protocol||1;$('taskDashboard').hidden=protocol<2;
  const rows=Array.isArray(status.tasks)?status.tasks:[],active=rows.find(row=>!row.ended);
  const wasActive=activeTask;activeTask=!!active;screenAllowed=protocol<2||status.permissions?.screen===true;
  if(wasActive&&!activeTask&&voice&&!speaking)hear();
  $('tasks').textContent=rows.slice(0,5).map(row=>{const plan=row.plan||{};return row.state.replaceAll('_',' ').toUpperCase()+': '+row.title+(plan.steps?.length?'\n'+plan.completed+'/'+plan.steps.length+' verified\n'+plan.steps.map((s,i)=>(i<plan.completed?'✓ ':'○ ')+s).join('\n'):'')}).join('\n\n')||'Your phone tasks will appear here.';
  $('pause').disabled=!online||!active||['paused','pausing'].includes(active.state);$('resume').disabled=!online||!active||!['paused','pausing'].includes(active.state);
  $('phonePermissions').textContent=protocol>=2?'This phone · Computer tasks: '+(status.permissions?.tasks?'on':'off')+' · Window viewing: '+(status.permissions?.screen?'on':'off')+'. Change permissions on the PC.':'';
  const finished=rows.find(row=>row.ended);
  if(finished){if(taskSnapshotSeen&&lastFinished!==finished.id&&'Notification'in window&&Notification.permission==='granted'&&$('notify').dataset.enabled==='true')navigator.serviceWorker?.ready.then(reg=>reg.showNotification('Jarvis task '+finished.state.replaceAll('_',' '),{body:'Open Jarvis Companion to review the result.',tag:'jarvis-task-'+finished.id,icon:'./icon-192.png'})).catch(()=>{});lastFinished=finished.id;}taskSnapshotSeen=true;
}
const isPt=navigator.language.toLowerCase().startsWith('pt');
function hint(value){$('feedback').textContent=value}
function connection(value){$('connectionState').textContent=value;$('status').textContent=value}
async function database(){return new Promise((resolve,reject)=>{const request=indexedDB.open('jarvis-phone-pairing',1);request.onupgradeneeded=()=>request.result.createObjectStore('settings');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(Error('Browser storage is unavailable. You can connect for this visit.'))})}
async function stored(action,value){const db=await database();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('settings',action==='get'?'readonly':'readwrite'),store=tx.objectStore('settings');const request=action==='get'?store.get('pairing'):action==='delete'?store.delete('pairing'):store.put(value,'pairing');tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(Error('Could not save this phone’s pairing.'))})}finally{db.close()}}
async function api(path,data,auth=true){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);try{const headers={Accept:'application/json'};if(data!==undefined)headers['Content-Type']='application/json';if(auth&&pairing)headers.Authorization='Bearer '+pairing.token;const response=await fetch(RELAY+path,{method:data===undefined?'GET':'POST',headers,body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error'});const text=await response.text();if(text.length>2600000)throw Error('Connection response is too large.');const result=JSON.parse(text);if(!response.ok){const error=Error(result.error||'Connection failed.');error.status=response.status;throw error}return result}finally{clearTimeout(timeout)}}
const path=action=>'/v1/'+pairing.code+'/phone/'+pairing.id+'/'+action;
function showPaired(){ $('pairForm').hidden=true;$('session').hidden=false;$('forget').hidden=false;hint('Waiting for approval on your PC. Open MainFrame → Phone access.');connection('Checking your saved connection…') }
function setControls(){const ready=online&&!!epoch&&!document.hidden;for(const id of ['send','stop','voice','screenButton'])$(id).disabled=!ready;$('send').disabled=!ready||sending||delivery.chatPending||activeTask;$('voice').disabled=!ready||activeTask;$('screenButton').disabled=!ready||!screenAllowed;if(!ready){$('pause').disabled=true;$('resume').disabled=true}}
async function pair(event){event.preventDefault();$('pair').disabled=true;try{
  const code=normalizeCode($('code').value),phone=await newPhone();pairing={...phone,code,name:($('phoneName').value.trim()||'My Android phone').slice(0,40),remember:$('remember').checked};
  const result=await api('/v1/'+code+'/join',{publicKey:phone.publicKey,name:pairing.name,tokenHash:hex(await sha(phone.token))},false);
  if(result.id!==phone.id)throw Error('Invalid phone identity response.');cipher=await derivePhoneKey(phone,code,result.publicKey,result.signingKey);
  pairing.pcPublic=result.publicKey;pairing.signingKey=result.signingKey;
  delivery=new DeliveryQueue();
  if(pairing.remember){try{await stored('put',pairing)}catch(e){pairing.remember=false;deliveryWarning='Browser storage is unavailable. This connection lasts for this visit only.';$('deliveryNotice').textContent=deliveryWarning}}
  showPaired();schedule(0);
}catch(error){pairing=null;cipher=null;hint(error.message)}finally{$('pair').disabled=false}}
function schedule(ms=delay){clearTimeout(timer);if(pairing&&!document.hidden)timer=setTimeout(poll,ms)}
async function poll(){if(polling||!pairing||document.hidden)return;polling=true;const current=pairing,key=cipher;try{
  const state=await api(path('state'));online=false;
  if(pairing!==current)return;
  if(state.status!=='approved'){connection('Waiting for approval on the PC');hint('Approve this phone under MainFrame → Phone access.');setControls();delay=2000;return}
  if(state.state){const data=await open(key,state.state);if(pairing!==current)return;if(typeof data.epoch!=='string'||!Number.isFinite(data.at)||!data.status||!Array.isArray(data.status.events))throw Error('Invalid encrypted PC reply.');
    const changedEpoch=epoch!==data.epoch;if(changedEpoch){epoch=data.epoch;seq=0;firstSnapshot=true;lastEvent=0;}
    if(data.at>=seq){seq=data.at;online=state.online&&Math.abs(Date.now()/1000-data.at)<45;const s=data.status;
      locale=s.locale||locale;connection(online?s.state:'Jarvis is offline. Reconnecting…');hint(online?'Connected securely. Your API keys stay on your PC.':'Keep Jarvis open with phone access enabled. This phone will reconnect automatically.');
      $('chat').textContent=s.events.map(e=>(e.kind==='user'?'YOU':'JARVIS')+': '+String(e.text)).join('\n\n');
      for(const event of s.events){if(!firstSnapshot&&event.id>lastEvent&&event.kind==='assistant'&&voice)speak(String(event.text),s.locale||'en-GB');lastEvent=Math.max(lastEvent,Number(event.id)||0)}firstSnapshot=false;
      showTasks(s);
    }
  }else{connection('Paired. Waiting for Jarvis…');hint('The PC is preparing your encrypted connection.')}
  const ack=[];
  for(const row of state.results||[]){const result=await open(key,row.box);if(pairing!==current)return;if(result.id!==row.id)throw Error('Invalid response identity.');if(!seenResults.has(row.id)){
    const action=pending.get(row.id);if(result.error)hint(result.error);else if(!document.hidden&&action==='screen'&&result.result?.image){const source=result.result.image;if(typeof source==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(source)){$('screen').src=source;$('screen').hidden=false}}
    if(action==='screen')screenPending=false;pending.delete(row.id);delivery.complete(row.id);await saveDelivery();seenResults.add(row.id);if(seenResults.size>100)seenResults.delete(seenResults.values().next().value);
  }ack.push(row.id)}
  if(pairing!==current)return;
  if(delivery.retire(epoch,Date.now()/1000)){await saveDelivery();deliveryWarning='A previous request expired or the PC restarted. It will not be replayed. Check the conversation before asking again.';$('deliveryNotice').textContent=deliveryWarning;const ids=new Set(delivery.items.map(row=>row.id));for(const id of pending.keys())if(!ids.has(id))pending.delete(id);screenPending=false;}
  if(ack.length)await api(path('ack'),{ids:ack});
  if(online)for(const row of delivery.due(epoch,Date.now()/1000)){if(pairing!==current)return;await api(path('send'),{id:row.id,box:row.box});delivery.sent(row.id,Date.now()/1000);}
  delay=online&&$('status').textContent==='Working'?2000:6000;setControls();
}catch(error){if(pairing!==current)return;online=false;screenPending=false;setControls();connection(navigator.onLine?'Reconnecting…':'Offline. Waiting for internet…');hint(error.message);delay=Math.min(30000,Math.max(2000,delay*2));if(error.status===401){await forget(false);hint('Pairing expired or was revoked. Enter your code and approve this phone again.')}}finally{polling=false;schedule()}}
async function command(action,data={}){
  if(!online||!epoch||document.hidden){hint('Wait for your PC to reconnect first.');return false}
  const current=pairing,id=crypto.randomUUID().replaceAll('-',''),at=Date.now()/1000;
  if(new TextEncoder().encode(JSON.stringify(data)).length>8000){hint('Shorten this request to 8,000 UTF-8 bytes or fewer.');return false}
  try{
    const box=await seal(cipher,{id,epoch,at,action,data});if(pairing!==current)return false;
    delivery.add({id,box,epoch,at,action});pending.set(id,action);await saveDelivery();if(pairing!==current)return false;
  }catch(error){delivery.complete(id);pending.delete(id);hint(error.message);return false}
  try{const row=delivery.items.find(r=>r.id===id);await api(path('send'),{id,box:row.box});delivery.sent(id,Date.now()/1000);hint('Request sent to Jarvis.');}
  catch(error){hint('Delivery is not confirmed yet. Reconnecting with the same request ID; do not send it again.');}
  schedule(300);return true;
}
async function send(){const text=$('message').value.trim();if(!text||sending)return;if(activeTask){hint('Finish or cancel your current phone task before sending another.');return}sending=true;$('send').disabled=true;try{if(await command('chat',{text}))$('message').value=''}finally{sending=false;setControls()}}
function stopVoice(){voice=false;speaking=false;if(recognition)recognition.stop();if('speechSynthesis' in window)speechSynthesis.cancel();$('voice').textContent='Start voice chat'}
function hear(){if(voice&&!speaking&&!activeTask&&!document.hidden&&recognition)try{recognition.start()}catch{}}
function speak(text,locale){if(!('speechSynthesis'in window))return;speaking=true;if(recognition)recognition.stop();const u=new SpeechSynthesisUtterance(text);u.lang=locale;u.onend=u.onerror=()=>{speaking=false;hear()};speechSynthesis.speak(u)}
function toggleVoice(){if(voice){stopVoice();return}const R=window.SpeechRecognition||window.webkitSpeechRecognition;if(!R){hint('This browser does not support voice recognition. Use typed chat or keyboard dictation.');return}voice=true;recognition=new R();recognition.lang=locale;recognition.onresult=e=>{$('message').value=e.results[0][0].transcript;send()};recognition.onend=()=>{if(voice&&!speaking)setTimeout(hear,700)};recognition.onerror=e=>{stopVoice();hint('Microphone: '+e.error+'. Typed chat remains available.')};$('voice').textContent='End voice chat';hear()}
async function forget(remote=true){const current=pairing;stopVoice();clearTimeout(timer);if(remote&&pairing)try{await api(path('forget'),{})}catch{}if(pairing!==current)return;pairing=null;cipher=null;epoch='';online=false;pending.clear();seenResults.clear();delivery=new DeliveryQueue();lastFinished='';taskSnapshotSeen=false;activeTask=false;screenAllowed=true;$('tasks').textContent='';$('phonePermissions').textContent='';$('chat').textContent='';$('deliveryNotice').textContent='';$('screen').removeAttribute('src');$('screen').hidden=true;$('session').hidden=true;$('pairForm').hidden=false;$('forget').hidden=true;try{await stored('delete')}catch{}setControls();hint('This phone’s saved pairing has been removed.');}
$('pairForm').onsubmit=pair;$('send').onclick=send;$('message').onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send()}};
$('stop').onclick=()=>{stopVoice();command('stop')};$('voice').onclick=toggleVoice;
$('screenButton').onclick=async()=>{if(!$('screen').hidden){$('screen').hidden=true;$('screen').removeAttribute('src');return}if(screenPending)return;screenPending=true;if(!await command('screen'))screenPending=false};
$('forget').onclick=()=>forget(true);
$('pause').onclick=()=>command('pause');$('resume').onclick=()=>command('resume');
$('notify').onclick=async()=>{if(!('Notification'in window)){hint('Notifications are unavailable in this browser.');return}if($('notify').dataset.enabled==='true'){$('notify').dataset.enabled='false';$('notify').textContent='Enable completion notifications';return}const result=await Notification.requestPermission();if(result==='granted'){$('notify').dataset.enabled='true';$('notify').textContent='Disable completion notifications';hint('Completion notifications are on for this visit. They require the app to be open.')}else hint('Notifications were not enabled. Task results remain in the dashboard.')};
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(timer);stopVoice();$('screen').hidden=true;$('screen').removeAttribute('src');online=false;setControls()}else{delay=2000;schedule(0)}});
window.addEventListener('online',()=>{delay=2000;schedule(0)});window.addEventListener('offline',()=>{online=false;setControls();connection('Offline. Waiting for internet…')});
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptInstall=event;$('install').textContent=isPt?'Instalar aplicação':'Install app'});
$('install').onclick=async()=>{if(promptInstall){await promptInstall.prompt();await promptInstall.userChoice;promptInstall=null}else $('installHelp').showModal()};$('closeInstall').onclick=()=>$('installHelp').close();
window.addEventListener('appinstalled',()=>{$('install').hidden=true});if(matchMedia('(display-mode: standalone)').matches)$('install').hidden=true;
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{scope:'./'}).catch(()=>{});
async function boot(){setControls();try{const code=new URLSearchParams(location.hash.slice(1)).get('code');if(code)$('code').value=normalizeCode(code);if(location.hash)history.replaceState(null,'',location.pathname+location.search)}catch(e){hint(e.message)}
  try{const saved=await stored('get');if(saved){normalizeCode(saved.code);cipher=await derivePhoneKey(saved,saved.code,saved.pcPublic,saved.signingKey);pairing=saved;try{delivery=new DeliveryQueue(saved.outbox||[]);for(const row of delivery.items)pending.set(row.id,row.action)}catch(e){delivery=new DeliveryQueue();$('deliveryNotice').textContent=e.message}showPaired();schedule(0)}}catch(e){hint('Saved pairing is unavailable. Enter your connection code to pair again.')}
}
const english={};document.querySelectorAll('[data-t]').forEach(node=>english[node.dataset.t]=node.innerHTML);
const portuguese={tasksTitle:'As tuas tarefas',pauseTask:'Pausar tarefa',resumeTask:'Retomar tarefa',notifyTasks:'Ativar avisos de conclusão',notifyHelp:'Os avisos opcionais exigem a aplicação aberta. As notificações push em segundo plano não estão ativas. Uma ação já enviada ao PC pode terminar antes da pausa.',install:'Instalar no Android',eyebrow:'O teu assistente, sempre à mão',headline:'O teu Jarvis.<br><em>Um código.</em>',intro:'Emparelha o telemóvel uma vez. Volta ao mesmo assistente sem escrever um endereço IP.',local:'Aprovado no teu PC. Encriptado entre dispositivos.',background:'Podes sair da aplicação: o PC continua a tarefa. Ao voltar, a ligação é retomada e as respostas são carregadas. Mantém o Jarvis e o PC ligados e com internet.',connect:'Liga-te ao teu Jarvis',code:'Código de ligação do Jarvis',codeHelp:'Encontra-o no MainFrame → Phone access. O código mantém-se neste perfil do Windows.',phoneName:'Nome deste telemóvel',remember:'Guardar este telemóvel e voltar a ligar automaticamente',pair:'Pedir emparelhamento',message:'Pergunta ao Jarvis',send:'Enviar',stop:'Parar tarefa',screen:'Mostrar / ocultar janela selecionada',forget:'Esquecer este telemóvel',privacy:'Os novos telemóveis precisam de aprovação no PC. As chaves API ficam lá; o serviço de ligação transporta mensagens encriptadas.',guide:'Emparelha uma vez. Continua quando quiseres.',requirement:'Jarvis Beta-4.5 ou superior · Internet nos dois dispositivos',step1Title:'Começa no PC',step1:'Abre MainFrame → Phone access, inicia o acesso e copia o código do perfil. Cada perfil do Jarvis no Windows mantém o seu código.',step2Title:'Aprova o telemóvel',step2:'Introduz o código aqui, dá um nome ao telemóvel e aprova o pedido no MainFrame. Conhecer o código nunca dá acesso por si só.',step3Title:'Instala e volta quando quiseres',step3:'No Google Chrome para Android, seleciona Instalar aplicação. Os emparelhamentos guardados duram até 30 dias sem utilização. Podes revogá-los no PC.',help:'Feito para o teu telemóvel',installTitle:'Como instalo pelo Google Chrome?',installText:'Abre esta página no Google Chrome para Android. Toca em Instalar no Android ou usa o menu do Chrome → Adicionar ao ecrã principal → Instalar. O Chrome decide quando apresenta o pedido de instalação. Esta aplicação web não é uma publicação na Google Play Store.',backgroundTitle:'O que acontece quando saio da aplicação?',backgroundText:'O emparelhamento fica guardado e uma tarefa já aceite continua no PC. O Android pode suspender ou fechar uma aplicação web em segundo plano. Ao voltar a abrir, a ligação é retomada e a conversa é carregada. O microfone e a partilha de janela param quando sais.',permissionsTitle:'Pode controlar o meu computador?',permissionsText:'Só se ativares separadamente as tarefas no computador para telemóveis aprovados no MainFrame. A partilha de janela exige outra opção e a compreensão do ecrã. Ambas começam desligadas; o teu modo de aprovação continua a aplicar-se.',footer:'JARVIS · O teu PC. O teu assistente. A tua escolha.',updates:'Última atualização',terms:'Termos',policy:'Privacidade',installDialog:'Instalar pelo Google Chrome',close:'Fechar'};
function language(value){document.documentElement.lang=value==='pt'?'pt-PT':'en';$('language').value=value;document.querySelectorAll('[data-t]').forEach(node=>node.innerHTML=(value==='pt'?portuguese:english)[node.dataset.t])}
$('language').onchange=()=>{language($('language').value);try{localStorage.setItem('jarvis-phone-language',$('language').value)}catch{}};
let savedLanguage;try{savedLanguage=localStorage.getItem('jarvis-phone-language')}catch{}language(['en','pt'].includes(savedLanguage)?savedLanguage:isPt?'pt':'en');
boot();
