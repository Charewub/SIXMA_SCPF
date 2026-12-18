import {initializeApp} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {getAuth,onAuthStateChanged,GoogleAuthProvider,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {getFirestore,collection,query,orderBy,documentId,limit,startAfter,getDocsFromServer,getDocFromServer,doc,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import {isAdmin,escapeHTML as esc} from './core.mjs?v=3';
import {setProfile} from '../profile.js?v=2';
import {AXES,ROLES,calculate,calibration} from './success-core.mjs?v=2';
import {VERSION,activePosition,correctionPlan} from './success-correction.mjs?v=3';
const $=id=>document.getElementById(id),auth=getAuth(initializeApp(window.SIXMA_FIREBASE_CONFIG)),db=getFirestore();
let all=[],bank=[],masterPositions=[],editing=null,editSaving=false,selection=new Set(),result=null,report=null,adjusted=null,epoch=0,busy=false,job=0,mode="level";
const colors=['#2275bd','#8c59b6','#d58b00','#279d85'];
const msg=t=>$('message').textContent=t;
const error=e=>{const t=e.code==='permission-denied'?'ไม่มีสิทธิ์เข้าถึงข้อมูล กรุณาตรวจ Firestore Rules ชุด Admin / Success Profile':e.message||String(e);msg(t);$('calc-message').textContent=t;};
const iconPaths={home:'m3 10 9-7 9 7v11h-6v-7H9v7H3z',list:'M6 3h12v18H6zM9 8h6M9 12h6M9 16h6',hex:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',chart:'M4 21V11h4v10M10 21V3h4v18M16 21V7h4v14'};
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="'+iconPaths[el.dataset.icon]+'"/></svg>');
$('weights').innerHTML=ROLES.map((r,i)=>'<label class="weight"><b>'+r+'</b><input type="number" min="0" max="100" step="any" value="'+[40,20,20,20][i]+'" aria-label="น้ำหนัก '+r+'">%</label>').join('');
const weightInputs=()=>[...$('weights').querySelectorAll('input')];
function invalidate(){job++;mode="level";$('chart-mode').hidden=true;$('calc-message').textContent="";result=null;report=null;adjusted=null;$('chart').innerHTML='<p>เลือกข้อมูลและกำหนดเกณฑ์เพื่อคำนวณผล</p>';$('legend').replaceChildren();$('score-table').replaceChildren();$('adjustments').replaceChildren();$('result-status').textContent='ยังไม่คำนวณ';for(const id of ['save','export','apply'])$(id).disabled=true;}
async function pages(name,ticket){let rows=[],cursor;do{const clauses=[orderBy(documentId()),limit(200)];if(cursor)clauses.push(startAfter(cursor));const snap=await getDocsFromServer(query(collection(db,name),...clauses));if(ticket!==epoch)throw Error('บัญชีเปลี่ยนระหว่างโหลด');rows.push(...snap.docs.map(d=>({...d.data(),id:d.id})));cursor=snap.size===200?snap.docs.at(-1):null;}while(cursor);return rows;}
function rows(){return all.filter(a=>a.position_id===$('position').value&&a.questionnaire_version===$('version').value);}
function table(){const list=rows();$('people').innerHTML=list.map(a=>'<tr><td><input type="checkbox" data-id="'+esc(a.id)+'" '+(selection.has(a.id)?'checked ':'')+(a.status!=='Completed'||!ROLES.includes(a.relationship)?'disabled':'')+' aria-label="เลือก '+esc(a.created_by_name||a.created_by_email||a.created_by)+'"></td><td><b>'+esc(a.created_by_name||a.created_by_email||a.created_by)+'</b><small>'+esc(a.created_by_email||'')+'</small></td><td>'+esc(a.relationship||'ไม่ระบุ')+'</td><td><span class="pill '+(a.status==='Completed'?'':'draft')+'">'+esc(a.status)+'</span><small>รายการรอบ '+esc(a.round_no)+'</small></td><td class="edit-column"><button class="edit-button" type="button" data-edit="'+esc(a.id)+'" '+(a.questionnaire_version!==VERSION?'disabled':'')+' aria-label="แก้ไข '+esc(a.created_by_name||a.created_by_email||a.created_by)+'" title="แก้ไข Role / Target Position"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 5 5-12 12-6 1 1-6Z"/><path d="m13 6 5 5"/></svg></button></td></tr>').join('')||'<tr><td colspan="5">ไม่พบรายการ</td></tr>';$('count').textContent='เลือกแล้ว '+selection.size+' จาก '+list.length;const eligible=list.filter(a=>a.status==='Completed'&&ROLES.includes(a.relationship));$('all').checked=eligible.length>0&&selection.size===eligible.length;$('all').indeterminate=selection.size>0&&selection.size<eligible.length;}
function refreshPositionFilter(){
 const old=$('position').value;
 const positions=new Map(all.map(x=>[x.position_id,x.position_title_snapshot||x.position_id]));
 for(const p of masterPositions)if(activePosition(p)&&p.position_id===p.id)positions.set(p.id,p.position_title);
 $('position').innerHTML=[...positions].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,n])=>'<option value="'+esc(id)+'">'+esc(n)+'</option>').join('');
 if(positions.has(old))$('position').value=old;
}
function correctionNote(){
 if(!editing)return;
 const moved=$('correction-position').value!==editing.position_id;
 $('correction-warning').textContent=moved?'รายการจะย้ายไปตำแหน่งใหม่และได้รับเลขรอบใหม่ของตำแหน่งนั้น โดยคำตอบและสถานะเดิมไม่เปลี่ยน':'แก้เฉพาะ Role โดยคงตำแหน่ง เลขรอบ คำตอบ และสถานะเดิม';
 $('correction-confirm').checked=false;
}
function openCorrection(id){
 if(busy||editSaving||!isAdmin(auth.currentUser))return;
 const a=all.find(x=>x.id===id);if(!a||a.questionnaire_version!==VERSION)return;
 editing={...a};
 $('correction-person').textContent=(a.created_by_name||a.created_by_email||a.created_by)+' · '+(a.position_title_snapshot||a.position_id)+' · รอบ '+a.round_no;
 $('correction-role').innerHTML='<option value="">เลือก Role</option>'+ROLES.map(r=>'<option>'+esc(r)+'</option>').join('');
 $('correction-role').value=ROLES.includes(a.relationship)?a.relationship:'';
 const opts=new Map(masterPositions.filter(p=>activePosition(p)&&p.id===p.position_id).map(p=>[p.id,p.position_title]));
 if(!opts.has(a.position_id))opts.set(a.position_id,a.position_title_snapshot||a.position_id);
 $('correction-position').innerHTML=[...opts].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,n])=>'<option value="'+esc(id)+'">'+esc(n)+'</option>').join('');
 $('correction-position').value=a.position_id;
 $('correction-reason').value='';$('correction-error').textContent='';correctionNote();
 $('correction-dialog').showModal();
}
$('people').onclick=e=>{const b=e.target.closest('[data-edit]');if(b)openCorrection(b.dataset.edit);};
$('correction-position').onchange=correctionNote;$('correction-role').onchange=correctionNote;
function closeCorrection(){if(!editSaving){$('correction-dialog').close();editing=null;}}
$('correction-close').onclick=closeCorrection;$('correction-cancel').onclick=closeCorrection;
$('correction-dialog').addEventListener('cancel',e=>{if(editSaving)e.preventDefault();else editing=null;});
$('correction-form').onsubmit=async e=>{
 e.preventDefault();if(!editing||busy||editSaving||!isAdmin(auth.currentUser)||!$('correction-confirm').checked)return;
 const target=editing,id=target.id,positionId=$('correction-position').value,role=$('correction-role').value,reason=$('correction-reason').value;
 const t=epoch,user=auth.currentUser,eventId=crypto.randomUUID(),at=new Date().toISOString();
 editSaving=true;busy=true;for(const el of $('correction-form').elements)el.disabled=true;$('correction-close').disabled=true;
 $('correction-error').textContent='กำลังบันทึก…';
 try{
  const ar=doc(db,'ASSESSMENTS',id),rr=doc(db,'RESPONSES',id),pr=doc(db,'POSITIONS',positionId),er=doc(db,'SIXMA_ADMIN_CORRECTIONS',eventId);
  const out=await runTransaction(db,async tx=>{
   if(t!==epoch||auth.currentUser?.uid!==user.uid)throw Error('บัญชีเปลี่ยนระหว่างบันทึก');
   const [as,rs]=await Promise.all([tx.get(ar),tx.get(rr)]);
   if(!as.exists()||!rs.exists())throw Error('ไม่พบ Assessment หรือ Response');
   const a=as.data(),r=rs.data();
   const ps=positionId!==a.position_id?await tx.get(pr):null;
   const plan=correctionPlan({id,a,r,p:ps?.exists()?ps.data():null,role,positionId,reason,expectedRevision:target.revision,eventId,actor:user.uid,at});
   if(auth.currentUser?.uid!==user.uid||t!==epoch)throw Error('บัญชีเปลี่ยนระหว่างบันทึก');
   tx.update(ar,plan.assessmentPatch);tx.update(rr,plan.responsePatch);
   if(plan.positionPatch)tx.update(pr,plan.positionPatch);
   tx.set(er,{...plan.audit,created_at:serverTimestamp()});
   return {...a,...plan.assessmentPatch,id};
  });
  if(t!==epoch)return;
  all=all.map(a=>a.id===id?out:a);if(out.position_id!==target.position_id)selection.delete(id);
  invalidate();refreshPositionFilter();table();$('correction-dialog').close();editing=null;
  const notice=out.position_id!==target.position_id?'ย้ายรายการไป '+out.position_title_snapshot+' สำเร็จ · เลือกตำแหน่งใหม่เพื่อคำนวณ':'แก้ไข Role สำเร็จ · กรุณาคำนวณผลใหม่';
  msg(notice);$('calc-message').textContent=notice;
 }catch(e){if(t===epoch)$('correction-error').textContent=e.code==='permission-denied'?'ไม่มีสิทธิ์แก้ไข กรุณา Publish Firestore Rules V3 แล้วลองใหม่':e.message||String(e);}
 finally{if(t===epoch){editSaving=false;busy=false;for(const el of $('correction-form').elements)el.disabled=false;$('correction-close').disabled=false;}}
};
function setLevels(){const levels=[...new Set(bank.filter(p=>p.questionnaire_version===$('version').value).flatMap(p=>[p.a_level,p.b_level]))].filter(Boolean).sort();$('levels').innerHTML=levels.map(l=>'<label>'+esc(l)+'<input type="number" step="any" data-level="'+esc(l)+'" placeholder="คะแนน" value="'+( {RLT:1,RLP:3,ULP:5}[l]??'')+'"></label>').join('');$('confirmed').checked=false;}
function changePosition(){const versions=[...new Set(all.filter(a=>a.position_id===$('position').value).map(a=>a.questionnaire_version))];$('version').innerHTML=versions.map(v=>'<option>'+esc(v)+'</option>').join('');selection.clear();invalidate();setLevels();table();}
async function load(){if(busy||editSaving||!isAdmin(auth.currentUser))return;const t=epoch;busy=true;invalidate();$('refresh').disabled=true;msg('กำลังโหลดรายการและชุดข้อสอบ…');try{const [a,b,p]=await Promise.all([pages('ASSESSMENTS',t),pages('PAIR_MASTER',t),pages('POSITIONS',t)]);if(t!==epoch)return;all=a;bank=b;masterPositions=p;refreshPositionFilter();changePosition();msg('');}catch(e){if(t===epoch)error(e);}finally{if(t===epoch){busy=false;$('refresh').disabled=false;}}}
$('position').onchange=changePosition;$('version').onchange=()=>{selection.clear();invalidate();setLevels();table();};$('people').onchange=e=>{if(!e.target.dataset.id)return;const id=e.target.dataset.id;if(e.target.checked)selection.add(id);else selection.delete(id);invalidate();table();};$('all').onchange=()=>{selection.clear();if($('all').checked)rows().filter(a=>a.status==='Completed'&&ROLES.includes(a.relationship)).forEach(a=>selection.add(a.id));invalidate();table();};
function total(){const n=weightInputs().reduce((s,x)=>s+Number(x.value),0);$('total').textContent='รวม '+n+'%';}
$('weights').oninput=()=>{invalidate();total();};total();document.querySelector('.settings').oninput=()=>{invalidate();};$('period').oninput=()=>{if(report)report.period=$('period').value.trim()||'ยังไม่ระบุ';};
function config(){const levels={};for(const i of $('levels').querySelectorAll('input')){if(i.value==='')throw Error('กรอกคะแนน Level ให้ครบ');levels[i.dataset.level]=Number(i.value);}if(!$('criteria').value.trim()||$('min').value===''||$('max').value==='')throw Error('กรอกเวอร์ชันเกณฑ์และช่วงคะแนน');return {min:Number($('min').value),max:Number($('max').value),levels,confirmed:$('confirmed').checked,version:$('criteria').value.trim()};}
function polygon(values,cfg){return values.map((v,i)=>{const a=(i*60-90)*Math.PI/180,r=155*(v-cfg.min)/(cfg.max-cfg.min);return (330+Math.cos(a)*r)+','+(215+Math.sin(a)*r);}).join(' ');}
function draw(){if(!result||!report)return;
const hasPriority=Array.isArray(result.priority),priority=mode==='priority'&&hasPriority;
$('chart-mode').hidden=!hasPriority;
$('level-mode').setAttribute('aria-pressed',String(!priority));$('priority-mode').setAttribute('aria-pressed',String(priority));
const cfg=priority?{min:0,max:100}:report.config;let svg='<svg viewBox="0 0 660 445" role="img" aria-label="กราฟเรดาร์ SIXMA หกด้าน">';for(let k=1;k<=5;k++)svg+='<polygon points="'+polygon(AXES.map(()=>cfg.min+(cfg.max-cfg.min)*k/5),cfg)+'" fill="none" stroke="#cbd3df"/>';AXES.forEach((c,i)=>{const a=(i*60-90)*Math.PI/180,x=330+Math.cos(a)*155,y=215+Math.sin(a)*155,tx=330+Math.cos(a)*199,ty=215+Math.sin(a)*194;const words=c.split(' ');svg+='<path d="M330 215L'+x+' '+y+'" stroke="#cbd3df"/><text x="'+tx+'" y="'+ty+'" text-anchor="middle" font-size="15" fill="#102b50" font-weight="600"><tspan x="'+tx+'">'+esc(words[0])+'</tspan><tspan x="'+tx+'" dy="19">'+esc(words.slice(1).join(' '))+'</tspan></text>';});
const line=(scores,color,fill,dash='')=>'<polygon points="'+polygon(scores,cfg)+'" fill="'+fill+'" stroke="'+color+'" stroke-width="2.5" stroke-dasharray="'+dash+'"/>';
svg+=line(priority?result.priority:result.scores,'#ed0025','#ed002520');ROLES.forEach((r,i)=>{if($('legend').querySelector('[data-role="'+i+'"]')?.checked&&(priority?result.priorityByRole:result.byRole)[r])svg+=line((priority?result.priorityByRole:result.byRole)[r],colors[i],'none');});if(adjusted&&!priority)svg+=line(adjusted,'#102b50','none','6 4');svg+='<text x="330" y="440" text-anchor="middle" font-size="12" fill="#718096">'+(priority?'Priority · % การเลือก':'Expected Level · ช่วงคะแนน')+' '+cfg.min+'–'+cfg.max+'</text></svg>';$('chart').innerHTML=svg;
$('score-table').innerHTML='<table><thead><tr><th>Competency</th><th>Expected Level</th><th>หลัง Calibration</th>'+(hasPriority?'<th>Priority</th><th>Type 03</th>':'')+'</tr></thead><tbody>'+AXES.map((c,i)=>'<tr><td>'+c+'</td><td>'+result.scores[i].toFixed(2)+'</td><td>'+(adjusted?adjusted[i].toFixed(2):'—')+'</td>'+(hasPriority?'<td>'+result.priority[i].toFixed(1)+'%</td><td>'+result.mixed[i].toFixed(1)+'%</td>':'')+'</tr>').join('')+'</tbody></table>'+(hasPriority?'<p class="hint">Expected Level: 3 คู่ต่อด้าน · Priority: 12 โอกาสต่อด้าน · Type 03: 6 โอกาสต่อด้าน (ใช้ประกอบ ไม่รวมคะแนนหลัก)</p>':'');}
$('level-mode').onclick=()=>{mode='level';draw();};
$('priority-mode').onclick=()=>{mode='priority';draw();};

$('calculate').onclick=async()=>{if(busy||!isAdmin(auth.currentUser))return;invalidate();const t=epoch,j=job;try{const cfg=config(),weights=Object.fromEntries(ROLES.map((r,i)=>[r,Number(weightInputs()[i].value)]));const ids=[...selection];if(!ids.length)throw Error('เลือกรายการก่อนคำนวณ');busy=true;$('calculate').disabled=true;msg('กำลังตรวจคำตอบล่าสุดและคำนวณ…');$('calc-message').textContent='กำลังคำนวณ…';const records=[];for(const id of ids){const [a,r]=await Promise.all([getDocFromServer(doc(db,'ASSESSMENTS',id)),getDocFromServer(doc(db,'RESPONSES',id))]);if(t!==epoch||j!==job)return;if(!a.exists()||!r.exists())throw Error('ไม่พบรายการหรือคำตอบ '+id);const current=a.data(),listed=all.find(x=>x.id===id);if(!listed||current.revision!==listed.revision||current.position_id!==$('position').value||current.questionnaire_version!==$('version').value||current.relationship!==listed.relationship)throw Error('รายการมีการเปลี่ยนแปลง กรุณาโหลดใหม่ก่อนคำนวณ');records.push({id,assessment:current,response:r.data()});}
const out=calculate(records,bank,cfg,weights);if(t!==epoch||j!==job)return;result=out;report={report_id:crypto.randomUUID(),title:records[0].assessment.position_title_snapshot||records[0].assessment.position_id,period:$('period').value.trim()||'ยังไม่ระบุ',position_id:records[0].assessment.position_id,questionnaire_version:records[0].assessment.questionnaire_version,config:cfg,weights,result:out,sources:records,pair_snapshot:bank.filter(p=>p.questionnaire_version===records[0].assessment.questionnaire_version),calibration:null,created_by:auth.currentUser.uid,created_by_email:auth.currentUser.email,created_at:new Date().toISOString()};
$('legend').innerHTML='<b style="color:#ed0025">━ ผลรวมถ่วงน้ำหนัก</b>'+ROLES.map((r,i)=>'<label style="color:'+colors[i]+'"><input type="checkbox" data-role="'+i+'" '+(!out.byRole[r]?'disabled':'')+'>'+r+'</label>').join('')+'<span>┄ หลัง Calibration</span>';$('adjustments').innerHTML=AXES.map((c,i)=>'<label class="adjust">'+c+'<input type="number" step="any" placeholder="'+out.scores[i].toFixed(2)+'" aria-label="Calibration '+c+'"></label>').join('');$('reason').value='';draw();$('result-status').textContent='คำนวณแล้ว · ยังไม่บันทึก';for(const id of ['save','export','apply'])$(id).disabled=false;msg('');$('calc-message').textContent='คำนวณสำเร็จ';}catch(e){error(e);}finally{if(t===epoch){busy=false;$('calculate').disabled=false;}}};
$('legend').onchange=draw;
function dirtyCalibration(){if(!report)return;report.calibration=null;adjusted=null;draw();$('save').disabled=true;$('export').disabled=true;$('result-status').textContent='กรุณากดปรับและเปรียบเทียบผล';}
$('adjustments').oninput=dirtyCalibration;$('reason').oninput=dirtyCalibration;
$('apply').onclick=()=>{try{if(!report)return;adjusted=calibration(result.scores,[...$('adjustments').querySelectorAll('input')].map(i=>i.value),$('reason').value,report.config.min,report.config.max);report.calibration={scores:adjusted,reason:$('reason').value.trim(),by:auth.currentUser.uid,at:new Date().toISOString()};mode='level';draw();$('save').disabled=false;$('export').disabled=false;$('result-status').textContent='ทบทวนแล้ว · ยังไม่บันทึก';msg('');}catch(e){error(e);}};
function download(r){const u=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='SIXMA-Success-Profile-'+r.report_id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
$('export').onclick=()=>{if(report&&isAdmin(auth.currentUser))download(report);};
$('save').onclick=async()=>{if(!report||!isAdmin(auth.currentUser)||busy)return;const t=epoch,j=job;busy=true;$('save').disabled=true;try{if(!$('period').value.trim())throw Error('กรุณากรอกชื่อรอบรายงานก่อนบันทึก');const snapshot=structuredClone(report);snapshot.period=$('period').value.trim();snapshot.report_id=crypto.randomUUID();if(new TextEncoder().encode(JSON.stringify(snapshot)).length>850000)throw Error('รายงานมีขนาดใหญ่เกินไป กรุณาลดจำนวนรายการ');await runTransaction(db,async tx=>{const checks=await Promise.all(snapshot.sources.map(s=>tx.get(doc(db,'ASSESSMENTS',s.id))));if(t!==epoch||j!==job||!isAdmin(auth.currentUser))throw Error('ข้อมูลหรือบัญชีเปลี่ยนระหว่างบันทึก');if(checks.some((d,i)=>!d.exists()||d.data().revision!==snapshot.sources[i].assessment.revision||d.data().position_id!==snapshot.sources[i].assessment.position_id||d.data().relationship!==snapshot.sources[i].assessment.relationship))throw Error('ผู้ประเมินมีการแก้ไขข้อมูลหลังคำนวณ กรุณาโหลดและคำนวณใหม่');tx.set(doc(db,'SUCCESS_PROFILE_REPORTS',snapshot.report_id),snapshot);});if(t===epoch&&j===job){report=snapshot;$('result-status').textContent='บันทึกแล้ว';msg('บันทึกรายงานสำเร็จ');}}catch(e){if(t===epoch)error(e);}finally{if(t===epoch){busy=false;if(report)$('save').disabled=false;}}};
$('reports').onclick=async()=>{if(!isAdmin(auth.currentUser))return;const t=epoch;$('saved-dialog').showModal();$('saved-list').textContent='กำลังโหลด…';try{const list=await pages('SUCCESS_PROFILE_REPORTS',t);if(t!==epoch)return;list.sort((a,b)=>b.created_at.localeCompare(a.created_at));$('saved-list').innerHTML=list.map((r,i)=>'<div class="saved"><div><b>'+esc(r.title)+'</b><small>'+esc(r.period+' · '+r.created_at)+' · '+(r.result?.individuals?.length||0)+' คน</small></div><div><button data-view="'+i+'" class="light">เปิดกราฟ</button> <button data-report="'+i+'">JSON</button></div></div>').join('')||'ยังไม่มีรายงาน';$('saved-list').onclick=e=>{if(!isAdmin(auth.currentUser))return;const b=e.target.closest('[data-report]'),v=e.target.closest('[data-view]');if(b)download(list[Number(b.dataset.report)]);if(v){invalidate();report=list[Number(v.dataset.view)];result=report.result;adjusted=report.calibration?.scores||null;$('legend').innerHTML='<b>ผลรวมถ่วงน้ำหนัก · รายงานที่บันทึก</b>';$('result-status').textContent=report.title+' · '+report.period;$('reason').value=report.calibration?.reason||'';draw();$('export').disabled=false;$('saved-dialog').close();document.querySelector('.result').scrollIntoView({behavior:'smooth'});}};}catch(e){if(t===epoch)$('saved-list').textContent=e.message;}};
$('close').onclick=()=>$('saved-dialog').close();$('refresh').onclick=load;$('login').onclick=()=>signInWithPopup(auth,new GoogleAuthProvider()).catch(error);$('logout').onclick=()=>signOut(auth).catch(error);
onAuthStateChanged(auth,u=>{epoch++;busy=false;editSaving=false;editing=null;masterPositions=[];$('correction-dialog').close();for(const el of $('correction-form').elements)el.disabled=false;$('correction-close').disabled=false;$('calculate').disabled=false;all=[];bank=[];selection.clear();invalidate();$('saved-dialog').close();$('saved-list').replaceChildren();$('reason').value='';$('levels').replaceChildren();$('people').replaceChildren();$('position').replaceChildren();$('version').replaceChildren();setProfile(u);$('identity').textContent=u?.email||'';$('workspace').hidden=!isAdmin(u);$('login').hidden=!!u;$('userProfile').hidden=!u;if(isAdmin(u))load();else msg(u?'บัญชีนี้ไม่มีสิทธิ์ Admin':'กรุณาเข้าสู่ระบบด้วยบัญชี Admin');});
