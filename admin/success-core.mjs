export const AXES=['Resilient Mindset','Effective Simplicity','Ethical Relationships','Inclusive Culture','Collaborative Impact','Safety Leadership'];
export const ROLES=['Line Manager','Current Role Holder','Peers','Direct Reports'];
export const FORMULA='SIXMA_SUBCOMP_ROLE_WEIGHTED_V1';
const fail=m=>{throw Error(m)};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
export function calculate(records,pairs,config,weights){
 if(!records.length)fail('เลือกรายการก่อนคำนวณ');
 const first=records[0].assessment;
 if(!first.position_id||!first.questionnaire_version)fail('ข้อมูลตำแหน่งหรือเวอร์ชันไม่ครบ');
 if(!Number.isFinite(config.min)||!Number.isFinite(config.max)||config.min>=config.max||!config.confirmed)fail('ยืนยันเกณฑ์คะแนนและช่วงคะแนนก่อนคำนวณ');
 if(ROLES.some(r=>!Number.isFinite(weights[r])||weights[r]<0||weights[r]>100)||Math.abs(ROLES.reduce((n,r)=>n+weights[r],0)-100)>1e-6)fail('น้ำหนัก Role ต้องรวม 100%');
 const bank=pairs.filter(p=>p.questionnaire_version===first.questionnaire_version).sort((a,b)=>Number(a.pair_no)-Number(b.pair_no));
 if(bank.length!==72||bank.some((p,i)=>Number(p.pair_no)!==i+1||p.qa_status!=='PASS'))fail('ชุดข้อสอบต้องครบ 72 คู่และผ่าน QA');
 // V1 supports within-competency pairs only. No silent cross-competency scoring.
 for(const p of bank){
  if(p.a_competency!==p.b_competency||p.a_subcompetency!==p.b_subcompetency)fail('พบคู่เปรียบเทียบข้าม Competency/Subcompetency ต้องกำหนดสูตรเฉพาะก่อน');
  for(const side of ['a','b']){
   const level=p[side+'_level'],v=config.levels[level];
   if(!AXES.includes(p[side+'_competency'])||!p[side+'_subcompetency']||!level||!Number.isFinite(v)||v<config.min||v>config.max)fail('Mapping หรือคะแนน Level ไม่ครบ/อยู่นอกช่วง');
  }
 }
 const seen=new Set();
 const individuals=records.map(({id,assessment:a,response:r})=>{
  if(a.position_id!==first.position_id||a.questionnaire_version!==first.questionnaire_version)fail('ต้องเป็นตำแหน่งและเวอร์ชันเดียวกัน');
  if(!a.created_by||seen.has(a.created_by))fail('พบผู้ประเมินซ้ำ กรุณาเลือกเพียงหนึ่งรายการต่อคน');seen.add(a.created_by);
  if(a.status!=='Completed'||r?.status!=='Completed'||a.answered_count!==72||r.answered_count!==72||a.revision!==r.revision||r.assessment_id!==id||r.position_id!==a.position_id||r.questionnaire_version!==a.questionnaire_version)fail('คำตอบไม่ครบหรือเวอร์ชันข้อมูลไม่ตรงกัน: '+id);
  if(!ROLES.includes(a.relationship))fail('ไม่พบ Role ที่รองรับ: '+id);
  const groups=Object.fromEntries(AXES.map(c=>[c,new Map()]));
  bank.forEach((p,i)=>{const v=r['Q'+String(i+1).padStart(2,'0')];if(!['A','B'].includes(v))fail('คำตอบไม่ครบ');const s=v.toLowerCase(),c=p[s+'_competency'],sub=p[s+'_subcompetency'];const list=groups[c].get(sub)||[];list.push(config.levels[p[s+'_level']]);groups[c].set(sub,list);});
  const scores=AXES.map(c=>{if(!groups[c].size)fail('ไม่มีข้อมูลด้าน '+c);return mean([...groups[c].values()].map(mean));});
  return {id,uid:a.created_by,name:a.created_by_name||a.created_by_email||a.created_by,role:a.relationship,scores};
 });
 const byRole={};for(const role of ROLES){const list=individuals.filter(x=>x.role===role);if(!list.length&&weights[role]>0)fail('ไม่มีผู้ประเมินใน '+role+' กรุณาจัดน้ำหนักใหม่');if(list.length)byRole[role]=AXES.map((_,i)=>mean(list.map(x=>x.scores[i])));}
 return {formula:FORMULA,axes:AXES,individuals,byRole,scores:AXES.map((_,i)=>ROLES.reduce((n,r)=>n+(byRole[r]?.[i]||0)*weights[r]/100,0))};
}
export function calibration(scores,values,reason,min,max){
 const adjusted=values.map((v,i)=>v===''?scores[i]:Number(v));
 if(adjusted.some(v=>!Number.isFinite(v)||v<min||v>max))fail('คะแนน Calibration ต้องอยู่ในช่วงที่กำหนด');
 if(adjusted.some((v,i)=>v!==scores[i])&&!reason.trim())fail('ระบุเหตุผลการปรับ Calibration');
 return adjusted;
}
