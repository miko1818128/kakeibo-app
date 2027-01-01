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
// Keep OCR reading order by physical image coordinates, not OCR text block order.
function visualLines(data){
 const words=(data?.words||[]).filter(w=>norm(w.text)&&w.bbox&&Number.isFinite(w.bbox.x0)&&Number.isFinite(w.bbox.y0)&&w.bbox.y1>w.bbox.y0);
 if(!words.length)return String(data?.text||'').split(/\r?\n/).map((text,i)=>({text,y:i,h:1,spatial:false}));
 const middle=a=>{a=[...a].sort((x,y)=>x-y);return a[Math.floor(a.length/2)]||1;};
 const height=middle(words.map(w=>w.bbox.y1-w.bbox.y0)), groups=[];
 for(const w of [...words].sort((a,b)=>(a.bbox.y0+a.bbox.y1)-(b.bbox.y0+b.bbox.y1)||a.bbox.x0-b.bbox.x0)){
  const y=(w.bbox.y0+w.bbox.y1)/2,h=w.bbox.y1-w.bbox.y0;
  let best=null,delta=Infinity;
  for(const g of groups){const d=Math.abs(g.y-y), overlap=Math.min(g.y+g.h/2,w.bbox.y1)-Math.max(g.y-g.h/2,w.bbox.y0);
   if(d<=Math.max(3,Math.min(height,Math.max(h,g.h))*.62)&&overlap>=Math.min(h,g.h)*.36&&d<delta){best=g;delta=d;}}
  if(!best){groups.push({words:[w],y,h});continue;}
  best.words.push(w);best.y=middle(best.words.map(v=>(v.bbox.y0+v.bbox.y1)/2));best.h=middle(best.words.map(v=>v.bbox.y1-v.bbox.y0));
 }
 return groups.sort((a,b)=>a.y-b.y).map(g=>({text:g.words.sort((a,b)=>a.bbox.x0-b.bbox.x0).map(w=>w.text).join(' '),y:g.y,h:height,spatial:true}));
}
const tidy=s=>norm(s).replace(/[｜|]/g,' ').replace(/\s+([,，])\s*/g,'$1').replace(/([,，])\s+(?=\d)/g,'$1').replace(/(\d)\s*([年月日])\s*/g,'$1$2').replace(/\s+/g,' ').trim();
const merchantText=s=>s.replace(/\s*(?:一括払い|一括|本人|家族|[0-9]+回払い|[0-9]+回)\s*$/,'').replace(/^[・|:\s]+|[・|:\s]+$/g,'').trim();
function parseStatement(input,year){
 const lines=typeof input==='string'?visualLines({text:input}):visualLines(input),rows=[];let date='',run=[];
 const add=(detail,amount,flag,source,day=date)=>{detail=merchantText(norm(detail)).slice(0,200);if(!detail&&!amount)return;rows.push({date:day,detail,amount,flag,source:source.slice(0,400)});};
 const close=(a,b)=>!a.spatial||!b.spatial||Math.abs(a.y-b.y)<=Math.max(a.h,b.h)*2.45;
 // Never concatenate several merchant names before matching a number. Only a
 // single unambiguous neighbouring merchant/amount pair is eligible.
 const flush=()=>{
  if(!run.length)return;
  const alternating=run.length%2===0&&run.every((x,i)=>x.kind===(i%2===0?run[0].kind:run[0].kind==='merchant'?'amount':'merchant'))&&run.every((x,i)=>i%2===0||close(run[i-1],x));
  if(alternating){for(let i=0;i<run.length;i+=2){const a=run[i],b=run[i+1],m=a.kind==='merchant'?a:b,n=a.kind==='amount'?a:b;add(m.detail,n.amount,'別の行にあるため店舗と金額を確認',a.text+'\n'+b.text);}}
  else for(const r of run){if(r.kind==='merchant')add(r.detail,'','金額との対応が不明・要確認',r.text);else add('',r.amount,'店舗との対応が不明・要確認',r.text);}
  run=[];
 };
 for(const line of lines){
  const raw=line.text;let s=tidy(raw);
  if(!s||/^\d{1,2}:\d{2}$/.test(s))continue;
  if(ignore(s)||/^(?:[＊*xX•]{2,}|\d{12,})/.test(s)){flush();continue;}
  const d=dateInfo(s,year);
  if(d){flush();date=d.date;s=d.rest.replace(/^[（(]?[月火水木金土日](?:[)）]|曜)?(?:\s+|$)/,'').trim();if(!s||ignore(s))continue;}
  // With no date, retain rows as review candidates rather than guessing.
  const a=amountInfo(s);
  if(a?.negative){flush();continue;}
  if(a){
   const m=merchantText(a.rest),hasMerchant=!!m&&!ignore(m)&&/[\p{L}]/u.test(m);
   if(a.ambiguous){flush();add(hasMerchant?m:'','','金額の候補が複数・不明',raw);continue;}
   if(hasMerchant){flush();add(m,a.amount,date?'':'利用日を確認',raw);}
   else if(a.amount){run.push({...line,kind:'amount',amount:a.amount});}
  }else if(/[\p{L}]/u.test(s)){
   // Without the date, headers and unrelated navigation text are not merchants.
   if(date)run.push({...line,kind:'merchant',detail:s});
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
// Compare with entered expenses, even if posting dates differ slightly.
const dayNumber=s=>validDate(s)?Date.parse(s+'T00:00:00Z')/86400000:NaN;
function matchCandidates(r,records){
 if(!r.date||!r.amount||!r.payment)return [];
 const key=merchantKey(r.detail).replace(/[\p{P}\p{S}]/gu,''),day=dayNumber(r.date),n=Number(r.amount);
 return (records||[]).filter(x=>!x.deleted&&!x.deletedAt&&x.payment===r.payment).map(x=>{
  const other=merchantKey(x.detail).replace(/[\p{P}\p{S}]/gu,''),delta=Math.abs(dayNumber(x.date)-day);
  const sameMerchant=!!key&&!!other&&(key===other||(Math.min(key.length,other.length)>=4&&(key.includes(other)||other.includes(key))));
  const sameAmount=Number(x.amount)===n,netMatch=Number(x.discount)>0&&Number(x.amount)-Number(x.discount)===n;
  if(!Number.isFinite(delta)||!(sameAmount||netMatch)||!(delta===0||(delta<=2&&sameMerchant)))return null;
  return {record:x,score:(sameMerchant?4:0)+(sameAmount?2:0)+(delta===0?2:0),reason:sameMerchant&&sameAmount&&delta===0?'日付・店舗・金額一致':delta===0?'同日・同額など':'店舗・金額一致（日付±2日）'};
 }).filter(Boolean).sort((a,b)=>b.score-a.score);
}
const duplicate=(r,records)=>matchCandidates(r,records).length>0;
// ChatGPT Plus workflow: parse locally copied structured output, never invoke a paid API.
function parseChatRows(raw,db,defaults={}){
 let text=String(raw??'').trim();if(!text)throw Error('ChatGPTの読み取り結果を貼り付けてください。');
 if(text.length>300000)throw Error('貼り付けるデータが大きすぎます。250件以下に分けてください。');
 const fenced=/^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);if(fenced)text=fenced[1];
 let parsed;try{parsed=JSON.parse(text)}catch(_){throw Error('JSONの形式を確認してください。「ChatGPTへの依頼文をコピー」で作成した結果を、先頭から末尾まで貼り付けてください。');}
 const items=Array.isArray(parsed)?parsed:parsed?.rows;
 if(!Array.isArray(items)||!items.length||items.length>250)throw Error('読み取り結果は1〜250件にしてください。');
 const allowed=(arr,v)=>Array.isArray(arr)?arr.find(x=>norm(x)===norm(v)&&norm(v))||'':'';
 const txt=(v,max)=>typeof v==='string'?v.trim().slice(0,max):'';
 return items.map((item,i)=>{
  if(!item||typeof item!=='object'||Array.isArray(item))throw Error((i+1)+'件目の形式が正しくありません。');
  let date=txt(item.date,30).replaceAll('/','-'),m=/^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(date);if(m)date=m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');if(!validDate(date))date='';
  let amount=item.amount,rawAmount=norm(amount).replace(/^[¥￥]\s*/,'').replace(/\s*円$/,'');
  if(typeof amount==='string'&&/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(rawAmount))amount=Number(rawAmount.replaceAll(',',''));
  if(!Number.isSafeInteger(amount)||amount<=0||amount>999999999)amount='';
  let detail=txt(item.detail??item.merchant,200).replace(/[<>]/g,ch=>ch==='<'?'＜':'＞');
  // Unknown and negative amounts remain empty for review; never silently take absolute values.
  const auto=classify(detail,amount,db);
  const purpose=allowed(db.purposes,item.purpose)||auto.purpose, classification=allowed(db.classes,item.classification)||auto.classification;
  const payment=allowed(db.payments,item.payment)||allowed(db.payments,defaults.payment),who=allowed(db.who,item.who)||allowed(db.who,defaults.who);
  const incomplete=!date||!amount||!detail||item.uncertain!==false;
  const flag=[incomplete?'AIの読み取り内容を要確認':'',txt(item.note,120)].filter(Boolean).join(' ／ ');
  return {date,amount,detail,purpose,classification,payment,who,checked:false,flag,reason:'ChatGPTの読み取り結果・元画像を確認',source:[date,detail,amount?Number(amount).toLocaleString('ja-JP')+'円':'金額未確認'].filter(Boolean).join(' ｜ '),origin:'chatgpt'};
 });
}
function reconcileChatRows(ai,ocr){
 const used=new Set(),prior=ocr.filter(r=>r.origin==='ocr');
 const out=ai.map(r=>{
  const key=merchantKey(r.detail);
  const matches=prior.map((p,i)=>({p,i})).filter(({p,i})=>!used.has(i)&&r.date&&p.date===r.date&&r.amount&&Number(p.amount)===r.amount&&key&&merchantKey(p.detail)===key);
  if(matches.length===1){const {p,i}=matches[0];used.add(i);return {...r,reason:'ChatGPT・OCRの店舗／日付／金額が一致',source:r.source+'\nOCR：'+(p.source||p.detail)};}
  return {...r,flag:[r.flag,'OCRと対応を確認できません'].filter(Boolean).join(' ／ '),reason:'ChatGPT結果・元画像で照合'};
 });
 for(let i=0;i<prior.length;i++)if(!used.has(i)){const p=prior[i];out.push({...p,checked:false,flag:[p.flag,'OCRのみ・ChatGPTと一致しないため要確認'].filter(Boolean).join(' ／ ')});}
 return out;
}
window.kakeiboCardImport={parseStatement,visualLines,classify,duplicate,matchCandidates,validDate,parseChatRows,reconcileChatRows};
function mount(){
 const anchor=document.getElementById('editNotice');if(!anchor||document.getElementById('cardImageImport'))return;
 anchor.insertAdjacentHTML('afterend', '<details class="card collapsible" id="cardImageImport" style="margin:0 0 12px;background:#fff7f7"><summary style="font-weight:700;cursor:pointer">💳 カード明細（スクリーンショット）</summary><p class="sub">カードの利用明細画面を画像で選択し、支出をまとめて登録します。画像は端末内で読み取り、外部へ送信しません。</p><div class="grid" style="margin-bottom:8px"><div class="field"><label for="ciYear">年（画像に年がない場合）</label><input id="ciYear" type="number" min="1900" max="9999"></div><div class="field"><label for="ciPayment">支払い方法</label><select id="ciPayment"></select></div><div class="field"><label for="ciWho">誰用</label><select id="ciWho"></select></div></div><details id="ciPlus" style="margin:8px 0 14px;padding:12px;border:1px solid #e4d4d0;border-radius:12px;background:#fff"><summary style="font-weight:700;cursor:pointer">✨ ChatGPT読み取り結果を一括登録（追加料金なし）</summary><p class="sub">ChatGPTにカード明細やレシート画像を送信し、下の依頼文で整理したJSONをコピーして貼り付けてください。カード番号・口座番号などは画像で隠してください。アプリから有料APIを呼び出すことはありません。</p><button type="button" id="ciCopyPrompt" class="secondary" style="width:100%">ChatGPTへの依頼文をコピー</button><textarea id="ciPrompt" readonly aria-label="ChatGPTへの依頼文" hidden style="width:100%;min-height:100px;margin-top:8px"></textarea><div class="field" style="margin-top:10px"><label for="ciPlusText">ChatGPTの読み取り結果（JSON）</label><textarea id="ciPlusText" rows="5" style="width:100%" placeholder="ChatGPTの結果をここに貼り付け"></textarea></div><label style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="ciCompare" style="width:20px;height:20px">現在のOCR候補と照合（同じ画像の場合のみ）</label><button type="button" id="ciPlusImport" style="width:100%">貼り付けた明細を確認する</button><p id="ciPlusStatus" class="sub" role="status" aria-live="polite"></p></details><p class="sub" style="margin:8px 0">通常のOCR（端末内で処理・無料）</p><label for="ciFiles">スクリーンショット（1回5枚まで）</label><input type="file" id="ciFiles" accept="image/*" multiple style="margin:8px 0;max-width:100%"><button type="button" id="ciRead" class="secondary" style="width:100%">明細を読み取る</button><p id="ciStatus" class="sub" role="status" aria-live="polite"></p><div id="ciReview" hidden><p class="sub">選択した明細だけ保存します。画像上の同じ行で店舗と金額を対応付けます。入力済みの明細は自動選択します。不明点や重複候補は確認してから選択してください。返金・取消・合計行は登録しないでください。</p><button type="button" class="secondary" id="ciApply" style="width:100%">上の支払い方法・誰用を全候補に適用</button><p class="sub" id="ciMatchSummary" role="status"></p><div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0"><button type="button" class="secondary" id="ciSelectComplete">確認済みの正常候補をまとめて選択</button><button type="button" class="secondary" id="ciSelectNone">選択をすべて解除</button></div><div id="ciRows"></div><button type="button" class="secondary" id="ciManual" style="width:100%;margin:6px 0">＋ 明細を手入力で追加</button><button type="button" class="secondary" id="ciSelectBottom" style="width:100%;margin:6px 0">入力済みの明細をまとめて選択</button><p class="sub" id="ciSaveSummary" style="margin:8px 0"></p><button type="button" id="ciSave" style="width:100%">選択した明細を一括保存</button><p id="ciSaveStatus" role="status" aria-live="polite" style="font-weight:700;white-space:pre-wrap;margin:10px 0"></p><div id="ciConfirmPanel" hidden style="background:#f5eee6;border-radius:12px;padding:12px;margin:8px 0"><p id="ciConfirmText" style="white-space:pre-wrap"></p><div class="grid"><button type="button" class="secondary" id="ciCancelSave">戻る</button><button type="button" id="ciConfirmSave">登録する</button></div></div><details style="margin-top:8px"><summary class="sub">読み取った元の文字（確認用）</summary><pre id="ciRaw" style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px"></pre></details><button type="button" class="secondary" id="ciClear" style="width:100%;margin-top:8px">読み取り結果をクリア</button></div></details>');
 const root=document.getElementById('cardImageImport'),$=id=>root.querySelector('#'+id),db=()=>window.db||{};
 let rows=[],raw='',busy=false,pendingSignature='';
 const opts=(arr,value)=>'<option value="">選択してください</option>'+[...new Set(arr||[])].map(v=>'<option value="'+esc(v)+'"'+(v===value?' selected':'')+'>'+esc(v)+'</option>').join('');
 const selectors=()=>{for(const [id,k] of [['ciPayment','payments'],['ciWho','who']]){let v=$(id).value;$(id).innerHTML=opts(db()[k],v);}};
 $('ciYear').value=new Date().getFullYear();selectors();root.addEventListener('toggle',()=>{if(root.open)selectors()});
 function status(s){$('ciStatus').textContent=s;}
 function field(label,k,v,type='text',arr){return '<label style="display:block;font-size:13px;margin:5px 0">'+label+(arr?'<select data-k="'+k+'">'+opts(arr,v)+'</select>':'<input data-k="'+k+'" type="'+type+'" value="'+esc(v)+'"'+(type==='number'?' min="1" max="999999999" step="1"':'')+(k==='detail'?' maxlength="200"':'')+'>')+'</label>';}
 function missingFields(r,d=db()){
  const missing=[];
  if(!validDate(r.date))missing.push('利用日');
  if(!Number.isSafeInteger(r.amount)||r.amount<=0||r.amount>999999999)missing.push('金額');
  if(!String(r.detail||'').trim()||String(r.detail||'').length>200)missing.push('店舗・詳細');
  for(const [k,list,label] of [['purpose','purposes','用途'],['classification','classes','分類'],['payment','payments','支払い方法'],['who','who','誰用']])if(!d[list]?.includes(r[k]))missing.push(label);
  return missing;
 }
 function eligible(r,i,d=db()){return !missingFields(r,d).length&&!r.flag&&!duplicate(r,d.records)&&!rows.some((q,j)=>i!==j&&q.date===r.date&&Number(q.amount)===r.amount&&q.payment===r.payment);}
 function saveStatus(message,error=false){$('ciSaveStatus').textContent=message;$('ciSaveStatus').style.color=error?'#a62d30':'#32664a';}
 function closeConfirm(){pendingSignature='';$('ciConfirmPanel').hidden=true;}
 function warnings(){closeConfirm();const d=db(),records=d.records||[];let n=0,matched=0,incomplete=0,selectedIncomplete=0;rows.forEach((r,i)=>{
 const matches=matchCandidates(r,records),batch=rows.some((q,j)=>j!==i&&q.checked&&q.date===r.date&&q.payment&&q.payment===r.payment&&Number(q.amount)===Number(r.amount)&&r.amount);
 const missing=missingFields(r,d);if(missing.length){incomplete++;if(r.checked)selectedIncomplete++;}const el=$('ciRows').querySelector('[data-warn="'+i+'"]');if(el){el.style.color=missing.length?'#a62d30':'#9a4d32';el.textContent=[missing.length?'未入力・要修正：'+missing.join('、'):'',r.flag,r.reason,matches.length?'⚠ 登録済みの支出と照合：'+matches.length+'件の候補':batch?'⚠ 画像内の重複候補':''].filter(Boolean).join(' ／ ');}
 const matchEl=$('ciRows').querySelector('[data-match="'+i+'"]');if(matchEl){matchEl.hidden=!matches.length;matchEl.textContent=matches.slice(0,3).map(m=>{const x=m.record;return m.reason+'：'+x.date+' '+(x.detail||'店舗未入力')+' ¥'+Number(x.amount).toLocaleString('ja-JP')+' ／ '+(x.who||'');}).join('\n')+(matches.length>3?'\nほか '+(matches.length-3)+'件':'');}
 const btn=$('ciRows').querySelector('[data-matched="'+i+'"]');if(btn)btn.hidden=!matches.length;
 if(matches.length)matched++;if(r.checked)n++;
 });$('ciMatchSummary').textContent='読み取り '+rows.length+'件 ／ 登録済み候補 '+matched+'件 ／ 保存選択 '+n+'件';$('ciSave').textContent='選択した '+n+' 件を一括保存';$('ciSave').disabled=busy;$('ciSaveSummary').textContent='選択 '+n+'件 ／ 未入力・要修正 '+incomplete+'件'+(selectedIncomplete?'（選択中 '+selectedIncomplete+'件）':'')+(n?'':' — 保存する明細を選択してください。');
 }
 function render(){const d=db();$('ciRows').innerHTML=rows.map((r,i)=>'<div class="card" data-i="'+i+'" style="margin:8px 0;padding:12px;background:#fff"><label style="display:flex;align-items:center;gap:8px;font-weight:700"><input type="checkbox" data-k="checked" '+(r.checked?'checked':'')+' style="width:20px;height:20px">登録する明細 '+(i+1)+'</label><div class="grid">'+field('利用日','date',r.date,'date')+field('金額（円）','amount',r.amount,'number')+'</div>'+field('店舗・詳細','detail',r.detail)+'<div class="grid">'+field('用途','purpose',r.purpose,'text',d.purposes)+field('分類','classification',r.classification,'text',d.classes)+field('支払い方法','payment',r.payment,'text',d.payments)+field('誰用','who',r.who,'text',d.who)+'</div>'+(r.source?'<p class="sub" style="white-space:pre-wrap;overflow-wrap:anywhere;margin:6px 0">元の行：'+esc(r.source)+'</p>':'')+'<p class="sub" data-warn="'+i+'" style="color:#9a4d32"></p><div class="sub" data-match="'+i+'" hidden style="padding:8px;background:#f5eee6;white-space:pre-wrap;border-radius:8px"></div><button type="button" class="secondary" data-matched="'+i+'" hidden style="margin:5px 0">登録済みとして除外</button><button type="button" class="secondary" data-remove="'+i+'">候補から除外</button></div>').join('');$('ciRaw').textContent=raw;warnings();}
 $('ciRows').addEventListener('input',e=>{const t=e.target,r=rows[Number(t.closest('[data-i]')?.dataset.i)],k=t.dataset.k;if(!r||!k)return;saveStatus('');r[k]=k==='checked'?t.checked:k==='amount'?(t.value===''?'':Number(t.value)):t.value;if(k!=='checked'&&duplicate(r,db().records)){r.checked=false;t.closest('[data-i]').querySelector('[data-k="checked"]').checked=false;}warnings();});
 $('ciRows').addEventListener('click',e=>{const t=e.target.closest('[data-remove],[data-matched]');if(t){rows.splice(Number(t.dataset.remove??t.dataset.matched),1);render();}});
 $('ciApply').onclick=()=>{rows.forEach(r=>{if($('ciPayment').value)r.payment=$('ciPayment').value;if($('ciWho').value)r.who=$('ciWho').value;if(duplicate(r,db().records))r.checked=false;});render();};
 $('ciManual').onclick=()=>{if(rows.length>=250)return status('候補は250件までです。');rows.push({date:'',amount:'',detail:'',purpose:'',classification:'',payment:$('ciPayment').value,who:$('ciWho').value,checked:true});render();};
 $('ciClear').onclick=()=>{if(busy)return;rows=[];raw='';render();saveStatus('');$('ciReview').hidden=true;status('読み取り結果を消去しました。');};
 function plusStatus(s){$('ciPlusStatus').textContent=s;}
 function promptText(){
  const d=db(),yr=$('ciYear').value;
  return '添付されたカード利用明細・レシートの画像を家計簿用に読み取ってください。画像を目で確認し、同一取引行の利用日・店舗・実際の税込支払額（円）を対応付け、画面の順に全件出してください。レシートは購入日、店舗、支払合計を1件にしてください。カードの請求総額・残高・ポイント・取消・返金は除外し、読めない情報はnull、少しでも不明ならuncertainをtrueとしてください。年が写っていない場合に限り'+yr+'年を使い、月日を推測しないこと。用途は '+(d.purposes||[]).join('／')+'、分類は '+(d.classes||[]).join('／')+' から適切なものを選び、不明ならnull。個人情報やカード番号は出力しないでください。次の形のJSONだけを1つのコードブロックに出力してください。金額は数値、日付はYYYY-MM-DD。例は形式であり実データではありません：\n'+JSON.stringify({version:1,rows:[{date:'YYYY-MM-DD',detail:'店舗名',amount:1234,purpose:'用途',classification:'分類',uncertain:false,note:''}]},null,2);
 }
 $('ciCopyPrompt').onclick=async()=>{
  const prompt=promptText();$('ciPrompt').hidden=false;$('ciPrompt').value=prompt;
  try{await navigator.clipboard.writeText(prompt);plusStatus('依頼文をコピーしました。ChatGPTに画像と一緒に貼り付けてください。');}
  catch(e){$('ciPrompt').focus();$('ciPrompt').select();plusStatus('依頼文を表示しました。手動でコピーしてください。');}
 };
 $('ciPlusImport').onclick=()=>{
  if(busy)return plusStatus('通常OCRの処理が終わってから取り込んでください。');
  if(!$('ciPayment').value||!$('ciWho').value)return plusStatus('上の支払い方法と誰用を選んでください。');
  let next;try{next=parseChatRows($('ciPlusText').value,db(),{payment:$('ciPayment').value,who:$('ciWho').value});}catch(e){return plusStatus(e.message);}
  const count=next.length,compare=$('ciCompare').checked;
  if(compare){
   const ocr=rows.filter(r=>r.origin==='ocr');if(!ocr.length)return plusStatus('比較するOCR候補がありません。チェックを外すか、同じ画像を通常OCRで読み取ってください。');
   next=reconcileChatRows(next,ocr);
   // Keep unrelated (non-OCR) candidates; the user explicitly selected comparison.
   const rest=rows.filter(r=>r.origin!=='ocr');if(rest.length+next.length>250)return plusStatus('候補が250件を超えます。先に不要な候補を除外してください。');
   if(!confirm('同じ画像のOCR候補をChatGPT結果と照合して、新しい確認候補に置き換えます。保存済み支出は変更しません。よろしいですか？'))return;
   rows=[...rest,...next];
  }else{
   if(rows.length+next.length>250)return plusStatus('候補が250件を超えます。先に不要な候補を除外してください。');
   if(rows.length&&!confirm('現在の未保存候補にChatGPT結果を追加しますか？'))return;
   rows.push(...next);
  }
  next.forEach(r=>{r.checked=eligible(r,rows.indexOf(r));});$('ciPlusText').value='';$('ciReview').hidden=false;render();saveStatus('元画像と照合し、未入力の項目を補ってから保存してください。');plusStatus(count+'件を読み込みました。入力済みの正常候補は自動選択しました。元画像と照合してください。');status('ChatGPT結果を取り込みました。まだ保存していません。');$('ciReview').scrollIntoView({block:'start',behavior:'smooth'});
 };
 const selectComplete=()=>{
  if(busy)return;const d=db();rows.forEach((r,i)=>{r.checked=eligible(r,i,d);});render();const n=rows.filter(r=>r.checked).length;saveStatus(n?n+'件を選択しました。元画像と照合して保存してください。':'自動選択できる明細がありません。赤字の未入力項目を補い、登録する明細にチェックしてください。',!n);
 };
 $('ciSelectComplete').onclick=selectComplete;$('ciSelectBottom').onclick=selectComplete;
 $('ciSelectNone').onclick=()=>{if(!busy){rows.forEach(r=>r.checked=false);render();}};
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
 try{status((i+1)+'/'+files.length+'枚目を読み取り中…');const canvas=await prepareReceiptPhoto(files[i]);const result=await worker.recognize(canvas);const text=result.data.text||'';raw=(raw+'\n--- 画像 '+(i+1)+' ---\n'+text).slice(0,100000);for(const c of parseStatement(result.data,year)){if(rows.length>=250)break;const r={...c,...classify(c.detail,c.amount,db()),origin:'ocr',payment:$('ciPayment').value,who:$('ciWho').value};r.checked=!!(r.date&&r.amount&&r.detail&&!r.flag&&!duplicate(r,db().records)&&!rows.some(q=>q.date===r.date&&q.amount===r.amount&&q.payment===r.payment));rows.push(r);added++;}}
 catch(e){failed++;}
 }
 status(added+'件の候補を読み取りました。'+(failed?failed+'枚は読み取れませんでした。':'')+' 内容を確認してください。'+(!added?' 下の元の文字を確認し、手入力もできます。':''));
 }catch(e){status('文字読み取りを開始できませんでした。通信環境や画像形式を確認し、もう一度試してください。');}
 finally{if(worker)try{await worker.terminate();}catch(e){}busy=false;$('ciRead').disabled=false;$('ciClear').disabled=false;$('ciFiles').value='';$('ciReview').hidden=false;render();}
 };
 function validateSelected(){
  const selected=rows.filter(r=>r.checked),d=db();
  if(!selected.length){saveStatus('保存する明細が選択されていません。「登録する明細」のチェックを入れるか、上の「入力済みの明細をまとめて選択」を押してください。',true);return null;}
  const invalid=selected.find(r=>missingFields(r,d).length);
  if(invalid){const i=rows.indexOf(invalid);saveStatus('明細 '+(i+1)+' の未入力・要修正：'+missingFields(invalid,d).join('、')+'。入力後にもう一度保存してください。',true);const row=$('ciRows').querySelector('[data-i="'+i+'"]');if(row){row.style.outline='2px solid #a62d30';row.scrollIntoView({block:'center',behavior:'smooth'});}return null;}
  return selected;
 }
 function requestSave(){
  if(busy)return;closeConfirm();const selected=validateSelected();if(!selected)return;
  const duplicates=selected.filter((r,i)=>duplicate(r,db().records)||selected.some((q,j)=>i!==j&&q.date===r.date&&q.amount===r.amount&&q.payment===r.payment)).length;
  const total=selected.reduce((n,r)=>n+r.amount,0);
  pendingSignature=JSON.stringify(selected);
  $('ciConfirmText').textContent=(duplicates?'⚠ 重複の可能性がある明細が '+duplicates+' 件あります。\n':'')+selected.length+'件・合計 ¥'+total.toLocaleString('ja-JP')+' を支出に登録しますか？';
  saveStatus('登録内容を確認し、「登録する」を押してください。');
  $('ciConfirmPanel').hidden=false;$('ciConfirmPanel').scrollIntoView({block:'nearest',behavior:'smooth'});
 }
 $('ciSave').onclick=requestSave;
 $('ciCancelSave').onclick=()=>{closeConfirm();saveStatus('保存を取り消しました。明細は未保存のままです。');};
 $('ciConfirmSave').onclick=()=>{
  if(busy||!pendingSignature)return;
  const selected=validateSelected();if(!selected){closeConfirm();return;}
  if(JSON.stringify(selected)!==pendingSignature)return requestSave();
  closeConfirm();busy=true;$('ciSave').disabled=true;
  try{
   if(typeof window.kakeiboImportCardRows!=='function')throw Error('保存機能が読み込まれていません。入力内容を控えてから、ページを再読み込みしてください。');
   const n=window.kakeiboImportCardRows(selected);rows=rows.filter(r=>!r.checked);if(!rows.length)raw='';render();
   const message=n+'件を端末に保存しました。'+(rows.length?' 残り '+rows.length+'件は未保存です。':'')+' シート同期の状態は設定画面から確認できます。';status(message);saveStatus(message);
  }catch(e){const message=e.message||'保存に失敗しました。';status(message);saveStatus(message,true);}
  finally{busy=false;warnings();}
 };

}
if(typeof document!=='undefined'&&document.getElementById)mount();
})();