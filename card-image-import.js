(()=>{
'use strict';
const norm=s=>String(s??'').normalize('NFKC').trim();
const merchantKey=s=>norm(s).toLowerCase().replace(/[\s・＊*]/g,'');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validDate=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);if(!m)return false;const d=new Date(+m[1],+m[2]-1,+m[3]);return +m[1]>=1900&&d.getFullYear()===+m[1]&&d.getMonth()+1===+m[2]&&d.getDate()===+m[3]};
function dateInfo(s,year){
 const m=/(?<!\d)(?:(\d{4}|\d{2})\s*[\/.\-年]\s*)?(\d{1,2})\s*[\/.\-月]\s*(\d{1,2})日?(?!\d)/.exec(s);
 if(!m)return null;
 const y=m[1]?(m[1].length===2?2000+Number(m[1]):Number(m[1])):Number(year);
 const date=[y,String(+m[2]).padStart(2,'0'),String(+m[3]).padStart(2,'0')].join('-');
 return {date:validDate(date)?date:'',rest:(s.slice(0,m.index)+' '+s.slice(m.index+m[0].length)).trim()};
}
const ignore=s=>/^(?:ご?利用明細|ご?利用日|ご?利用先|ご?利用金額|お支払(?:い)?(?:日|金額|額|合計|方法)|ご?請求(?:額|金額|合計)|合計|小計|総額|残高|ポイント|カード番号|明細一覧|対象期間|確定|未確定|戻る|詳細|次へ|前へ|[目月]次|表示期間|お知らせ|利用可能額|ショッピング利用|分割払い|リボ払い|一括払い|[0-9]+回払い|支払予定)/.test(s);
function amountInfo(s){
 if(/(?:[-−△▲]\s*[¥]?\s*\d|\d[\d,]*\s*円?\s*(?:返金|取消)|返金|取消|返品|キャッシュバック)/.test(s))return {negative:true};
 const re=/(?:¥\s*\d[\d,]*|\d[\d,]*\s*円|(?<![\d,])\d{1,3}(?:,\d{3})+(?![\d,]))/g;
 let a=[...s.matchAll(re)];
 if(!a.length){const m=/(?:^|\s)(\d{1,9})\s*$/.exec(s);if(m)a=[m];}
 if(!a.length)return null;
 const vals=a.map(m=>Number(m[0].replace(/\D/g,'')));
 const amount=vals.length===1&&Number.isSafeInteger(vals[0])&&vals[0]>0&&vals[0]<=999999999?vals[0]:'';
 let rest=s;for(let i=a.length-1;i>=0;i--)rest=rest.slice(0,a[i].index)+' '+rest.slice(a[i].index+a[i][0].length);
 return {amount,rest:rest.replace(/\s+/g,' ').trim(),ambiguous:!amount};
}
function parseStatement(text,year){
 const rows=[];let date='',pending=[],lineSource=[];
 const add=(detail,amount,flag,source)=>{detail=norm(detail).replace(/^[・|:\s]+|[・|:\s]+$/g,'').slice(0,200);if(!detail&&!amount)return;rows.push({date,detail,amount,flag,source:source.slice(0,400)});};
 const flush=()=>{if(pending.length)add(pending.join(' '),'','金額を確認',lineSource.join('\n'));pending=[];lineSource=[];};
 for(const raw of String(text??'').split(/\r?\n/)){
  let s=norm(raw).replace(/[｜|]/g,' ').replace(/\s+/g,' ');if(!s||ignore(s)||/^\d{1,2}:\d{2}$/.test(s)||/^(?:[＊*xX•]{2,}|\d{12,})/.test(s))continue;
  const d=dateInfo(s,year);
  if(d){flush();date=d.date;s=d.rest.replace(/^[（(]?[月火水木金土日](?:[)）]|曜)?(?:\s+|$)/,'').trim();if(!s)continue;if(ignore(s))continue;}
  if(!date&&!d)continue;
  const a=amountInfo(s);
  if(a?.negative){pending=[];lineSource=[];continue;}
  if(a){
   const parts=[...pending];if(a.rest&&!ignore(a.rest))parts.push(a.rest);
   add(parts.join(' '),a.amount,a.ambiguous?'金額の候補が複数・不明':parts.length?'':'店舗名を確認',[...lineSource,raw].join('\n'));pending=[];lineSource=[];
  }else if(/[\p{L}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)){
   if(pending.length>=2)flush();pending.push(s);lineSource.push(raw);
  }
 }
 flush();return rows.slice(0,250);
}
function classify(detail,amount,db){
 const key=merchantKey(detail), find=(arr,s)=>arr?.find(x=>norm(x)===norm(s))||'';
 if(key){const past=(db.records||[]).filter(r=>!r.deletedAt&&!r.deleted&&merchantKey(r.detail)===key).sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0];if(past)return {purpose:find(db.purposes,past.purpose),classification:find(db.classes,past.classification),reason:'過去の登録から候補を設定'};}
 let p='',c='';
 if(/セブン(?:イレブン)?|ローソン|ファミリーマート|ファミマ|ミニストップ|デイリーヤマザキ|7-eleven/.test(key)){p='食費（外）';c='コンビニ';}
 else if(/スーパー|カスミ|ヤオコー|ベルク|たいらや|tairaya|西友|オーケー/.test(key)){p='食費（家）';c='スーパー';}
 else if(/スターバックス|starbucks|マクドナルド|mcdonald|すき家|吉野家|松屋|サイゼリヤ|スシロー|くら寿司|ガスト|ドトール|コメダ|飲食店/.test(key)){
 p='食費（外）';const n=Number(amount);if(n>0){const lower=n<1000?0:n<3000?1000:n<5000?3000:5000;c=(db.classes||[]).find(v=>norm(v).startsWith('飲食店')&&new RegExp('^飲食店\\s*'+lower+'(?:\\D|$)').test(norm(v)))||'';}
 }else if(/amazon|アマゾン|楽天市場|yahoo!ショッピング/.test(key))c='通販';
 else if(/ウエルシア|ウェルシア|マツモトキヨシ|マツキヨ|スギ薬局|ツルハ|ドラッグストア/.test(key)){p='日用品';c='ドラッグストア';}
 else if(/ダイソー|daiso|セリア|seria|キャンドゥ/.test(key)){p='日用品';c='百均';}
 else if(/eneos|エネオス|出光|コスモ石油/.test(key))p='車関係';
 return {purpose:find(db.purposes,p),classification:find(db.classes,c),reason:p||c?'店舗名から候補を設定':'用途・分類を選択'};
}
const duplicate=(r,records)=>Boolean(r.date&&r.amount&&r.payment&&(records||[]).some(x=>!x.deleted&&!x.deletedAt&&x.date===r.date&&Number(x.amount)===Number(r.amount)&&x.payment===r.payment));
window.kakeiboCardImport={parseStatement,classify,duplicate,validDate};
function mount(){
 const anchor=document.getElementById('editNotice');if(!anchor||document.getElementById('cardImageImport'))return;
 anchor.insertAdjacentHTML('afterend', '<details class="card collapsible" id="cardImageImport" style="margin:0 0 12px;background:#fff7f7"><summary style="font-weight:700;cursor:pointer">💳 カード明細（スクリーンショット）</summary><p class="sub">カードの利用明細画面を画像で選択し、支出をまとめて登録します。画像は端末内で読み取り、外部へ送信しません。</p><div class="grid" style="margin-bottom:8px"><div class="field"><label for="ciYear">年（画像に年がない場合）</label><input id="ciYear" type="number" min="1900" max="9999"></div><div class="field"><label for="ciPayment">支払い方法</label><select id="ciPayment"></select></div><div class="field"><label for="ciWho">誰用</label><select id="ciWho"></select></div></div><label for="ciFiles">スクリーンショット（1回5枚まで）</label><input type="file" id="ciFiles" accept="image/*" multiple style="margin:8px 0;max-width:100%"><button type="button" id="ciRead" class="secondary" style="width:100%">明細を読み取る</button><p id="ciStatus" class="sub" role="status" aria-live="polite"></p><div id="ciReview" hidden><p class="sub">選択した明細だけ保存します。読み取り間違い・用途・分類を確認してください。返金・取消・合計行は登録しないでください。</p><button type="button" class="secondary" id="ciApply" style="width:100%">上の支払い方法・誰用を全候補に適用</button><div id="ciRows"></div><button type="button" class="secondary" id="ciManual" style="width:100%;margin:6px 0">＋ 明細を手入力で追加</button><button type="button" id="ciSave" style="width:100%">選択した明細を一括保存</button><details style="margin-top:8px"><summary class="sub">読み取った元の文字（確認用）</summary><pre id="ciRaw" style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px"></pre></details><button type="button" class="secondary" id="ciClear" style="width:100%;margin-top:8px">読み取り結果をクリア</button></div></details>');
 const root=document.getElementById('cardImageImport'),$=id=>root.querySelector('#'+id),db=()=>window.db||{};
 let rows=[],raw='',busy=false;
 const opts=(arr,value)=>'<option value="">選択してください</option>'+[...new Set(arr||[])].map(v=>'<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(v)+'</option>').join('');
 const selectors=()=>{for(const [id,k] of [['ciPayment','payments'],['ciWho','who']]){let v=$(id).value;$(id).innerHTML=opts(db()[k],v);}};
 $('ciYear').value=new Date().getFullYear();selectors();root.addEventListener('toggle',()=>{if(root.open)selectors()});
 function status(s){$('ciStatus').textContent=s;}
 function field(label,k,v,type='text',arr){return '<label style="display:block;font-size:13px;margin:5px 0">'+label+(arr?'<select data-k="'+k+'">'+opts(arr,v)+'</select>':'<input data-k="'+k+'" type="'+type+'" value="'+esc(v)+'"'+(type==='number'?' min="1" max="999999999" step="1"':'')+(k==='detail'?' maxlength="200"':'')+'>')+'</label>';}
 function warnings(){const records=db().records||[];let n=0;rows.forEach((r,i)=>{const dup=duplicate(r,records)||rows.some((q,j)=>j!==i&&q.checked&&q.date===r.date&&q.payment&&q.payment===r.payment&&Number(q.amount)===Number(r.amount)&&r.amount);const el=$('ciRows').querySelector('[data-warn="'+i+'"]');if(el)el.textContent=[r.flag,r.reason,dup?'⚠ 重複の可能性あり':''].filter(Boolean).join(' ／ ');if(r.checked)n++;});$('ciSave').textContent='選択した '+n+' 件を一括保存';$('ciSave').disabled=busy||!n;}
 function render(){const d=db();$('ciRows').innerHTML=rows.map((r,i)=>'<div class="card" data-i="'+i+'" style="margin:8px 0;padding:12px;background:#fff"><label style="display:flex;align-items:center;gap:8px;font-weight:700"><input type="checkbox" data-k="checked" '+(r.checked?'checked':'')+' style="width:20px;height:20px">登録する明細 '+(i+1)+'</label><div class="grid">'+field('利用日','date',r.date,'date')+field('金額（円）','amount',r.amount,'number')+'</div>'+field('店舗・詳細','detail',r.detail)+'<div class="grid">'+field('用途','purpose',r.purpose,'text',d.purposes)+field('分類','classification',r.classification,'text',d.classes)+field('支払い方法','payment',r.payment,'text',d.payments)+field('誰用','who',r.who,'text',d.who)+'</div><p class="sub" data-warn="'+i+'" style="color:#9a4d32"></p><button type="button" class="secondary" data-remove="'+i+'">候補から除外</button></div>').join('');$('ciRaw').textContent=raw;warnings();}
 $('ciRows').addEventListener('input',e=>{const t=e.target,r=rows[Number(t.closest('[data-i]')?.dataset.i)],k=t.dataset.k;if(!r||!k)return;r[k]=k==='checked'?t.checked:k==='amount'?(t.value===''?'':Number(t.value)):t.value;warnings();});
 $('ciRows').addEventListener('click',e=>{const t=e.target.closest('[data-remove]');if(t){rows.splice(Number(t.dataset.remove),1);render();}});
 $('ciApply').onclick=()=>{rows.forEach(r=>{if($('ciPayment').value)r.payment=$('ciPayment').value;if($('ciWho').value)r.who=$('ciWho').value;});render();};
 $('ciManual').onclick=()=>{if(rows.length>=250)return status('候補は250件までです。');rows.push({date:'',amount:'',detail:'',purpose:'',classification:'',payment:$('ciPayment').value,who:$('ciWho').value,checked:true});render();};
 $('ciClear').onclick=()=>{if(busy)return;rows=[];raw='';render();$('ciReview').hidden=true;status('読み取り結果を消去しました。');};
 $('ciRead').onclick=async()=>{
 if(busy)return;const files=[...$('ciFiles').files],year=Number($('ciYear').value);
 if(!files.length)return status('画像を選んでください。');
 if(files.length>5)return status('画像は1回に5枚まで選んでください。');
 if(!Number.isInteger(year)||year<1900||year>9999)return status('年を確認してください。');
 if(!$('ciPayment').value||!$('ciWho').value)return status('支払い方法と誰用を選んでください。');
 if(!window.Tesseract||typeof prepareReceiptPhoto!=='function')return status('読み取り機能が読み込まれていません。通信環境を確認し、再読み込みしてください。');
 if(rows.length&&!confirm('未保存の候補があります。新しい読み取り結果を追加しますか？'))return;
 busy=true;$('ciRead').disabled=true;$('ciClear').disabled=true;warnings();let worker=null,failed=0,added=0;
 try{
 status('文字読み取りを準備しています…');
 worker=await Tesseract.createWorker('jpn+eng',1,{logger:m=>{if(m.status==='recognizing text')status('文字を読み取り中 '+Math.round(m.progress*100)+'%');}});
 for(let i=0;i<files.length;i++){
 try{status((i+1)+'/'+files.length+'枚目を読み取り中…');const canvas=await prepareReceiptPhoto(files[i]);const result=await worker.recognize(canvas);const text=result.data.text||'';raw=(raw+'\n--- 画像 '+(i+1)+' ---\n'+text).slice(0,100000);for(const c of parseStatement(text,year)){if(rows.length>=250)break;const r={...c,...classify(c.detail,c.amount,db()),payment:$('ciPayment').value,who:$('ciWho').value};r.checked=!!(r.date&&r.amount&&r.detail&&!duplicate(r,db().records)&&!rows.some(q=>q.date===r.date&&q.amount===r.amount&&q.payment===r.payment));rows.push(r);added++;}}
 catch(e){failed++;}
 }
 status(added+'件の候補を読み取りました。'+(failed?failed+'枚は読み取れませんでした。':'')+' 内容を確認してください。'+(!added?' 下の元の文字を確認し、手入力もできます。':''));
 }catch(e){status('文字読み取りを開始できませんでした。通信環境や画像形式を確認し、もう一度試してください。');}
 finally{if(worker)try{await worker.terminate();}catch(e){}busy=false;$('ciRead').disabled=false;$('ciClear').disabled=false;$('ciFiles').value='';$('ciReview').hidden=false;render();}
 };
 $('ciSave').onclick=()=>{
 if(busy)return;const selected=rows.filter(r=>r.checked),d=db();if(!selected.length)return;
 if(selected.some(r=>!validDate(r.date)||!Number.isSafeInteger(r.amount)||r.amount<=0||r.amount>999999999||!r.detail.trim()||!d.purposes?.includes(r.purpose)||!d.classes?.includes(r.classification)||!d.payments?.includes(r.payment)||!d.who?.includes(r.who)))return status('選択した明細の日付、金額、店舗、用途、分類、支払い方法、誰用を確認してください。');
 const duplicates=selected.filter((r,i)=>duplicate(r,d.records)||selected.some((q,j)=>i!==j&&q.date===r.date&&q.amount===r.amount&&q.payment===r.payment)).length;
 if(!confirm((duplicates?'重複の可能性がある明細が '+duplicates+' 件あります。\n':'')+selected.length+'件の支出を登録しますか？'))return;
 try{const n=window.kakeiboImportCardRows(selected);rows=rows.filter(r=>!r.checked);if(!rows.length)raw='';render(); status(n+'件を端末に保存しました。Google同期の状態は設定画面から確認できます。');}catch(e){status(e.message||'保存に失敗しました。');}
 };
}
if(typeof document!=='undefined'&&document.getElementById)mount();
})();