import {ROLES} from './success-core.mjs?v=2';
export const VERSION='SIXMA_LEADING_PEOPLE_72_TYPE01_02_03_V1';
const KEYS=Array.from({length:72},(_,i)=>'Q'+String(i+1).padStart(2,'0'));
export const activePosition=p=>!!p&&String(p.is_active).toUpperCase()==='TRUE';
const check=(condition,message)=>{if(!condition)throw new Error(message);};
export function correctionPlan({id,a,r,p,role,positionId,reason,expectedRevision,eventId,actor,at}){
 check(a&&r&&a.assessment_id===id&&r.assessment_id===id,'ไม่พบ Assessment / Response ที่ตรงกัน');
 check(a.revision===expectedRevision,'ข้อมูลเปลี่ยนระหว่างเปิดหน้าต่าง กรุณาโหลดใหม่');
 check(Number.isInteger(a.revision)&&a.revision>=0&&r.revision===a.revision,'Revision ไม่ตรงกัน');
 check(a.questionnaire_version===VERSION&&r.questionnaire_version===VERSION,'ชุดข้อสอบไม่รองรับการแก้ไข');
 check(['Not Started','In Progress','Completed'].includes(a.status)&&a.status===r.status,'สถานะไม่ตรงกัน');
 check(a.position_id===r.position_id&&a.round_no===r.round_no&&a.answered_count===r.answered_count,'ตำแหน่ง รอบ หรือจำนวนคำตอบไม่ตรงกัน');
 check(KEYS.every(k=>['','A','B'].includes(r[k]))&&KEYS.filter(k=>r[k]!=='').length===a.answered_count&&(a.status!=='Completed'||a.answered_count===72),'ข้อมูลคำตอบไม่ครบหรือไม่ตรงกัน');
 check(ROLES.includes(role),'กรุณาเลือก Role ที่ถูกต้อง');
 check(typeof positionId==='string'&&positionId.length>0&&!positionId.includes('/'),'กรุณาเลือกตำแหน่ง');
 const why=String(reason??'').trim();check(why.length>0&&why.length<=500,'ระบุเหตุผล 1–500 ตัวอักษร');
 const move=positionId!==a.position_id;
 check(move||role!==(a.relationship??''),'ไม่มีข้อมูลเปลี่ยนแปลง');
 let title=a.position_title_snapshot,round=a.round_no;
 if(move){
  check(activePosition(p)&&p.position_id===positionId&&typeof p.position_title==='string'&&p.position_title.length>0,'ตำแหน่งปลายทางไม่พร้อมใช้งาน');
  check(Number.isSafeInteger(p.last_round_no)&&p.last_round_no>=0&&p.last_round_no<Number.MAX_SAFE_INTEGER,'ตัวนับรอบปลายทางไม่ถูกต้อง');
  title=p.position_title;round=p.last_round_no+1;
 }
 const revision=a.revision+1;
 const assessmentPatch={relationship:role,revision,updated_at:at,admin_correction_id:eventId};
 const responsePatch={revision};
 if(move){Object.assign(assessmentPatch,{position_id:positionId,position_title_snapshot:title,round_no:round});Object.assign(responsePatch,{position_id:positionId,position_title:title,round_no:round});}
 const audit={event_id:eventId,assessment_id:id,actor,reason:why,
  old_role:a.relationship??'',new_role:role,old_position_id:a.position_id,new_position_id:positionId,
  old_position_title:a.position_title_snapshot,new_position_title:title,old_round_no:a.round_no,new_round_no:round,
  old_revision:a.revision,new_revision:revision};
 return {assessmentPatch,responsePatch,positionPatch:move?{last_round_no:round}:null,audit,move};
}
