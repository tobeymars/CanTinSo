import { getAccessToken } from './authApi';
import type { Feedback,FeedbackAttachment } from './data';
const BASE=import.meta.env.VITE_API_BASE_URL||'http://localhost:3000/api/v1';
async function request<T>(path:string,init:RequestInit={}):Promise<T>{
 const token=getAccessToken();
 if(!token)throw new Error('Vui lòng đăng nhập.');
 const response=await fetch(BASE+'/parent-feedback'+path,{
  ...init,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,...init.headers},
 });
 if(!response.ok){
  const body=await response.json().catch(()=>null);
  throw new Error(Array.isArray(body?.message)?body.message.join(', '):body?.message||'Không thể xử lý ý kiến.');
 }
 return response.json() as Promise<T>;
}
export type KitchenExplanation={
 id:string;content:string;createdAt:string;fileName?:string|null;fileSize?:number|null;
 kitchen:{name:string};author:{fullName:string};
};
export type SchoolFeedback=Feedback&{reply:string|null;repliedAt:string|null;
 kitchenExplanations?:KitchenExplanation[]};
export const listMyFeedback=()=>request<SchoolFeedback[]>('/mine');
export const listSchoolFeedback=()=>request<SchoolFeedback[]>('/school');
export const submitParentFeedback=(input:{schoolId:string;kind:'MENU_SUGGESTION'|'MEAL_QUALITY_REPORT';content:string;attachments:FeedbackAttachment[]})=>
 request<SchoolFeedback>('',{method:'POST',body:JSON.stringify(input)});
export const replySchoolFeedback=(id:string,reply:string)=>
 request<SchoolFeedback>('/'+encodeURIComponent(id)+'/reply',{method:'PATCH',body:JSON.stringify({reply})});

export type WardFeedbackRow={
 id:string;schoolId:string;schoolName:string;kind:string;content:string;
 status:string;createdAt:string;repliedAt:string|null;reply:string|null;
 attachmentCount:number;
};
export type WardFeedbackDetail=Omit<WardFeedbackRow,'attachmentCount'>&{
 attachments:FeedbackAttachment[];
 kitchenExplanations?:KitchenExplanation[];
};
export type WardFeedbackPage={
 items:WardFeedbackRow[];
 schools:{id:string;name:string}[];
 total:number;received:number;replied:number;
 page:number;pageSize:number;pages:number;
};
export type WardFeedbackFilters={
 page:number;pageSize:number;schoolId:string;kind:string;status:string;
 q:string;from:string;to:string;
};
export const listWardFeedback=(filters:WardFeedbackFilters)=>{
 const params=new URLSearchParams();
 for(const [key,value] of Object.entries(filters)){
  if(value!==''&&value!==undefined)params.set(key,String(value));
 }
 return request<WardFeedbackPage>('/ward?'+params.toString());
};
export const getWardFeedbackDetail=(id:string)=>
 request<WardFeedbackDetail>('/ward/'+encodeURIComponent(id));

export type KitchenFeedbackFilters=WardFeedbackFilters;
export type KitchenFeedbackRow=Omit<WardFeedbackRow,'attachmentCount'>&{explained:boolean};
export type KitchenFeedbackPage={
 kitchen:{id:string;name:string};
 schools:{id:string;name:string}[];items:KitchenFeedbackRow[];
 total:number;received:number;replied:number;page:number;pageSize:number;pages:number;
};
export type KitchenFeedbackDetail=Omit<KitchenFeedbackRow,'explained'>&{
 explanation:KitchenExplanation|null;
};
export const listKitchenFeedback=(filters:KitchenFeedbackFilters)=>{
 const params=new URLSearchParams();
 for(const [key,value] of Object.entries(filters))
  if(value!==''&&value!==undefined)params.set(key,String(value));
 return request<KitchenFeedbackPage>('/kitchen?'+params.toString());
};
export const getKitchenFeedback=(id:string)=>
 request<KitchenFeedbackDetail>('/kitchen/'+encodeURIComponent(id));
export const submitKitchenExplanation=(id:string,input:{
 note:string;fileName:string;fileBase64:string;
})=>request<KitchenFeedbackDetail>('/kitchen/'+encodeURIComponent(id)+'/explanation',{
 method:'POST',body:JSON.stringify(input),
});
export async function downloadKitchenExplanationDocument(id:string,fileName:string){
 const token=getAccessToken();
 if(!token)throw new Error('Vui lòng đăng nhập.');
 const response=await fetch(BASE+'/parent-feedback/explanations/'+encodeURIComponent(id)+'/document',{
  headers:{Authorization:'Bearer '+token},cache:'no-store',
 });
 if(!response.ok){
  const body=await response.json().catch(()=>null);
  throw new Error(body?.message||'Không thể tải văn bản giải trình.');
 }
 const blob=await response.blob();
 const url=URL.createObjectURL(blob);
 try{
  const link=document.createElement('a');
  link.href=url;
  link.download=fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
 }finally{window.setTimeout(()=>URL.revokeObjectURL(url),2000)}
}
