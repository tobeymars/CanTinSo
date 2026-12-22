import { getAccessToken } from './authApi'
import type { SupervisionScope } from './supervisionStatus'

const BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'
export const isServerSupervisionScope = (scope: SupervisionScope) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(scope.schoolId) && !!getAccessToken()
const path = (scope: SupervisionScope) => [scope.schoolId, scope.serviceDate, scope.mealType].map(encodeURIComponent).join('/')
async function call<T>(scope: SupervisionScope, init?: RequestInit, suffix = ''): Promise<T> {
  const token = getAccessToken()
  if (!token) throw Error('Vui lòng đăng nhập để cập nhật giám sát.')
  const response = await fetch(`${BASE}/supervision/${path(scope)}${suffix}`, {
    ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.body ? {'Content-Type':'application/json'} : {}), ...init?.headers },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw Error(Array.isArray(body?.message) ? body.message.join(', ') : body?.message || 'Không thể cập nhật giám sát.')
  }
  return response.json() as Promise<T>
}
export type ServerSupervision = {
  actors?:Record<string,string>
  checks: Record<string,{status:string;evidenceRef?:string;ingredientReceipts?:unknown[];inspection?:unknown;history?:unknown[]}>
  stages: Record<string,{actorId?:string;actorRole?:string;confirmedBy?:string;confirmed:boolean;revisionRequested?:boolean;lateReason?:string;photos?:string[];note?:string;time?:string;confirmedAt?:string;confirmationNote?:string;dispatch?:{stockVoucherCreated?:boolean;stockVoucherNumbers?:string[];dispatchTime:string;handlerName:string;deliveryPerson:string;transportUnit:string;actualServings:number;packaging:'PASS'|'ISSUE';sensory:'PASS'|'ISSUE';dishChecks:Array<{dishId:string;name:string;status:'PASS'|'ISSUE';servings:number}>;discrepancyNote:string|null;photo:string;hasIssue:boolean};serving?:{actualServings:number;occurredAt:string;handlerName:string;sanitaryCondition:'PASS'|'ISSUE';discrepancyNote:string|null;portionStartAt?:string;distributionArea?:string;handHygieneChecked?:boolean;foodCondition?:'PASS'|'ISSUE';hasIssue?:boolean;dishChecks:Array<{dishId:string;name:string;status:'PASS'|'ISSUE';portions?:number}>};arrival?:{mode?:'SERVINGS_ONLY';arrivalTime?:string;deliveryPerson?:string;transportUnit?:string|null;receivedServings:number;packaging?:'OK'|'ISSUE';sensory?:'OK'|'ISSUE';dishChecks?:Array<{dishId:string;name:string;status:'MATCH'|'SHORT'|'MISSING';temperatureC:number|null}>;result?:'ACCEPTED'|'CONDITIONAL'|'REJECTED';condition:'GOOD'|'WITH_NOTES';receiptChecked:boolean;photo?:string|null};reopenReason?:string;reopenedAt?:string;history?:{action?:string;at?:string;note?:string;lateReason?:string;actorId?:string;actorRole?:string;serving?:{actualServings:number;occurredAt:string;handlerName:string;dishChecks:Array<{dishId:string;name:string;status:'PASS'|'ISSUE';portions?:number}>};arrival?:{receivedServings:number;result?:string}}[]}>
  approvals: {snapshot:string;at:string;note:string;lateReason?:string}[]
  approvalCurrent:boolean
  events:{id:string;action:string;itemId:string;createdAt:string;actorRole:string;payload:{dishId?:string;dishName?:string;disposedBy?:string;disposedAt?:string;note?:string}}[]
}
export const readServerSupervision = (scope: SupervisionScope) => call<ServerSupervision>(scope)
export const writeServerSupervision = (scope: SupervisionScope, body: Record<string,unknown>) =>
  call<{success:boolean;id:string}>(scope, {method:'POST',body:JSON.stringify(body)}, '/actions')

export type SupervisionContext = {
  schoolId:string;serviceDate:string;mealType:string
  transportDistanceKm?:number|null
  kitchen:{id:string;name:string;type:'CENTRAL'|'SCHOOL'}|null
  legalDocuments:{id:string;title:string;status:string;expiresAt:string|null}[]
  ingredientDemand?:{servings:number;ready:boolean;warnings:string[];items:{
    ingredientId:string;name:string;unit:string;required:number;available:number;shortage:number
  }[]}
  menu:{id:string;servings:number;locked:boolean;status:string;dishes:{id:string;name:string;servings:number;recipeIngredients?:{name:string;quantity:number;unit:string}[]}[];offeredDishes?:{id:string;name:string}[]}|null
  lots:{itemId:string;ingredientId:string;ingredientName:string;lotCode:string;supplierName:string;supplierContact:string;expiresAt:string|null;quantityAvailable:number;unit:string;status:string;receivedAt:string}[]
}
export const readSupervisionContext = (scope:SupervisionScope) => call<SupervisionContext>(scope,undefined,'/context')
