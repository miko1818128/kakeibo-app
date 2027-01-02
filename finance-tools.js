(()=>{'use strict';
if(window.kakeiboFinance)return;
const $=id=>document.getElementById(id), db=()=>window.db, money=n=>'¥'+Math.round(n||0).toLocaleString('ja-JP'), str=v=>typeof v==='string'&&v.length<=500;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const monthOK=v=>typeof v==='string'&&/^(19\d{2}|[2-9]\d{3})-(0[1-9]|1[0-2])$/.test(v);
const amountOK=v=>Number.isSafeInteger(v)&&v>=0&&v<=999999999;
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const budgetId=(month,purpose)=>'budget:'+month+':'+encodeURIComponent(purpose);
const valid=r=>!!r&&str(r.id)&&Number.isSafeInteger(r.updatedAt)&&r.updatedAt>0&&(r.kind==='budget'||r.kind==='rule'||r.kind==='card')&&(r.deleted===true||(r.kind==='card'?r.id==='card:'+encodeURIComponent(r.payment)&&str(r.payment)&&!!r.payment&&Number.isInteger(r.closeDay)&&r.closeDay>=1&&r.closeDay<=31&&Number.isInteger(r.payDay)&&r.payDay>=1&&r.payDay<=31&&[0,1,2].includes(r.offset)&&(r.offset!==0||r.payDay>=r.closeDay):r.kind==='budget'?monthOK(r.month)&&str(r.purpose)&&r.purpose.length>0&&r.id===budgetId(r.month,r.purpose)&&amountOK(r.amount):r.id.startsWith('rule:')&&monthOK(r.start)&&(!r.end||(monthOK(r.end)&&r.end>=r.start))&&Number.isInteger(r.day)&&r.day>=1&&r.day<=31&&amountOK(r.amount)&&r.amount>0&&['purpose','payment','who','classification','detail'].every(k=>str(r[k]))&&!!r.purpose&&!!r.payment&&!!r.who&&typeof r.active==='boolean'));
const newer=(r,o)=>!o||r.updatedAt>o.updatedAt||(r.updatedAt===o.updatedAt&&r.deleted&&!o.deleted);
function map(rows){const m=new Map();for(const r of Array.isArray(rows)?rows:[])if(valid(r)&&newer(r,m.get(r.id)))m.set(r.id,r);return m}
const local=()=>[...map(db().financeV1).values()];
function merge(rows){const m=map(local());let changed=false;for(const r of rows||[]){if(valid(r)&&newer(r,m.get(r.id))){m.set(r.id,r);changed=true}}if(changed){const before=db().financeV1;db().financeV1=[...m.values()];try{window.save()}catch(e){db().financeV1=before;throw e}}return changed}
function upsert(r){const old=map(local()).get(r.id);r.updatedAt=Math.max(Date.now(),(old?.updatedAt||0)+1);if(!valid(r))throw Error('入力内容を確認してください');merge([r]);return r}
function monthIndex(m){return Number(m.slice(0,4))*12+Number(m.slice(5,7))-1}
function monthAt(i){return String(Math.floor(i/12)).padStart(4,'0')+'-'+String(i%12+1).padStart(2,'0')}
function dueDate(m,day){const [y,mo]=m.split('-').map(Number);return m+'-'+String(Math.min(day,new Date(y,mo,0).getDate())).padStart(2,'0')}
const detailKey=x=>String(x??'').normalize('NFKC').toLowerCase().replace(/[\s・、。]/g,'');
function fixedMatch(rule,month,rows){
 return rows.some(r=>!r.deleted&&!r.deletedAt&&String(r.date||'').slice(0,7)===month&&Number(r.amount)===rule.amount&&r.payment===rule.payment&&r.who===rule.who&&r.purpose===rule.purpose&&detailKey(r.detail)===detailKey(rule.detail));
}
let fixedSkipped=0;
function materialize(onlyId=null,asOf=today()){
 fixedSkipped=0;
 const ids=new Set((db().records||[]).map(r=>String(r.id))),added=[];
 for(const rule of local().filter(r=>r.kind==='rule'&&!r.deleted&&r.active&&(!onlyId||r.id===onlyId))){
  const end=rule.end&&rule.end<asOf.slice(0,7)?rule.end:asOf.slice(0,7);
  if(rule.start>end)continue;
  const from=monthIndex(rule.start),to=monthIndex(end);
  if(to-from>1200)continue;
  for(let i=from;i<=to;i++){const m=monthAt(i),date=dueDate(m,rule.day),id='fixed:'+rule.id+':'+m;
   if(date>asOf||ids.has(id))continue;
   if(fixedMatch(rule,m,[...(db().records||[]),...added])){fixedSkipped++;continue;}
   added.push({id,date,purpose:rule.purpose,payment:rule.payment,who:rule.who,amount:rule.amount,discount:0,classification:rule.classification,detail:rule.detail,updatedAt:Date.now(),fixedRuleId:rule.id});
   ids.add(id)
  }
 }
 if(added.length){const before=db().records;db().records=[...(before||[]),...added];try{window.save()}catch(e){db().records=before;throw e}}
 return added.length
}
function expenseRows(period){return (db().records||[]).filter(r=>!r.deleted&&typeof r.date==='string'&&(period.annual?r.date.slice(0,4)===period.year:r.date.slice(0,7)===period.month))}
function sum(rows){return rows.reduce((a,r)=>a+(Number(r.amount)||0),0)}
function salaryRows(period){if(window.kakeiboIncomeApi)return window.kakeiboIncomeApi.all().filter(r=>period.annual?r.month.slice(0,4)===period.year:r.month===period.month);try{const rows=JSON.parse(localStorage.getItem('kakeiboSalaryV1')||'[]');return Array.isArray(rows)?rows.filter(r=>!r.deleted&&typeof r.month==='string'&&(period.annual?r.month.slice(0,4)===period.year:r.month===period.month)&&Number.isFinite(Number(r.net))&&Number.isFinite(Number(r.bonusNet))):[]}catch(_){return []}}
const income=rows=>rows.reduce((a,r)=>a+Number(r.net)+Number(r.bonusNet),0);
const summary=()=>{const p=window.kakeiboFinancePeriod?.();return p||{month:today().slice(0,7),year:today().slice(0,4),annual:false}};
function fieldOptions(id,values,extra){const node=$(id);if(!node)return;const saved=node.value;const list=[...new Set([...(values||[]),...(extra?[extra]:[]),...(saved?[saved]:[])].filter(Boolean))];const html=list.map(v=>'<option value="'+esc(v)+'">'+esc(v)+'</option>').join('');if(node.innerHTML!==html){node.innerHTML=html;if(list.includes(saved))node.value=saved}}
const panel=(title,id,content,open=false)=>'<details class="card collapsible" id="'+id+'"'+(open?' open':'')+'><summary class="collapseHead"><b>'+title+'</b></summary><div class="collapseBody">'+content+'</div></details>';
function mount(){
 const section=$('summary'),settings=$('settingCards');if(!section||!settings)return;
 const overview=panel('収支管理','financeIncome','<div class="sub" id="financePeriod"></div><div class="grid" style="margin-top:8px"><div class="stat"><div class="label">収入（手取り合計）</div><b id="financeIncomeAmt">—</b></div><div class="stat"><div class="label">支出合計</div><b id="financeExpenseAmt">—</b></div></div><div class="stat" style="margin-top:8px"><div class="label">収支（収入 − 支出）</div><div class="total" id="financeBalance">—</div></div><p class="sub" id="financeIncomeNote">収入ページに登録した手取りを使用します。</p>',true);
 const individuals=panel('個人別の収支','financePeople','<div style="overflow-x:auto" id="financePeopleTable"></div><p class="sub">2人用の支出は共通支出として別表示します。個人の残額には割り振らず、全体の収支に含めます。</p>');
 const budget=panel('予算管理','financeBudget','<p class="sub" id="financeBudgetPeriod"></p><div id="financeBudgetTotals" class="grid" style="margin:8px 0"></div><div id="financeBudgetList"></div><form id="financeBudgetForm" style="margin-top:14px"><div class="grid"><div class="field"><label for="budgetMonth">予算の年月</label><input id="budgetMonth" type="month" required></div><div class="field"><label for="budgetPurpose">用途</label><select id="budgetPurpose" required></select></div></div><div class="field"><label for="budgetAmount">月の予算（円）</label><input id="budgetAmount" type="number" inputmode="numeric" min="0" max="999999999" step="1" required></div><div class="row" style="flex-wrap:wrap"><button type="submit">予算を保存</button><button class="secondary" type="button" id="budgetDelete">予算を解除</button></div><p class="sub" id="budgetStatus" role="status"></p></form>');
 section.firstElementChild.insertAdjacentHTML('afterend',overview+individuals+budget);
 const fixed=panel('固定費の自動登録','financeFixed','<p class="sub">設定した支払日以降、アプリでGoogle同期すると未登録の月を自動登録します。同じ固定費・同じ月は1回のみ。すでに同じ月・名称・金額・支払い方法・用途・誰用で登録した支出も重複登録しません。停止・編集しても登録済みの支出は変更しません。</p><div id="fixedRuleList"></div><button type="button" class="secondary" id="fixedRun" style="width:100%;margin-top:8px">今日までの固定費を確認・登録</button><p class="sub" id="fixedRunStatus" role="status"></p><form id="fixedRuleForm"><h3 id="fixedFormTitle" style="margin:12px 0">固定費を追加</h3><div class="field"><label for="fixedTitle">名称・詳細</label><input id="fixedTitle" required maxlength="500" placeholder="家賃、保険、サブスクなど"></div><div class="grid"><div class="field"><label for="fixedAmount">月額（円）</label><input id="fixedAmount" type="number" inputmode="numeric" min="1" max="999999999" step="1" required></div><div class="field"><label for="fixedDay">毎月の支払日</label><input id="fixedDay" type="number" inputmode="numeric" min="1" max="31" step="1" value="1" required></div></div><div class="grid"><div class="field"><label for="fixedStart">開始年月</label><input id="fixedStart" type="month" required></div><div class="field"><label for="fixedEnd">終了年月（任意）</label><input id="fixedEnd" type="month"></div></div><div class="grid"><div class="field"><label for="fixedPurpose">用途</label><select id="fixedPurpose" required></select></div><div class="field"><label for="fixedPayment">支払い方法</label><select id="fixedPayment" required></select></div><div class="field"><label for="fixedWho">誰用</label><select id="fixedWho" required></select></div><div class="field"><label for="fixedClass">分類</label><select id="fixedClass"></select></div></div><div class="row" style="flex-wrap:wrap"><button id="fixedSave" type="submit">固定費を保存</button><button type="button" class="secondary" id="fixedCancel" hidden>編集をやめる</button></div><p class="sub" id="fixedStatus" role="status"></p></form>');
 settings.insertAdjacentHTML('beforebegin',fixed);
 $('financeBudgetForm').onsubmit=saveBudget;$('budgetDelete').onclick=deleteBudget;$('budgetMonth').onchange=readBudgetForm;$('budgetPurpose').onchange=readBudgetForm;
 $('fixedRun').onclick=()=>{if(!confirm('設定済みの固定費について、今日までの未登録分を追加しますか？'))return;try{const n=materialize();window.render();$('fixedRunStatus').textContent=n+'件登録・既存支出と一致 '+fixedSkipped+'件（追加なし）';if(n)requestSync()}catch(e){$('fixedRunStatus').textContent='登録できません：'+e.message}};
 $('fixedRuleForm').onsubmit=saveRule;$('fixedCancel').onclick=resetRule;$('fixedRuleList').addEventListener('click',ruleAction);
 $('fixedStart').value=today().slice(0,7);
}
let lastPeriod='',editingRule=null;
function readBudgetForm(){const m=$('budgetMonth')?.value,p=$('budgetPurpose')?.value;if(!m||!p)return;const b=map(local()).get(budgetId(m,p));$('budgetAmount').value=b&&!b.deleted?b.amount:''}
function renderBudget(p,expenses){
 const rows=local().filter(r=>r.kind==='budget'&&!r.deleted&&(p.annual?r.month.slice(0,4)===p.year:r.month===p.month)),purposes=[...new Set([...(db().purposes||[]),...rows.map(r=>r.purpose),...expenses.map(r=>r.purpose).filter(Boolean)])];
 $('financeBudgetPeriod').textContent=p.annual?p.year+'年：設定済みの月だけ予算と支出を比較します。':'表示期間：'+p.month.replace('-','年')+'月（2人全体）';
 const configured=new Set(rows.map(r=>r.month+'|'+r.purpose)),budgetTotal=sum(rows),covered=sum(expenses.filter(r=>configured.has(String(r.date).slice(0,7)+'|'+r.purpose))),uncovered=sum(expenses)-covered;
 $('financeBudgetTotals').innerHTML=rows.length?'<div class="stat"><div class="label">設定済み予算</div><b>'+money(budgetTotal)+'</b></div><div class="stat"><div class="label">対象支出</div><b>'+money(covered)+'</b></div><div class="stat"><div class="label">'+(budgetTotal-covered<0?'超過金額':'残り予算')+'</div><b style="color:'+(budgetTotal-covered<0?'#a64b4b':'#347553')+'">'+money(Math.abs(budgetTotal-covered))+'</b></div><div class="stat"><div class="label">予算未設定の支出</div><b>'+money(uncovered)+'</b></div>':'<p class="sub">月ごとの用途別予算を下の欄から設定してください。</p>';
 $('financeBudgetList').innerHTML=purposes.length?purposes.map(k=>{const bs=rows.filter(r=>r.purpose===k),actual=expenses.filter(r=>r.purpose===k),months=new Set(bs.map(r=>r.month)),spent=sum(p.annual&&bs.length?actual.filter(r=>months.has(r.date.slice(0,7))):actual),limit=bs.reduce((a,r)=>a+r.amount,0),left=limit-spent,rate=limit?Math.min(100,Math.max(0,spent/limit*100)):spent>0?100:0;return '<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row between"><b>'+esc(k)+'</b><span>'+money(spent)+' / '+(bs.length?money(limit):'未設定')+'</span></div>'+(bs.length?'<div style="height:8px;background:#eee;border-radius:9px;margin:7px 0;overflow:hidden"><div style="height:100%;width:'+rate+'%;background:'+(left<0?'#cb7479':'#88b5a0')+'"></div></div><div class="sub" style="color:'+(left<0?'#a64b4b':'var(--muted)')+'">'+(left<0?'予算超過 ':'残り ')+money(Math.abs(left))+(p.annual?'（'+months.size+'か月設定済み）':'')+'</div>':'')+'</div>'}).join(''):'<p class="sub">まだ予算・支出はありません。</p>';
 fieldOptions('budgetPurpose',[...(db().purposes||[]),...rows.map(x=>x.purpose)]);
 const key=p.year+'|'+p.month+'|'+p.annual;if(lastPeriod!==key){lastPeriod=key;$('budgetMonth').value=p.month;readBudgetForm()}
}
function render(){
 if(!$('financeIncome'))return;
 const p=summary(),expenses=expenseRows(p),sal=salaryRows(p),totalIncome=income(sal),totalSpend=sum(expenses);
 $('financePeriod').textContent=p.annual?p.year+'年（1〜12月）':p.month.replace('-','年')+'月';
 $('financeIncomeAmt').textContent=sal.length?money(totalIncome):'未登録';$('financeExpenseAmt').textContent=money(totalSpend);$('financeBalance').textContent=sal.length?money(totalIncome-totalSpend):'—';$('financeBalance').style.color=sal.length&&totalIncome<totalSpend?'#a64b4b':'';
 $('financeIncomeNote').textContent=sal.length?'給料・ボーナス・配当などの手取りを集計しています。未入力・未同期のデータは含まれません。':'収入ページに手取りを入力すると収支を表示します。';
 const people=['みこしば','とよかわ'];
 const missing=people.filter(n=>!sal.some(r=>r.who===n));if(sal.length&&missing.length)$('financeIncomeNote').textContent+=' 未登録：'+missing.join('・')+'。';if(p.annual&&sal.length)$('financeIncomeNote').textContent+=' 年間収入は登録済みの月のみ（各人の登録月：'+people.map(n=>n+' '+new Set(sal.filter(r=>r.who===n).map(r=>r.month)).size+'か月').join('、')+'）。';
 const shared=expenses.filter(r=>r.who==='2人'),other=expenses.filter(r=>!people.includes(r.who)&&r.who!=='2人');
 const line=(label,inc,spent,bal)=>'<tr><th scope="row" style="text-align:left">'+esc(label)+'</th><td>'+inc+'</td><td>'+money(spent)+'</td><td>'+bal+'</td></tr>';
 $('financePeopleTable').innerHTML='<table class="finance-table" style="width:100%;border-collapse:collapse;font-size:12px;white-space:nowrap;text-align:right"><thead><tr><th style="text-align:left">誰用</th><th>手取り収入</th><th>支出</th><th>収支</th></tr></thead><tbody>'+people.map(n=>{const ss=sal.filter(r=>r.who===n),spent=sum(expenses.filter(r=>r.who===n));return line(n,ss.length?money(income(ss)):'未登録',spent,ss.length?money(income(ss)-spent):'—')}).join('')+line('2人共通','—',sum(shared),'—')+(other.length?line('その他','—',sum(other),'—'):'')+line('2人合計',sal.length?money(totalIncome):'未登録',totalSpend,sal.length?money(totalIncome-totalSpend):'—')+'</tbody></table>';
 renderBudget(p,expenses);renderRules()
}
function requestSync(){if(window.kakeiboQueueSync)window.kakeiboQueueSync();else if(window.kakeiboSync)window.kakeiboSync()}
function saveBudget(e){e.preventDefault();const month=$('budgetMonth').value,purpose=$('budgetPurpose').value,amount=Number($('budgetAmount').value);if(!$('budgetAmount').value||!monthOK(month)||!purpose||!amountOK(amount)){$('budgetStatus').textContent='年月・用途・金額を確認してください。';return}try{upsert({id:budgetId(month,purpose),kind:'budget',month,purpose,amount,deleted:false});render();$('budgetStatus').textContent='予算を保存しました。';requestSync()}catch(e){$('budgetStatus').textContent='保存できません：'+e.message}}
function deleteBudget(){const month=$('budgetMonth').value,purpose=$('budgetPurpose').value,old=map(local()).get(budgetId(month,purpose));if(!old||old.deleted){$('budgetStatus').textContent='この年月・用途の予算は未設定です。';return}if(!confirm('この予算設定を解除しますか？ 支出データは消えません。'))return;try{upsert({...old,deleted:true});readBudgetForm();render();$('budgetStatus').textContent='予算を解除しました。';requestSync()}catch(e){$('budgetStatus').textContent='解除できません：'+e.message}}
function renderRules(){if(!$('fixedRuleList'))return;const groups=[['fixedPurpose','purposes','purpose'],['fixedPayment','payments','payment'],['fixedWho','who','who'],['fixedClass','classes','classification']],old=editingRule?map(local()).get(editingRule):null;for(const [id,k,field] of groups)fieldOptions(id,db()[k],old?.[field]);const rows=local().filter(r=>r.kind==='rule'&&!r.deleted);$('fixedRuleList').innerHTML=rows.length?rows.map(r=>'<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row between"><b>'+esc(r.detail)+'</b><b>'+money(r.amount)+'</b></div><div class="sub">毎月'+r.day+'日 ｜ '+esc(r.start)+(r.end?'〜'+esc(r.end):'〜')+' ｜ '+esc(r.who)+' ｜ '+(r.active?'自動登録中':'停止中')+'</div><div class="row" style="margin-top:6px;flex-wrap:wrap"><button type="button" class="secondary" data-rule="'+esc(r.id)+'" data-action="edit">編集</button><button type="button" class="secondary" data-rule="'+esc(r.id)+'" data-action="pause">'+(r.active?'停止':'再開')+'</button><button type="button" class="secondary" data-rule="'+esc(r.id)+'" data-action="delete">削除</button></div></div>').join(''):'<p class="sub">登録済みの固定費はありません。</p>'}
function resetRule(){editingRule=null;$('fixedRuleForm').reset();$('fixedStart').value=today().slice(0,7);$('fixedDay').value='1';$('fixedFormTitle').textContent='固定費を追加';$('fixedSave').textContent='固定費を保存';$('fixedCancel').hidden=true;renderRules()}
function saveRule(e){e.preventDefault();const existing=editingRule?map(local()).get(editingRule):null;if(editingRule&&(!existing||existing.deleted)){$('fixedStatus').textContent='他の端末で削除されました。再度入力してください。';resetRule();return}
 const r={id:editingRule||'rule:'+crypto.randomUUID(),kind:'rule',start:$('fixedStart').value,end:$('fixedEnd').value,day:Number($('fixedDay').value),amount:Number($('fixedAmount').value),purpose:$('fixedPurpose').value,payment:$('fixedPayment').value,who:$('fixedWho').value,classification:$('fixedClass').value,detail:$('fixedTitle').value.trim().replace(/[<>]/g,c=>c==='<'?'＜':'＞'),active:existing?existing.active:true,deleted:false};
 if(!r.detail||!monthOK(r.start)||(r.end&&(!monthOK(r.end)||r.end<r.start))||monthIndex(today().slice(0,7))-monthIndex(r.start)>1200||!valid({...r,updatedAt:Date.now()})){$('fixedStatus').textContent='名称・年月・支払日・金額を確認してください。';return}
 if(!existing&&local().some(q=>q.kind==='rule'&&!q.deleted&&q.active&&q.day===r.day&&q.amount===r.amount&&q.payment===r.payment&&q.who===r.who&&q.purpose===r.purpose&&detailKey(q.detail)===detailKey(r.detail))){$('fixedStatus').textContent='同じ内容の固定費設定があります。既存の設定を編集してください。';return}
 if(!existing&&r.start<today().slice(0,7)&&!confirm('過去の開始年月から登録対象になります。すでに手入力した固定費と重複しないか確認してください。続けますか？'))return;
 try{upsert(r);const n=materialize(r.id);resetRule();window.render();$('fixedStatus').textContent='固定費を保存しました。'+(n?n+'件の支出を登録しました。':'対象日はGoogle同期時に確認します。')+(fixedSkipped?' 既存支出と一致した '+fixedSkipped+'件は追加しませんでした。':'');requestSync()}catch(e){$('fixedStatus').textContent='保存できません：'+e.message}}
function ruleAction(e){const b=e.target.closest('button[data-rule]');if(!b)return;const r=map(local()).get(b.dataset.rule);if(!r||r.deleted)return;const act=b.dataset.action;if(act==='edit'){editingRule=r.id;renderRules();const fields={fixedTitle:'detail',fixedAmount:'amount',fixedDay:'day',fixedStart:'start',fixedEnd:'end',fixedPurpose:'purpose',fixedPayment:'payment',fixedWho:'who',fixedClass:'classification'};for(const [id,k] of Object.entries(fields))$(id).value=r[k];$('fixedFormTitle').textContent='固定費を編集';$('fixedSave').textContent='変更を保存';$('fixedCancel').hidden=false;$('fixedFormTitle').scrollIntoView({block:'center'});return}
 if(act==='delete'&&!confirm('この固定費設定を削除しますか？ 登録済みの支出は残ります。'))return;
 if(act==='pause'&&r.active&&!confirm('今後の自動登録を停止しますか？'))return;
 try{upsert(act==='delete'?{...r,deleted:true}:{...r,active:!r.active,start:r.active?r.start:(r.start>today().slice(0,7)?r.start:today().slice(0,7))});if(editingRule===r.id)resetRule();render();$('fixedStatus').textContent=act==='delete'?'固定費設定を削除しました。':r.active?'自動登録を停止しました。':'自動登録を今月以降から再開しました。Google同期時に対象月を確認します。';requestSync()}catch(e){$('fixedStatus').textContent='変更できません：'+e.message}}
window.kakeiboFinance={valid,local,merge,upsert,materialize,render,fixedMatch};window.kakeiboFinanceRender=render;
mount();render();window.addEventListener('storage',e=>{if(e.key==='kakeiboSalaryV1')render()});
})();