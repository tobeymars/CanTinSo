import { getAccessToken } from './authApi'
import type { BoardingMealType } from './boardingMenu'
import type { SchoolAgeBand } from './schoolNutrition'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'

export type KitchenRecipeIngredient = { ingredientId: string; quantity: number; unitCode: 'g' | 'ml' }
export type KitchenRecipeTemplate = {
  id: string
  kitchenId: string
  name: string
  description: string
  mealType: BoardingMealType
  ageBand: SchoolAgeBand
  ingredients: KitchenRecipeIngredient[]
  createdAt: string
  updatedAt: string
}
export type KitchenRecipeInput = Pick<KitchenRecipeTemplate,'name'|'description'|'mealType'|'ageBand'|'ingredients'>

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAccessToken()
  if (!token) throw new Error('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.')
  const response = await fetch(`${API_BASE_URL}/dishes/recipe-templates${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(Array.isArray(body?.message) ? body.message.join(', ') : body?.message || 'Không thể thao tác với thư viện công thức.')
  }
  return response.json() as Promise<T>
}
export const listKitchenRecipeTemplates = () => request<KitchenRecipeTemplate[]>('')
export const createKitchenRecipeTemplate = (input: KitchenRecipeInput) =>
  request<KitchenRecipeTemplate>('', {method: 'POST', body: JSON.stringify(input)})
export const updateKitchenRecipeTemplate = (id: string, input: KitchenRecipeInput) =>
  request<KitchenRecipeTemplate>(`/${encodeURIComponent(id)}`, {method: 'PATCH',body:JSON.stringify(input)})
export const deleteKitchenRecipeTemplate = (id: string) =>
  request<{success:boolean}>(`/${encodeURIComponent(id)}`, {method: 'DELETE'})
