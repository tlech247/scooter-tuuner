/* F2 Pro D diagnostic overlay v1. Non-invasive Web Bluetooth tracing.
   Load BEFORE ble.js / pairing.js. Does not initiate any BLE operations.
   WARNING: Logging can include device identifiers or protocol secrets.
   Do not publish captured logs publicly. */
(()=>{
  'use strict';
  if(window.__f2DebugInstalled) return;
  window.__f2DebugInstalled=true;
  const entries=[]; const LIMIT=300; const now=()=>new Date().toISOString();
  const hex=data=>{try{let v;if(data instanceof DataView)v=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);else if(ArrayBuffer.isView(data))v=new Uint8Array(data.buffer,data.byteOffset,data.byteLength);else if(data instanceof ArrayBuffer)v=new Uint8Array(data);else return '[unknown data]';return [...v].map(x=>x.toString(16).padStart(2,'0')).join(' ').toUpperCase()}catch(e){return '[conversion error]'}};
  let panel,output;
  function add(s){const line=`${now()} ${s}`;entries.push(line);if(entries.length>LIMIT)entries.shift();if(output){output.textContent=entries.join('\n');output.scrollTop=output.scrollHeight}}
  function init(){if(panel)return;panel=document.createElement('section');panel.setAttribute('aria-label','Bluetooth-Diagnose');panel.style.cssText='position:relative;z-index:9999;margin:12px;padding:12px;background:#14253a;color:#fff;border:2px solid #6cc6ff;border-radius:10px;font:14px system-ui';
    const title=document.createElement('strong');title.textContent='BLE-Diagnose: Mitschnitt (keine eigenen Befehle)';panel.append(title);
    const info=document.createElement('p');info.textContent='Zeigt BLE-Schreibversuche, Empfangsereignisse und Fehler. Die Original-App bleibt aktiv und kann weiterhin Einstellungen verändern. Nur verbinden und Pairing testen, keine Tuning-Buttons betätigen.';panel.append(info);
    const save=document.createElement('button');save.type='button';save.textContent='Protokoll herunterladen';save.style.cssText='padding:10px;margin:4px';save.addEventListener('click',()=>{const blob=new Blob([entries.join('\n')],{type:'text/plain'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ble-debug-log.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});panel.append(save);
    const clear=document.createElement('button');clear.type='button';clear.textContent='Leeren';clear.style.cssText='padding:10px;margin:4px';clear.addEventListener('click',()=>{entries.length=0;output.textContent=''});panel.append(clear);
    output=document.createElement('pre');output.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;background:#091522;padding:8px';panel.append(output);document.body.prepend(panel);add('Diagnose aktiviert. Kein BLE-Befehl durch Diagnose gesendet.');}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  const C=window.BluetoothRemoteGATTCharacteristic?.prototype;
  if(!C){add('BluetoothRemoteGATTCharacteristic API nicht verfügbar.');return}
  for(const method of ['writeValue','writeValueWithResponse','writeValueWithoutResponse']){
    const original=C[method];if(typeof original!=='function')continue;
    try{C[method]=function(value){add(`TX ${method} UUID=${this.uuid} HEX=${hex(value)}`);try{return Promise.resolve(original.call(this,value)).catch(e=>{add(`TX ERROR ${e.name}: ${e.message}`);throw e})}catch(e){add(`TX ERROR ${e.name}: ${e.message}`);throw e}}}catch(e){add(`Hook ${method} fehlgeschlagen: ${e.message}`)}
  }
  const origStart=C.startNotifications;
  if(typeof origStart==='function')try{C.startNotifications=function(){add(`NOTIFY START UUID=${this.uuid}`);try{return Promise.resolve(origStart.call(this)).then(v=>{add(`NOTIFY READY UUID=${this.uuid}`);return v}).catch(e=>{add(`NOTIFY ERROR ${e.name}: ${e.message}`);throw e})}catch(e){add(`NOTIFY ERROR ${e.name}: ${e.message}`);throw e}}}catch(e){add('Notification-Hook fehlgeschlagen: '+e.message)}
  const origAdd=C.addEventListener;
  if(typeof origAdd==='function')try{C.addEventListener=function(type,listener,options){if(type==='characteristicvaluechanged'&&listener){const uuid=this.uuid;const wrapped=function(e){add(`RX UUID=${uuid} HEX=${hex(e.target?.value)}`);if(typeof listener==='function')return listener.call(this,e);return listener.handleEvent(e)};return origAdd.call(this,type,wrapped,options)}return origAdd.call(this,type,listener,options)}}catch(e){add('RX-Hook fehlgeschlagen: '+e.message)}
})();
