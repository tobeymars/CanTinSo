import { getAccessToken } from './authApi'
import type { SchoolAgeBand, NutritionGoal } from './schoolNutrition'
import type { BoardingMealType } from './boardingMenu'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'

export type AiRecipeSuggestion = {
  title: string
  description: string
  energyKcal: number
  warnings: string[]
  ingredients: Array<{ ingredientId: string; name: string; quantity: number; unitCode: 'g' }>
}

export type AiRecipeResponse = {
  source: 'AI'
  note: string
  suggestions: AiRecipeSuggestion[]
}

export async function fetchAiDishSuggestions(request: {
  ageBand: SchoolAgeBand
  mealType: BoardingMealType
  goal: NutritionGoal
  avoid: string[]
}): Promise<AiRecipeResponse> {
  const token = getAccessToken()
  if (!token) throw new Error('Vui lòng đăng nhập bằng tài khoản bếp trước khi yêu cầu AI gợi ý.')
  const response = await fetch(`${API_BASE_URL}/dishes/ai-suggestions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(request),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message
    throw new Error(message || 'Không thể tạo gợi ý AI.')
  }
  if (!Array.isArray(body?.suggestions)) throw new Error('Phản hồi AI không hợp lệ, vui lòng thử lại.')
  return body as AiRecipeResponse
}
