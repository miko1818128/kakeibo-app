(()=>{
'use strict';
if(window.kakeiboBackup)return;
const $=id=>document.getElementById(id), KEYS=['records','purposes','payments','who','classes','configUpdatedAt','financeV1','incomeV1','savingsGoal','savingsExtraV1'], CONFIG=['purposes','payments','who','classes'], SAL='kakeiboSalaryV1', DB='kakeiboDB';
const LIMIT=24*1024*1024,MAX=12,DAY=86400000;
let timer=null,writing=Promise.resolve(), restoring=false, lastError='';
const safe=v=>String(v??'').replace(/[<>]/g,c=>c==='<'?'＜':'＞');
const cleanDb=d=>Object.fromEntries(KEYS.filter(k=>Object.prototype.hasOwnProperty.call(d,k)).map(k=>[k,d[k]]));
function payload(){
 const d=JSON.parse(localStorage.getItem(DB)||'null')||window.db;
 const salary=JSON.parse(localStorage.getItem(SAL)||'[]');
 if(!d||!Array.isArray(d.records)||!Array.isArray(salary))throw Error('端末データを読み込めません');
 return JSON.stringify({format:'kakeibo-backup-v1',db:cleanDb(d),salary});
}
const openDB=()=>new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(Error('このブラウザは自動バックアップに対応していません'));const req=indexedDB.open('kakeibo-backups-v1',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('copies'))req.result.createObjectStore('copies',{keyPath:'id'})};req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result)});
const txDone=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('保存を中断しました'))});
const getAll=async()=>{let db=await openDB();try{return await new Promise((resolve,reject)=>{const req=db.transaction('copies','readonly').objectStore('copies').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)})}finally{db.close()}};
async function put(copy,old){
 const db=await openDB();try{const tx=db.transaction('copies','readwrite'),done=txDone(tx),s=tx.objectStore('copies');
 s.put(copy);const list=[copy,...old.filter(x=>x.id!==copy.id)].sort((a,b)=>b.id-a.id);let bytes=0;const keep=new Set(),days=new Set();
 // Recent versions plus the newest version of each day, with a bounded disk size.
 for(let i=0;i<list.length;i++){const x=list[i],d=new Date(x.id).toLocaleDateString('ja-JP');if(keep.size<MAX&&(i<6||!days.has(d)&&copy.id-x.id<7*DAY)&&(bytes+x.payload.length*2<=LIMIT||i===0)){keep.add(x.id);days.add(d);bytes+=x.payload.length*2}}
 for(const x of list)if(!keep.has(x.id))s.delete(x.id);
 await done;
 }finally{db.close()}
}
async function take(){
 let raw=payload(),all=await getAll(),latest=all.sort((a,b)=>b.id-a.id)[0];
 if(latest?.payload===raw){lastError='';await draw();return latest;}
 const id=Math.max(Date.now(),(latest?.id||0)+1),parsed=JSON.parse(raw),copy={id,payload:raw,expenses:parsed.db.records.filter(r=>!r.deleted).length,salary:parsed.salary.filter(r=>!r.deleted).length+(parsed.db.incomeV1||[]).filter(r=>!r.deleted).length};
 await put(copy,all);lastError='';await draw();return copy;
}
function checkpoint(){const work=writing.catch(()=>{}).then(take);writing=work.catch(e=>{lastError=e?.message||'保存失敗';const node=$('backupStatus');if(node)node.textContent='自動バックアップに失敗：'+lastError+'。データの書き出しをお試しください。'});return work}
function schedule(){if(restoring)return;clearTimeout(timer);timer=setTimeout(()=>checkpoint().catch(()=>{}),400)}
function dl(raw,date=Date.now()){const url=URL.createObjectURL(new Blob([raw],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='家計簿バックアップ_'+new Date(date).toLocaleDateString('ja-JP').replaceAll('/','-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function draw(){const sel=$('backupHistory');if(!sel)return;try{const all=(await getAll()).sort((a,b)=>b.id-a.id),old=sel.value;sel.replaceChildren();for(const x of all){const o=document.createElement('option');o.value=String(x.id);o.textContent=new Date(x.id).toLocaleString('ja-JP')+'　支出 '+x.expenses+'件・収入 '+x.salary+'件';sel.append(o)}if(all.some(x=>String(x.id)===old))sel.value=old;$('backupStatus').textContent=lastError?'保存エラー：'+lastError:all.length?'自動バックアップ '+all.length+'世代／最新 '+new Date(all[0].id).toLocaleString('ja-JP'):'バックアップを準備しています。';$('backupRestore').disabled=$('backupDownloadOld').disabled=!all.length}catch(e){$('backupStatus').textContent='自動バックアップを読み込めません。手動の書き出しは利用できます。'}}
const timestamp=r=>Number.isSafeInteger(r?.updatedAt)&&r.updatedAt>=0?r.updatedAt:0;
function mergeRows(a,b,valid){
 const m=new Map(),legacy=[];
 for(const r of a||[]){if(r&&r.id){const k=String(r.id),o=m.get(k);if(!o||timestamp(r)>timestamp(o)||timestamp(r)===timestamp(o)&&r.deleted&&!o.deleted)m.set(k,r)}else legacy.push(r);}
 for(const r of b||[]){if(!valid(r))throw Error('バックアップに不正なデータがあります。復元を中止しました。');const key=String(r.id),o=m.get(key);if(!o||timestamp(r)>timestamp(o)||timestamp(r)===timestamp(o)&&r.deleted&&!o.deleted)m.set(key,r)}
 return [...legacy,...m.values()];
}
const str=(v,max=500)=>typeof v==='string'&&v.length<=max;
const recordValid=r=>r&&str(r.id,300)&&!!r.id&&!/['"<>\x60\\]/.test(r.id)&&/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(r.date)&&Number.isFinite(Number(r.amount))&&Number(r.amount)>=0&&Number(r.amount)<=999999999999&&['purpose','payment','who','classification','detail'].every(k=>r[k]==null||str(r[k],2000));
function cleanRecord(r){const out={...r,amount:Number(r.amount),discount:Number(r.discount)||0,updatedAt:timestamp(r)};for(const k of ['purpose','payment','who','classification','detail'])out[k]=safe(r[k]);return out}
const balanceEntry=(x,min)=>x&&Number.isSafeInteger(x.value)&&x.value>=min&&x.value<=999999999999&&Number.isSafeInteger(x.updated)&&x.updated>=0;
function savingState(x){if(!x)return {version:3,goal:null,balances:{}};if(x.version===2||x.version===3)return {version:3,goal:balanceEntry(x.goal,1)?x.goal:null,balances:Object.fromEntries(Object.entries(x.balances||{}).filter(([k,v])=>balanceEntry(v,0)))};return {version:3,goal:Number.isSafeInteger(x.goal)&&x.goal>0?{value:x.goal,updated:1}:null,balances:Number.isSafeInteger(x.current)&&x.current>=0?{'未分類':{value:x.current,updated:1}}:{}}}
function prepare(raw,current,salaryApi,finance,savings){
 const o=typeof raw==='string'?JSON.parse(raw):raw;
 const isFull=o?.format==='kakeibo-backup-v1',incoming=isFull?o.db:o;
 if(!incoming||!Array.isArray(incoming.records)||!CONFIG.every(k=>Array.isArray(incoming[k])&&incoming[k].length&&incoming[k].every(v=>str(v)&&v.trim())))throw Error('家計簿のバックアップファイルではありません。');
 const next={...current};
 if(incoming.records.some(r=>!recordValid(r)))throw Error('支出に不正な行があるため復元を中止しました。');
 next.records=mergeRows(current.records,incoming.records.map(cleanRecord),recordValid);
 if((Number(incoming.configUpdatedAt)||0)>(Number(current.configUpdatedAt)||0)||!current.records.length&&!current.configUpdatedAt){for(const k of CONFIG)next[k]=[...new Set(incoming[k].map(safe))];next.configUpdatedAt=Number(incoming.configUpdatedAt)||0;}
 for(const [k,api] of [['financeV1',finance],['savingsExtraV1',savings],['incomeV1',window.kakeiboIncomeApi]])if(incoming[k]!==undefined){if(!Array.isArray(incoming[k])||!api?.valid)throw Error('設定データの形式を確認できません。');next[k]=mergeRows(current[k],incoming[k],api.valid);}
 if(incoming.savingsGoal){const a=savingState(current.savingsGoal),b=savingState(incoming.savingsGoal),pick=(l,r)=>!l?r:!r||l.updated>r.updated||l.updated===r.updated&&(l.deleted||!r.deleted)?l:r;const states=x=>Object.fromEntries(Object.entries(x?.categoryStates||{}).filter(([k,r])=>typeof k==='string'&&k.length>0&&k.length<=24&&!['__proto__','prototype','constructor','toString','valueOf','hasOwnProperty'].includes(k)&&!/[|\x00-\x1f\x7f]/.test(k)&&r&&typeof r.hidden==='boolean'&&Number.isSafeInteger(r.updated)&&r.updated>0)),c=states(current.savingsGoal),d=states(incoming.savingsGoal),categoryStates=Object.fromEntries([...new Set([...Object.keys(c),...Object.keys(d)])].map(k=>{const l=c[k],r=d[k];return [k,!l?r:!r||l.updated>r.updated||l.updated===r.updated&&l.hidden?l:r]}));next.savingsGoal={version:3,categoryStates,categories:[...new Set([...(Array.isArray(current.savingsGoal?.categories)?current.savingsGoal.categories:[]),...(Array.isArray(incoming.savingsGoal?.categories)?incoming.savingsGoal.categories:[])])],goal:pick(a.goal,b.goal),balances:Object.fromEntries([...new Set([...Object.keys(a.balances),...Object.keys(b.balances)])].map(k=>[k,pick(a.balances[k],b.balances[k])]))}}
 const sal=isFull?o.salary:[];if(!Array.isArray(sal)||!salaryApi||sal.some(r=>!salaryApi.valid(r)))throw Error('給料データの形式を確認できません。');
 return {next,sal};
}
async function restore(raw){
 if(restoring)return;
 let setup;try{setup=prepare(raw,window.db,window.kakeiboSalaryBackup,window.kakeiboFinance,window.kakeiboSavingsExtra)}catch(e){alert('読み込みできません：'+e.message);return}
 if(!confirm('バックアップの支出・収入・貯金・設定を現在のデータに統合します。現在の新しい記録や削除済みの状態は優先して保持します。続けますか？'))return;
 restoring=true;let before=null;
 try{
 await checkpoint();
 // Recompute after snapshot in case another sync completed.
 setup=prepare(raw,window.db,window.kakeiboSalaryBackup,window.kakeiboFinance,window.kakeiboSavingsExtra);before={...window.db};
 Object.assign(window.db,setup.next);try{window.save();window.kakeiboSalaryBackup.restore(setup.sal)}catch(e){for(const k of Object.keys(window.db))if(!(k in before))delete window.db[k];Object.assign(window.db,before);window.save();throw e;}
 try{window.fill();window.render();window.renderSettings?.();window.kakeiboSavingsExtra?.render();window.kakeiboIncomeApi?.refresh()}catch(e){}
 $('backupStatus').textContent='バックアップを統合しました。Google同期は設定から確認できます。';window.kakeiboNotify?.('バックアップが復元されました！');window.kakeiboExpenseSaved?.();window.kakeiboSyncSavingsExtras?.();
 }catch(e){alert('復元できません：'+(e.message||e)+'。既存データは可能な限り保持しました。')}
 finally{restoring=false;schedule()}
}
function mount(){
 const anchor=$('settingCards');if(!anchor||$('backupPanel'))return;
 // Redirect legacy export/import to a complete backup, and accept old JSON too.
 const old=$('import')?.closest('.card');if(old){const buttons=old.querySelectorAll('button');if(buttons[0]){buttons[0].textContent='全データを書き出す';buttons[0].onclick=()=>{try{dl(payload())}catch(e){alert(e.message)}}}if(buttons[1])buttons[1].textContent='バックアップを読み込む';const input=$('import');if(input){input.onchange=async()=>{const f=input.files[0];input.value='';if(!f)return;if(f.size>LIMIT){alert('バックアップが大きすぎます。');return}try{await restore(await f.text())}catch(e){alert(e.message)}}}}
 anchor.insertAdjacentHTML('beforebegin','<details class="card collapsible" id="backupPanel"><summary class="collapseHead"><b>自動バックアップ</b></summary><div class="collapseBody"><p class="sub">支出・収入・貯金・予算・固定費・設定を端末に自動保存します。最大12世代（容量制限あり）。Google認証情報やレシート画像は含めません。</p><p id="backupStatus" class="sub" role="status"></p><div class="row" style="flex-wrap:wrap"><button id="backupNow" type="button">今すぐバックアップ</button><button id="backupDownload" class="secondary" type="button">最新データを書き出す</button></div><div class="field" style="margin-top:12px"><label for="backupHistory">過去のバックアップ</label><select id="backupHistory"></select></div><div class="row" style="flex-wrap:wrap"><button id="backupDownloadOld" class="secondary" type="button">選択分を書き出す</button><button id="backupRestore" class="secondary" type="button">現在のデータへ統合</button></div><p class="sub">端末内の履歴はブラウザのデータ削除や端末故障で失われます。必要なときはJSONを書き出して安全な場所に保管してください。削除済みの記録や新しい記録は統合時に上書きしません。</p></div></details>');
 $('backupNow').onclick=()=>checkpoint().then(()=>window.kakeiboNotify?.('バックアップが保存されました！')).catch(e=>alert(e.message||e));
 $('backupDownload').onclick=()=>{try{dl(payload())}catch(e){alert(e.message)}};
 const chosen=async()=>{const id=Number($('backupHistory').value);return (await getAll()).find(x=>x.id===id)};
 $('backupDownloadOld').onclick=async()=>{try{const x=await chosen();if(x)dl(x.payload,x.id)}catch(e){alert(e.message)}};
 $('backupRestore').onclick=async()=>{try{const x=await chosen();if(x)await restore(x.payload)}catch(e){alert(e.message)}};
}
window.kakeiboBackup={schedule,checkpoint,prepare,mergeRows,restore};if(typeof document!=='undefined'&&document.getElementById){mount();checkpoint().catch(()=>{});window.addEventListener('storage',e=>{if(e.key===DB||e.key===SAL)schedule()});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')schedule()});}
})();