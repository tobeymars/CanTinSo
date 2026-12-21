import { getAccessToken } from "./authApi";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000/api/v1";

export type ManagedUser = {
  id: string;
  email: string;
  fullName: string;
  role: "SUPER_ADMIN" | "UBND_ADMIN" | "SCHOOL_ADMIN" | "SCHOOL_STAFF" | "SCHOOL_KITCHEN" | string;
  isActive: boolean;
  schoolId: string | null;
  wardId: string | null;
  createdAt: string;
  updatedAt?: string;
};

export type ManagedSchool = {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  contactName: string | null;
  phone: string | null;
  wardId: string | null;
  createdAt?: string;
  ward: { id: string; name: string; code: string | null } | null;
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAccessToken();
  if (!token) throw new Error("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = Array.isArray(result?.message) ? result.message.join(", ") : result?.message;
    throw new Error(message || "Không thể kết nối máy chủ.");
  }
  return result as T;
}

export const getManagedUsers = () => request<ManagedUser[]>("/users");
export const getManagedSchools = () => request<ManagedSchool[]>("/schools");
export type AssignedSchool = Pick<ManagedSchool, "id" | "name" | "code" | "address" | "ward">;
export const getMyAssignedSchool = () => request<AssignedSchool>("/schools/me");

export type CreateManagedSchoolPayload = {
  name: string;
  code?: string;
  address?: string;
  contactName?: string;
  phone?: string;
};

export const createManagedSchool = (payload: CreateManagedSchoolPayload) =>
  request<ManagedSchool>("/schools", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export type MySchoolOverview = {
  school: {
    id: string;
    name: string;
    code: string | null;
    ward: { id: string; name: string; code: string | null } | null;
  };
  counts: {
    students: number;
    suppliers: number;
    foodSafetyChecks: number;
    mealPlans: number;
    plannedServings: number;
    mealsInProgress: number;
  };
  mealPlans: { id: string; mealType: string; servings: number; status: string }[];
  date: string;
};

export const getMySchoolOverview = (date: string) =>
  request<MySchoolOverview>(`/schools/me/overview?date=${encodeURIComponent(date)}`);

export function createManagedUser(payload: {
  email: string;
  fullName: string;
  password: string;
  role: "UBND_ADMIN" | "SCHOOL_ADMIN" | "SCHOOL_KITCHEN" | "SCHOOL_STAFF";
  schoolId?: string;
  wardId?: string;
}) {
  return request<ManagedUser>("/users", { method: "POST", body: JSON.stringify(payload) });
}

export function updateManagedUser(id: string, payload: {
  email?: string;
  fullName?: string;
  role?: "UBND_ADMIN" | "SCHOOL_ADMIN" | "SCHOOL_KITCHEN" | "SCHOOL_STAFF";
  isActive?: boolean;
}) {
  return request<ManagedUser>(`/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function resetManagedUserPassword(id: string, password: string) {
  return request<{ success: boolean; message: string }>(`/users/${encodeURIComponent(id)}/password`, {
    method: "PATCH",
    body: JSON.stringify({ password }),
  });
}


export type CentralKitchenUser = {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
};

export type CentralKitchen = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  contactName: string;
  phone: string | null;
  capacity: number | null;
  isActive: boolean;
  wardId: string | null;
  ward: { id: string; name: string; code: string | null } | null;
  schools: { school: { id: string; name: string; code: string | null } }[];
  users: CentralKitchenUser[];
};

export type CreateCentralKitchenPayload = {
  code: string;
  name: string;
  address?: string;
  contactName: string;
  phone?: string;
  capacity?: number;
  adminEmail: string;
  adminFullName: string;
  password: string;
  schoolIds: string[];
};

export type MyKitchen = {
  providerType: "CENTRAL" | "SCHOOL";
  assignmentId: string | null;
  startsAt: string | null;
  kitchen: {
    id: string;
    code: string;
    name: string;
    type: "CENTRAL" | "SCHOOL";
    address: string | null;
    contactName: string | null;
    phone: string | null;
    capacity: number | null;
    ward: { id: string; name: string; code: string | null } | null;
  };
};

export const getMyKitchen = () => request<MyKitchen | null>("/users/my-kitchen");

export const getCentralKitchens = () => request<CentralKitchen[]>("/users/central-kitchens");

export const createCentralKitchen = (payload: CreateCentralKitchenPayload) =>
  request<CentralKitchen & { admin: CentralKitchenUser }>("/users/central-kitchens", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const assignCentralKitchenSchools = (kitchenId: string, schoolIds: string[]) =>
  request<{success:boolean;assigned:number}>(`/users/central-kitchens/${encodeURIComponent(kitchenId)}/assign-schools`, {
    method: "POST",
    body: JSON.stringify({schoolIds}),
  });

export const unassignCentralKitchenSchool = (kitchenId: string, schoolId: string) =>
  request<{success:boolean;ended:number;schoolName:string;kitchenName:string;endedAt:string}>(
    `/users/central-kitchens/${encodeURIComponent(kitchenId)}/assign-schools/${encodeURIComponent(schoolId)}`,
    { method: "DELETE" },
  );

export type GuardianStudent = {id:string;code:string;name:string;classroom:{name:string}|null};
export type GuardianLink = {
 id:string;studentId:string;guardianId:string;verifiedAt:string;
 student:GuardianStudent & {status:string};
 guardian:{id:string;email:string;fullName:string;isActive:boolean};
};
export type GuardianRegistrationResult={
 guardian:{id:string;email:string;fullName:string;isActive:boolean};
 linked:number;activationToken:string|null;activationExpiresHours:number|null;message:string;
};
export const getGuardianStudents=()=>request<GuardianStudent[]>('/users/parents/eligible-students');
export const getGuardianLinks=()=>request<GuardianLink[]>('/users/parents');
export const registerGuardian=(input:{email:string;fullName:string;studentIds:string[]})=>
 request<GuardianRegistrationResult>('/users/parents',{method:'POST',body:JSON.stringify(input)});
export const unlinkGuardian=(linkId:string)=>
 request<{success:boolean}>('/users/parents/links/'+encodeURIComponent(linkId),{method:'DELETE'});

/** Read-only ward-wide meal report, scoped by the signed-in UBND account. */
export type WardReportRow = {
  id:string;schoolId:string;schoolName:string;
  mode:"CENTRAL_KITCHEN"|"ON_SITE"|"UNKNOWN";
  mealType:string|null;registeredServings:number|null;lockedServings:number|null;actualServings:number|null;plannedServings:number|null;
  status:string;menuStatus:string;revisionNo:number|null;
};
export type WardDailyReport = {
  date:string;schoolsCount:number;feedbackCount:number;
  registeredServings:number;lockedServings:number;actualServings:number;
  plannedServings:number;mealsInProgress:number;
  rows:WardReportRow[];
};
export const getWardDailyReport = (date:string) =>
  request<WardDailyReport>(`/schools/ward-report?date=${encodeURIComponent(date)}`);

export type WardInsightDay={
  date:string;approvedMeals:number;plannedServings:number;
  ready:number;progress:number;notRecorded:number;
  feedbackTotal:number;feedbackReplied:number;
};
export type WardInsightSchool={
  schoolId:string;schoolName:string;plannedServings:number;
  approvedMeals:number;readyMeals:number;feedbackTotal:number;
};
export type WardInsightStage={
  key:string;label:string;confirmed:number;eligible:number;
};
export type WardInsightCheck={
  key:string;label:string;confirmed:number;reported:number;notRecorded:number;
};
export type WardReportInsights={
  from:string;to:string;schools:WardInsightSchool[];
  days:WardInsightDay[];stages:WardInsightStage[];
  checks:WardInsightCheck[];
  feedback:{total:number;replied:number;received:number};
  notes:{plannedServings:string;supervision:string;checks:string;feedback:string};
};
export const getWardReportInsights=(params:{
  from:string;to:string;schoolId?:string;mealType?:string;
})=>{
  const query=new URLSearchParams();
  query.set('from',params.from);
  query.set('to',params.to);
  if(params.schoolId)query.set('schoolId',params.schoolId);
  if(params.mealType)query.set('mealType',params.mealType);
  return request<WardReportInsights>('/schools/ward-report/insights?'+query.toString());
};

/** Real, school-scoped BGH daily report. Backend determines school from JWT. */
export type SchoolDailyReportRow = {
  id:string;schoolId:string;schoolName:string;mealType:string;
  registeredServings:number;lockedServings:number|null;actualServings:number|null;
  plannedServings:number|null;servingLocked:boolean;
  menuStatus:string;revisionNo:number|null;status:string;
};
export type SchoolDailyReport = {
  date:string;schoolId:string;schoolName:string;feedbackCount:number;
  mealsCount:number;approvedMeals:number;plannedServings:number;
  registeredServings:number;lockedServings:number;actualServings:number;
  mealsInProgress:number;readyMeals:number;rows:SchoolDailyReportRow[];
};
export const getSchoolDailyReport=(date:string)=>
  request<SchoolDailyReport>('/schools/me/report?date='+encodeURIComponent(date));
