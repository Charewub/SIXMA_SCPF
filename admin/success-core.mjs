export const AXES=['Resilient Mindset','Effective Simplicity','Ethical Relationships','Inclusive Culture','Collaborative Impact','Safety Leadership'];
export const ROLES=['Line Manager','Current Role Holder','Peers','Direct Reports'];
export const FORMULA='SIXMA_PAIR_TYPE_ROLE_WEIGHTED_V2';
const fail=m=>{throw Error(m)};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const VERSION='SIXMA_LEADING_PEOPLE_72_TYPE01_02_03_V1';
export function calculate(records,pairs,config,weights){
 if(!records.length)fail('เลือกรายการก่อนคำนวณ');
 const first=records[0].assessment;
 if(!first.position_id||first.questionnaire_version!==VERSION)fail('สูตร V2 รองรับชุด Leading People 72 V1 เท่านั้น');
 if(!Number.isFinite(config.min)||!Number.isFinite(config.max)||config.min>=config.max||!config.confirmed)fail('ยืนยันเกณฑ์คะแนนและช่วงคะแนนก่อนคำนวณ');
 if(ROLES.some(r=>!Number.isFinite(weights[r])||weights[r]<0||weights[r]>100)||Math.abs(ROLES.reduce((n,r)=>n+weights[r],0)-100)>1e-6)fail('น้ำหนัก Role ต้องรวม 100%');
 const bank=pairs.filter(p=>p.questionnaire_version===VERSION).sort((a,b)=>Number(a.pair_no)-Number(b.pair_no));
 if(bank.length!==72||bank.some((p,i)=>Number(p.pair_no)!==i+1||p.qa_status!=='PASS'))fail('ชุดข้อสอบต้องครบ 72 คู่และผ่าน QA');
 const exposure=Object.fromEntries(AXES.map(c=>[c,{priority:0,level:0,mixed:0}]));
 const levelPairs=Object.fromEntries(AXES.map(c=>[c,new Set()]));
 const levels=['RLT','RLP','ULP'];
 if(levels.some(l=>!Number.isFinite(config.levels[l])||config.levels[l]<config.min||config.levels[l]>config.max)||!(config.levels.RLT<config.levels.RLP&&config.levels.RLP<config.levels.ULP))fail('คะแนน Level ต้องอยู่ในช่วงและเรียง RLT < RLP < ULP');
 for(const p of bank){
  const sameC=p.a_competency===p.b_competency,sameL=p.a_level===p.b_level;
  const expected=sameC&&!sameL?'Type 02':!sameC&&sameL?'Type 01':!sameC&&!sameL?'Type 03':null;
  if(!expected||p.pair_type!==expected)fail('Pair Type ไม่ตรงกับข้อมูล: '+p.pair_id);
  for(const s of ['a','b'])if(!AXES.includes(p[s+'_competency'])||!levels.includes(p[s+'_level'])||!p[s+'_subcompetency'])fail('Mapping ไม่ครบ: '+p.pair_id);
  if(expected==='Type 02'){exposure[p.a_competency].level++;levelPairs[p.a_competency].add([p.a_level,p.b_level].sort().join('/'));}
  else for(const s of ['a','b'])exposure[p[s+'_competency']][expected==='Type 01'?'priority':'mixed']++;
 }
 if(AXES.some(c=>exposure[c].priority!==12||exposure[c].level!==3||exposure[c].mixed!==6||levelPairs[c].size!==3))fail('จำนวนโอกาสเปรียบเทียบไม่ตรงกับ Blueprint 72 คู่');
 const seen=new Set();
 const individuals=records.map(({id,assessment:a,response:r})=>{
  if(a.position_id!==first.position_id||a.questionnaire_version!==VERSION)fail('ต้องเป็นตำแหน่งและเวอร์ชันเดียวกัน');
  if(!a.created_by||seen.has(a.created_by))fail('พบผู้ประเมินซ้ำ กรุณาเลือกเพียงหนึ่งรายการต่อคน');seen.add(a.created_by);
  if(a.status!=='Completed'||r?.status!=='Completed'||a.answered_count!==72||r.answered_count!==72||a.revision!==r.revision||r.assessment_id!==id||r.position_id!==a.position_id||r.questionnaire_version!==VERSION)fail('คำตอบไม่ครบหรือเวอร์ชันข้อมูลไม่ตรงกัน: '+id);
  if(!ROLES.includes(a.relationship))fail('ไม่พบ Role ที่รองรับ: '+id);
  const groups=Object.fromEntries(AXES.map(c=>[c,{level:[],priority:0,mixed:0}]));
  bank.forEach((p,i)=>{
   const v=r['Q'+String(i+1).padStart(2,'0')];if(!['A','B'].includes(v))fail('คำตอบไม่ครบ: '+id);
   const s=v.toLowerCase(),c=p[s+'_competency'];
   if(p.pair_type==='Type 02')groups[c].level.push(config.levels[p[s+'_level']]);
   else groups[c][p.pair_type==='Type 01'?'priority':'mixed']++;
  });
  return {id,uid:a.created_by,name:a.created_by_name||a.created_by_email||a.created_by,role:a.relationship,
   scores:AXES.map(c=>mean(groups[c].level)),
   priority:AXES.map(c=>groups[c].priority/exposure[c].priority*100),
   mixed:AXES.map(c=>groups[c].mixed/exposure[c].mixed*100)};
 });
 const byRole={},priorityByRole={},mixedByRole={};
 for(const role of ROLES){const list=individuals.filter(x=>x.role===role);if(!list.length&&weights[role]>0)fail('ไม่มีผู้ประเมินใน '+role+' กรุณาจัดน้ำหนักใหม่');if(list.length)for(const [target,key] of [[byRole,'scores'],[priorityByRole,'priority'],[mixedByRole,'mixed']])target[role]=AXES.map((_,i)=>mean(list.map(x=>x[key][i])));}
 const weighted=group=>AXES.map((_,i)=>ROLES.reduce((n,r)=>n+(group[r]?.[i]||0)*weights[r]/100,0));
 return {formula:FORMULA,axes:AXES,individuals,byRole,priorityByRole,mixedByRole,scores:weighted(byRole),priority:weighted(priorityByRole),mixed:weighted(mixedByRole),exposure};
}
export function calibration(scores,values,reason,min,max){
 const adjusted=values.map((v,i)=>v===''?scores[i]:Number(v));
 if(adjusted.some(v=>!Number.isFinite(v)||v<min||v>max))fail('คะแนน Calibration ต้องอยู่ในช่วงที่กำหนด');
 if(adjusted.some((v,i)=>v!==scores[i])&&!reason.trim())fail('ระบุเหตุผลการปรับ Calibration');
 return adjusted;
}
