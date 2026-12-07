'use strict';
const roles = {
  mac: {label:'Mac 控制端', device:'家中 MacBook', system:'macOS'},
  iphone: {label:'iPhone', device:'我的 iPhone', system:'iOS'},
  android: {label:'Android', device:'我的 Android', system:'Android'},
  ipad: {label:'iPad', device:'我的 iPad', system:'iPadOS'},
  host: {label:'Mac 被控端', device:'公司 Mac mini', system:'macOS'}
};
const $ = selector => document.querySelector(selector);
const frame = $('#frame'), dlg = $('#dialog');
const trusted = new Set(['mac','ipad']);
let role = Object.hasOwn(roles, location.hash.slice(1)) ? location.hash.slice(1) : 'mac';
let tab = 'home', active = '', pending = '', code = '', expires = 0;
let phrase = '', attempts = 0;
let screen = true, input = true, available = true, route = '直连', mode = '触控板';
let note = '周五 · 发布记录', events = [], toastTimer, dialogRole = '';
const escapeText = str => String(str).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn = (cmd,title,kind='',extra='') => '<button type="button" data-cmd="'+cmd+'" class="'+kind+'" '+extra+'>'+title+'</button>';
const badge = (label,off=false) => '<span class="status '+(off?'off':'')+'">'+label+'</span>';
const nav = () => [['home',role==='host'?'接入管理':'我的设备'],['history','会话记录']].map(([key,label]) => btn('tab-'+key,label,'',tab===key?'aria-current="page"':'')).join('');
function announce(message){$('#notice').textContent=message; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('#notice').textContent='',3600);}
function log(message){events.unshift({message,time:new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})});}
function modal(html){$('#dialogContent').innerHTML=html;if(!dlg.open)dlg.showModal();}
function choose(next){if(!Object.hasOwn(roles,next))return;if(dlg.open)dlg.close();role=next;tab='home';location.hash=next;render();}
window.addEventListener('hashchange',()=>{const next=location.hash.slice(1);if(Object.hasOwn(roles,next)&&next!==role)choose(next);});
function stateLabel(){if(!available)return '暂停售理连接';if(!screen)return '等待屏幕录制授权';if(active)return '会话进行中';return '在线 · 可连接';}
function historyView(){
  return '<div class="head"><div><div class="eyebrow">本次演示</div><h1>会话记录</h1></div></div><div class="card">'+
    (events.length ? events.map(e=>'<div class="lined"><span>'+escapeText(e.message)+'</span><small class="mono">'+e.time+'</small></div>').join('') :
    '<h3>还没有会话记录</h3><p>连接、断开和设备授权会在此留下时间记录。</p>')+'</div>';
}
function hero(){
  const action = active===role?'返回会话':!trusted.has(role)?'配对这台 Mac':'连接这台 Mac';
  return '<article class="hero"><canvas class="art" aria-hidden="true"></canvas><div>'+badge(stateLabel(),!screen||!available)+
    '<h2>公司 Mac mini</h2><p>办公室 / macOS · 主显示器</p>'+btn('connect',action+' ↗','primary')+
    '</div><span class="caption">示意壁纸</span></article>';
}
function deviceHome(){
  return '<div class="head"><div><div class="eyebrow">'+roles[role].system+' / 控制端</div><h1>我的设备</h1></div>'+btn('pair','配对设备')+'</div>'+hero()+
  '<div class="grid"><section class="card"><h2>连接详情</h2><div class="lined"><span>当前控制端</span><b>'+roles[role].device+'</b></div>'+
  '<div class="lined"><span>与公司 Mac 的关系</span><span class="tag">'+(trusted.has(role)?'已信任':'待配对')+'</span></div></section>'+
  '<section class="card"><h2>其他设备</h2><div class="pairrow"><div class="row"><span class="glyph" aria-hidden="true">▱</span><div><h3>书房 Mac</h3><small>上次在家庭网络出现</small></div></div>'+badge('离线',true)+'</div><p class="hint">设备唤醒并打开近岸后，可重新连接。</p></section></div>';
}
function session(){
  const touch=role!=='mac';
  return '<div class="head"><div><div class="eyebrow">'+roles[role].system+' / 远程会话</div><h1>公司 Mac mini</h1></div>'+btn('end','断开连接','danger')+'</div>'+
  '<div class="sessioncols"><div><div class="session" aria-label="示意远端桌面，点击移动光标"><canvas class="art" aria-hidden="true"></canvas><div class="menubar">访达　 文件　 编辑　 显示</div><div class="desk-note"><div class="dotline">● ● ●</div><b>备忘录</b><p id="note">'+escapeText(note)+'</p></div><div class="pointer"></div></div>'+
  '<div class="toolbar">'+btn('keyboard',touch?'弹出键盘':'输入文字','',input?'':'disabled')+btn('shortcut','快捷键','',input?'':'disabled')+
  (touch?btn('mode',mode+' ⇄'):'')+btn('network','连接详情')+'</div></div><aside class="sheet">'+badge(input?'正在控制':'仅观看')+
  '<div class="lined spaced"><span>连接线路</span><b>'+route+'</b></div><div class="lined"><span>示例往返延迟</span><b class="mono">'+(route==='直连'?'24':'72')+' ms</b></div>'+
  '<p class="hint">'+(touch?(mode==='触控板'?'拖动移动指针，轻点完成单击。':'轻点画面，指针移到落点。'):'用鼠标在桌面上定位。可在备忘录中试写文字。')+'</p></aside></div>';
}
function hostView(){
  if(pending && Date.now()>=expires)pending='';
  const trustList=[...trusted].map(id=>'<div class="pairrow"><span>'+roles[id].device+'</span>'+btn('revoke-'+id,'撤销信任','', 'aria-label="撤销对'+roles[id].device+'的信任"')+'</div>').join('');
  return '<div class="head"><div><div class="eyebrow">macOS / 被控端</div><h1>本机接入管理</h1></div>'+btn('availability',available?'暂停接入':'恢复接入')+'</div>'+
  '<div class="hero"><canvas class="art" aria-hidden="true"></canvas><div>'+badge(stateLabel(),!screen||!available)+'<h2>公司 Mac mini</h2><p>'+
  (active?roles[active].device+(input?' 正在控制本机':' 正在观看本机'):'当前没有设备连接本机')+'</p>'+
  (active?btn('end','结束会话','primary'):btn('generate','显示配对码','primary',available?'':'disabled'))+'</div><span class="caption">本机视图</span></div>'+
  (pending?'<div class="card spaced"><h2>确认新设备</h2><p>'+roles[pending].device+' 请求配对。请与手边设备核对校验短语。</p><b>'+phrase+'</b><p>信任后，该设备可以在本机开启接入时连接。</p><div class="toolbar">'+btn('accept','信任此设备','primary')+btn('deny','拒绝')+'</div></div>':'')+
  '<div class="grid"><section class="card"><h2>系统权限</h2>'+
  permissionRow('屏幕录制','screen',screen)+permissionRow('辅助功能','input',input)+'<p class="hint">按钮模拟系统权限变化。</p></section>'+
  '<section class="card"><h2>已信任的控制端</h2>'+(trustList||'<p>显示配对码，添加第一台设备。</p>')+'</section></div>';
}
function permissionRow(title,id,granted){return '<div class="lined"><div>'+title+'<small>'+(granted?'已允许':'待授权')+'</small></div>'+btn(id,granted?'模拟撤回':'模拟授权','','aria-label="'+title+(granted?'模拟撤回':'模拟授权')+'"')+'</div>';}
function render(){
  const info=roles[role], phone=['iphone','android'].includes(role), compact=phone||role==='ipad';
  $('#roles').innerHTML=Object.entries(roles).map(([id,r])=>btn('role-'+id,r.label,'','aria-pressed="'+(id===role)+'"')).join('');
  frame.className=phone?'phone '+role:role==='ipad'?'tablet':'';
  const side='<aside class="side"><div class="identity"><span class="brandmark">≈</span>近岸远程</div><nav aria-label="工作台">'+nav()+'</nav><div class="foot"><div class="eyebrow">当前设备</div>'+info.device+'</div></aside>';
  const top=compact?'<div class="systembar"><span>'+info.system+'</span><span>'+info.device+'</span></div><nav class="panelnav" aria-label="工作台">'+nav()+'</nav>':'';
  frame.innerHTML=side+'<section class="content">'+top+(tab==='history'?historyView():role==='host'?hostView():active===role?session():deviceHome())+'</section>';
  const canvas=frame.querySelector('canvas'); if(canvas)paint(canvas);
}
function end(reason){if(active)log(roles[active].device+' · '+reason);active='';route='直连';mode='触控板';}
function pairForm(){modal('<h2>配对公司 Mac</h2><p class="desc">在 Mac 被控端显示配对码，再回到这里输入。主机确认后即可连接。</p><form id="pairForm"><label>六位配对码<input aria-label="六位配对码" name="code" required pattern="[0-9]{6}" inputmode="numeric" maxlength="6" autocomplete="off"></label><button class="primary">请求配对</button></form><div class="toolbar">'+btn('role-host','查看 Mac 被控端 ↗')+'</div><p class="hint" id="pairResult" aria-live="polite"></p>');}
function connect(){
  if(!available||!screen||active&&active!==role){const msg=!available?'本机已暂停接入，请在公司 Mac 上恢复接入。':!screen?'请先在公司 Mac 上允许屏幕录制。':'当前会话由'+roles[active].device+'使用，请先结束原会话。';modal('<h2>暂时无法连接</h2><p>'+msg+'</p><div class="toolbar">'+btn('role-host','查看被控端')+'</div>');return;}
  if(!trusted.has(role)){pairForm();return;}
  if(active!==role){active=role;log(roles[role].device+' · 已连接公司 Mac');}render();
}
document.addEventListener('submit',e=>{
  if(e.target.id==='pairForm'){
    e.preventDefault();const value=new FormData(e.target).get('code');
    if(!available||!code||Date.now()>=expires||value!==code){if(code && ++attempts>=5)code='';$('#pairResult').textContent='配对码无效或已过期，请在主机重新生成。';return;}
    pending=role;code='';modal('<h2>等待主机确认</h2><p>请在公司 Mac 上核对设备名称和校验短语。</p><b>'+phrase+'</b><div class="toolbar">'+btn('role-host','切到被控端确认')+'</div>');
  }else if(e.target.id==='textForm'){
    e.preventDefault();if(active!==role||!input)return;note=new FormData(e.target).get('entry');dlg.close();render();announce('文字已写入示意备忘录');
  }
});
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-cmd]');if(!el)return;const cmd=el.dataset.cmd;
  if(cmd.startsWith('role-')){choose(cmd.slice(5));return;}
  if(cmd.startsWith('tab-')){tab=cmd.slice(4);render();return;}
  if(cmd.startsWith('revoke-')){const id=cmd.slice(7);dialogRole=id;modal('<h2>撤销对'+roles[id].device+'的信任？</h2><p>该设备需要重新配对。它正在使用的会话会立即结束。</p><div class="toolbar">'+btn('confirmRevoke','确认撤销','danger')+btn('close','取消')+'</div>');return;}
  switch(cmd){
    case 'close':dlg.close();break;
    case 'connect':connect();break;
    case 'generate':
      pending='';attempts=0;phrase=['海湾','岛屿','帆船','灯塔'][Math.floor(Math.random()*4)]+' · '+['松林','细雨','山脊','潮汐'][Math.floor(Math.random()*4)];
      code=String(Math.floor(Math.random()*1000000)).padStart(6,'0');expires=Date.now()+120000;
      modal('<h2>配对新设备</h2><p>在手边的控制端输入此演示码。</p><div class="bigcode">'+code+'</div><p class="desc">2 分钟内有效，只能使用一次。</p><div class="toolbar">'+['mac','iphone','android','ipad'].map(id=>btn('role-'+id,roles[id].label)).join('')+'</div>');break;
    case 'pair':pairForm();break;
    case 'accept':case 'deny':{
      if(!pending||Date.now()>=expires){pending='';render();announce('配对请求已过期，请重新生成配对码');break;}const id=pending;pending='';
      if(cmd==='accept'){trusted.add(id);log('本机已信任'+roles[id].device);}else log('本机拒绝配对 · '+roles[id].device);
      render();announce(cmd==='accept'?'已信任，可切回控制端连接':'已拒绝配对');break;
    }
    case 'confirmRevoke':trusted.delete(dialogRole);if(active===dialogRole)end('主机撤销信任');log('本机撤销信任 · '+roles[dialogRole].device);dlg.close();render();break;
    case 'availability':available=!available;if(!available){end('主机暂停接入');code='';pending='';}render();break;
    case 'screen':screen=!screen;if(!screen)end('屏幕录制权限已撤回');render();break;
    case 'input':input=!input;render();break;
    case 'end':end('会话已结束');render();announce('已断开连接');break;
    case 'mode':mode=mode==='触控板'?'直接触摸':'触控板';render();break;
    case 'keyboard':modal('<h2>输入文字</h2><form id="textForm"><label>示意备忘录<input name="entry" maxlength="60" value="'+escapeText(note)+'"></label><button class="primary">写入备忘录</button></form>');break;
    case 'shortcut':modal('<h2>快捷键</h2><p>选择组合键，预览发送反馈。</p><div class="toolbar">'+btn('key-space','⌘ 空格')+btn('key-tab','⌘ Tab')+btn('key-esc','Esc')+'</div>');break;
    case 'key-space':case 'key-tab':case 'key-esc':dlg.close();announce('模拟发送 '+el.textContent);break;
    case 'network':modal('<h2>连接详情</h2><p>当前使用'+route+'。可模拟直连受限时的线路变化。</p><div class="toolbar">'+btn('route',route==='直连'?'模拟切到中继':'恢复直连','primary')+'</div>');break;
    case 'route':route=route==='直连'?'中继':'直连';dlg.close();render();announce('已切到'+route);break;
  }
});
// 在画布内移动示意指针。真正的触控手势由客户端实现。
let drag;
frame.addEventListener('pointerdown',e=>{
  const desk=e.target.closest('.session');if(!desk||!input)return;
  const p=desk.querySelector('.pointer');const rect=desk.getBoundingClientRect();
  drag={x:e.clientX,y:e.clientY,px:p.offsetLeft,py:p.offsetTop};
  desk.setPointerCapture(e.pointerId);
  if(mode==='直接触摸'||role==='mac'){p.style.left=(e.clientX-rect.left)+'px';p.style.top=(e.clientY-rect.top)+'px';}
});
frame.addEventListener('pointermove',e=>{
  if(!drag||!input)return;const desk=e.target.closest('.session');if(!desk)return;
  const p=desk.querySelector('.pointer'),rect=desk.getBoundingClientRect();
  const relative=mode==='触控板'&&role!=='mac';
  p.style.left=Math.max(0,Math.min(rect.width-12,relative?drag.px+e.clientX-drag.x:e.clientX-rect.left))+'px';
  p.style.top=Math.max(0,Math.min(rect.height-12,relative?drag.py+e.clientY-drag.y:e.clientY-rect.top))+'px';
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])frame.addEventListener(event,()=>{drag=null;});
// 原创分层海岸壁纸，按视口绘制，可在离线文件中预览。
function paint(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
  const scale=Math.min(devicePixelRatio||1,2);canvas.width=w*scale;canvas.height=h*scale;
  const ctx=canvas.getContext('2d');ctx.scale(w*scale/1000,h*scale/420);
  const sky=ctx.createLinearGradient(0,0,0,310);sky.addColorStop(0,'#80aeb9');sky.addColorStop(.65,'#e7caa8');sky.addColorStop(1,'#f9c595');ctx.fillStyle=sky;ctx.fillRect(0,0,1000,420);
  ctx.fillStyle='#ffdb9f';ctx.beginPath();ctx.ellipse(726,135,32,32*(w/1000)/(h/420),0,0,Math.PI*2);ctx.fill();
  function ridge(y,a,phase,color){
    ctx.beginPath();ctx.moveTo(0,420);
    for(let x=0;x<=1000;x+=2){const level=y+a*(.63*Math.sin(x/146+phase)+.28*Math.sin(x/66+phase*2)+.14*Math.sin(x/32)+.07*Math.cos(x/11+phase));ctx.lineTo(x,level);}
    ctx.lineTo(1000,420);ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  ridge(166,35,3,'#a6b7b1');ridge(185,39,1.5,'#84a4a4');ridge(204,43,5,'#638f92');
  const water=ctx.createLinearGradient(0,207,0,420);water.addColorStop(0,'#b9c4b0');water.addColorStop(.4,'#8ab3af');water.addColorStop(1,'#547f87');ctx.fillStyle=water;ctx.fillRect(0,215,1000,205);
  let seed=13;function rand(){seed=(seed*16807)%2147483647;return seed/2147483647;}
  for(let n=0;n<550;n++){const y=215+rand()*205,x=rand()*1000;ctx.fillStyle=Math.abs(x-726)<(y-155)*.48?'#ffdda578':'#f5f3df35';ctx.fillRect(x,y,3+rand()*29,.4+rand());}
  ridge(294,67,.5,'#4b7777');ridge(345,65,3.1,'#315e65');ridge(396,57,4.5,'#254d57');
}
new ResizeObserver(()=>{const c=frame.querySelector('canvas');if(c)paint(c);}).observe(frame);
render();
