(()=>{'use strict';
if(window.kakeiboGoogleHub)return;
const $=id=>document.getElementById(id),CLIENT='kakeiboSalaryOAuthClient',SCOPE='https://www.googleapis.com/auth/spreadsheets';
const names={expense:'支出・予算・固定費・カード',salary:'給料',savings:'貯金・目標・残高履歴'};
const adapters=()=>({expense:window.kakeiboExpenseAuth,salary:window.kakeiboSalaryAuth,savings:window.kakeiboSavingsAuth});
let token=null,expires=0,connecting=false,running=false,confirmed=false,googleLoad=null,expiryTimer=null,attempt=0;
const active=()=>!!token&&Date.now()<expires;
const isBusy=()=>Object.values(adapters()).some(a=>a?.busy());
function say(t){const e=$('hubMessage');if(e)e.textContent=t}
function report(key,t){const e=$('hubStatus-'+key);if(e)e.textContent=t}
function refresh(){const ok=active(),busy=running||isBusy(),ready=Object.values(adapters()).every(Boolean);
const con=$('hubConnect'),sync=$('hubSync'),off=$('hubDisconnect'),input=$('hubClient'),state=$('hubConnection');
if(!con)return;con.disabled=connecting||busy||ok||!ready;con.textContent=ok?'Google接続済み':connecting?'接続中…':'Googleで一括接続';sync.disabled=!ok||busy||connecting;sync.textContent=running?'一括同期中…':'すべて同期';off.disabled=(!token&&!connecting)||busy;input.disabled=ok||connecting||busy;
state.textContent=ok?'接続済み・自動同期中':connecting?'認証中':'未接続・端末に保存';
state.dataset.connected=ok?'true':'false';const pend=$('hubPending'),p=$('expensePending');if(pend&&p)pend.textContent=p.textContent;
}
function mount(){const settings=$('settings');if(!settings)return;const card=document.createElement('section');card.id='googleSyncHub';card.className='card';card.style.scrollMarginTop='95px';card.innerHTML='<h2 style="margin:0 0 10px">Googleスプレッドシート同期</h2><div class="stat" style="margin-bottom:12px"><b id="hubConnection" role="status">未接続・端末に保存</b><p class="sub" style="margin:3px 0 0">Google認証1回で支出・給料・貯金を共有します。</p></div><details id="hubSetup"><summary>初期設定・クライアントID</summary><div class="field" style="margin-top:10px"><label for="hubClient">Google OAuth クライアントID</label><input id="hubClient" autocomplete="off" placeholder="…apps.googleusercontent.com"></div><p class="sub">今まで使っていたクライアントIDをそのまま利用します。</p></details><div class="grid" style="margin-top:12px"><button type="button" id="hubConnect">Googleで一括接続</button><button type="button" id="hubSync" class="secondary">すべて同期</button></div><button type="button" id="hubDisconnect" class="secondary" style="width:100%;margin-top:8px">接続解除</button><p id="hubMessage" class="sub" role="status" aria-live="polite">接続後は保存・編集・削除時に自動同期します。</p><div id="hubResults">'+Object.entries(names).map(([key,label])=>'<div style="background:var(--tone-field);border:1px solid var(--tone-line);border-radius:11px;margin:7px 0;padding:10px 12px"><b>'+label+'</b><div id="hubStatus-'+key+'" class="sub" role="status">未接続・端末に保存</div>'+(key==='expense'?'<div id="hubPending" class="sub"></div>':'')+'</div>').join('')+'</div><p class="sub">認証には有効期限があります。再読み込み・期限切れの際は、この画面で1回だけ再接続してください。トークンは端末に永続保存しません。</p><a href="https://docs.google.com/spreadsheets/d/1-wwYal1BPl8CyhLwONfhAS-AKiW7u5RuEUl2ImbyhJg/edit" target="_blank" rel="noopener">家計簿のスプレッドシートを開く</a>';
settings.prepend(card);let id='';try{id=localStorage.getItem(CLIENT)||''}catch(_){}$('hubClient').value=id;$('hubSetup').open=!id;$('hubConnect').onclick=connect;$('hubSync').onclick=syncAll;$('hubDisconnect').onclick=disconnect;refresh()
}
function open(){window.show?.('settings');requestAnimationFrame(()=>{$('googleSyncHub')?.scrollIntoView({block:'start'})})}
function hide(el){if(el){el.hidden=true;el.style.display='none'}}
function shortcut(statusId,ids,extra=[]){const status=$(statusId);if(!status)return;for(const i of ids)hide($(i));for(const e of extra)hide(e);if(status.parentElement.querySelector('[data-hub-shortcut]'))return;const b=document.createElement('button');b.type='button';b.className='secondary';b.dataset.hubShortcut='1';b.textContent='Google同期の設定へ';b.onclick=open;status.insertAdjacentElement('afterend',b)}
function decorate(){
 window.kakeiboExpenseAuth?.mount();
 const sc=$('salaryClient')?.closest('.field'),shelp=sc?.nextElementSibling,buttons=$('salaryConnect')?.parentElement;
 shortcut('salaryStatus',['salaryConnect','salarySync','salaryDisconnect'],[sc,shelp?.tagName==='P'?shelp:null,buttons]);
 const sv=$('savingClient')?.closest('.field'),svButtons=$('savingSyncNow')?.parentElement;
 shortcut('savingSyncStatus',['savingSyncNow','savingDisconnect'],[sv,svButtons]);
 shortcut('expenseInlineStatus',['expenseInlineConnect','expenseInlineSync'],[$('expenseInlineConnect')?.parentElement]);
 const legacy=$('syncCard');if(legacy){const details=legacy.querySelector('details');if(details&&!$('hubLegacyReview')){details.id='hubLegacyReview';details.style.marginTop='14px';$('googleSyncHub')?.append(details)}hide(legacy)}
 for(const [key,id] of Object.entries({expense:'syncStatus',salary:'salaryStatus',savings:'savingSyncStatus'})){const e=$(id);if(e)report(key,e.textContent)}
 refresh()
}
function loadGoogle(){if(window.google?.accounts?.oauth2)return Promise.resolve();if(googleLoad)return googleLoad;googleLoad=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=()=>window.google?.accounts?.oauth2?resolve():reject(Error('Google認証を読み込めません'));s.onerror=()=>{s.remove();reject(Error('Google認証を読み込めません'))};document.head.append(s)}).catch(e=>{googleLoad=null;throw e});return googleLoad}
function clearAuth(message){clearTimeout(expiryTimer);token=null;expires=0;connecting=false;attempt++;for(const a of Object.values(adapters())){a?.set(null,0);a?.status(message)}say(message);refresh()}
function invalidate(rejected){if(rejected&&rejected===token)clearAuth('認証期限切れ・Googleで一括再接続してください')}
function disconnect(){if(isBusy()||running)return;clearAuth('接続解除・端末に保存')}
function armExpiry(){clearTimeout(expiryTimer);expiryTimer=setTimeout(()=>{if(token&&!active())clearAuth('認証期限切れ・Googleで一括再接続してください')},Math.max(0,expires-Date.now()+100))}
async function connect(){
 if(active()||connecting||running||isBusy())return;const a=adapters();if(!Object.values(a).every(Boolean)){say('同期機能を読み込めません。ページを再読み込みしてください。');return}
 const id=$('hubClient').value.trim();if(!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id)){$('hubSetup').open=true;$('hubClient').focus();say('Google OAuthクライアントIDを入力してください。');return}
 if(!confirmed){if(!confirm('支出・給料・貯金の同期先は今までの家計簿スプレッドシートです。共有範囲が2人だけであることを確認しましたか？'))return;confirmed=true}
 try{localStorage.setItem(CLIENT,id)}catch(_){say('クライアントIDを保存できません。ブラウザの保存設定を確認してください。');return}
 if(!window.google?.accounts?.oauth2){say('Google認証を準備しています…');connecting=true;refresh();try{await loadGoogle();say('準備できました。「Googleで一括接続」をもう一度押してください。')}catch(e){say(e.message)}finally{connecting=false;refresh()}return}
 connecting=true;const seq=++attempt;refresh();say('Googleアカウントを選択してください。');
 const fail=t=>{if(seq!==attempt)return;connecting=false;attempt++;say(t);refresh()};
 try{const client=google.accounts.oauth2.initTokenClient({client_id:id,scope:SCOPE,callback:r=>{if(seq!==attempt)return;if(r.error||!r.access_token){fail('Google認証に失敗しました。もう一度接続してください。');return}if(typeof google.accounts.oauth2.hasGrantedAllScopes==='function'&&!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE)){fail('スプレッドシートの編集権限を許可してください。');return}const lifetime=Number(r.expires_in);if(!Number.isFinite(lifetime)||lifetime<=0){fail('認証の有効期限を確認できませんでした。再接続してください。');return}token=r.access_token;expires=Date.now()+lifetime*1000;connecting=false;for(const a of Object.values(adapters()))a.set(token,expires);$('hubSetup').open=false;armExpiry();refresh();syncAll()},error_callback:()=>fail('Google認証が完了しませんでした。もう一度接続してください。')});client.requestAccessToken({prompt:''})}catch(e){fail('Googleに接続できません：'+e.message)}
}
async function syncAll(automatic=false){
 if(!active()||running||isBusy())return false;
 const a=adapters();if(!Object.values(a).every(Boolean))return false;
 running=true;refresh();say(automatic===true?'自動同期中…':'3種類を一括同期中…');
 const results=await Promise.allSettled(Object.values(a).map(x=>Promise.resolve().then(()=>x.sync())));
 running=false;const ok=results.every(r=>r.status==='fulfilled'&&r.value===true);
 if(active())say(ok?'すべて同期済み '+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}):'一部の同期を確認できません。下の各項目を確認してください。');
 refresh();return ok
}
window.kakeiboGoogleHub={open,report,refresh,disconnect,invalidate,syncAll};
mount();decorate();window.addEventListener('load',decorate);loadGoogle().catch(()=>{});
setInterval(()=>{if(token&&!active())clearAuth('認証期限切れ・Googleで一括再接続してください');else if(active())syncAll(true)},60000);
})();