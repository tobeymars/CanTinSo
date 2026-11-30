import { getAccessToken } from './authApi';

const BASE=import.meta.env.VITE_API_BASE_URL||'http://localhost:3000/api/v1';
export type ParentPublicSupervision={
 schoolId:string;serviceDate:string;mealType:'BREAKFAST'|'LUNCH'|'SNACK';
 kitchenName:string|null;kitchenMode:'CENTRAL_KITCHEN'|'ON_SITE';
 transportDistanceKm:number|null;transportDurationMinutes:number|null;
 menu:{servings:number;dishes:string[]}|null;
 stages:Array<{status:string;confirmed:boolean;time:string|null;photos:string[]}>;
 checks:Array<{id:string;confirmed:boolean;status:'confirmed'|'needs_attention'|'revision_requested'|'not_reported'}>;
 qrs:Array<{token:string;dishName:string;ageGroup:string}>;
 inspections:Array<{id:string;title:string;recordNumber:string;authority:string;inspectedAt:string;
 publishedAt:string|null;scope:string;summary:string;findingCount:number;outcome:'follow_up_required'|'no_follow_up'}>;
};
export async function getParentPublicSupervision(schoolId:string,date:string,mealType:string):Promise<ParentPublicSupervision>{
 const token=getAccessToken();
 if(!token)throw new Error('Vui lòng đăng nhập để xem thông tin giám sát.');
 const path=[schoolId,date,mealType].map(encodeURIComponent).join('/');
 const response=await fetch(`${BASE}/supervision/parent-public/${path}`,{
  headers:{Authorization:`Bearer ${token}`},cache:'no-store',
 });
 if(!response.ok){
  const body=await response.json().catch(()=>null);
  throw new Error(Array.isArray(body?.message)?body.message.join(', '):body?.message||'Không tải được dữ liệu giám sát công khai.');
 }
 return response.json() as Promise<ParentPublicSupervision>;
}
