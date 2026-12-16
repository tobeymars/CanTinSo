import { useEffect, useMemo, useState } from 'react'
import { Leaf, Plus, Pencil, Trash2, X, Check, AlertTriangle, Lightbulb } from 'lucide-react'
import type { BoardingMealType } from './lib/boardingMenu'
import { mealTypeOptions } from './lib/boardingMenu'
import type { SchoolAgeBand } from './lib/schoolNutrition'
import { AGE_BANDS, AGE_BAND_LABEL, suggestMeals } from './lib/schoolNutrition'
import type { IngredientCatalogItem } from './lib/dishCatalogApi'
import {
  createKitchenRecipeTemplate, updateKitchenRecipeTemplate,
  deleteKitchenRecipeTemplate, listKitchenRecipeTemplates,
  type KitchenRecipeTemplate, type KitchenRecipeIngredient,
} from './lib/kitchenRecipeTemplatesApi'
import './KitchenRecipeLibrary.css'

type DraftRow = { key: number; ingredientId: string; quantity: string; unitCode: 'g' | 'ml' }
const newRow = (): DraftRow => ({ key: Math.random(), ingredientId: '', quantity: '', unitCode: 'g' })
const normalizeIngredient = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim()

export default function KitchenRecipeLibrary({ mealType, ageBand, ingredientCatalog, onSelect }: {
  mealType: BoardingMealType
  ageBand: SchoolAgeBand
  ingredientCatalog: IngredientCatalogItem[]
  onSelect?: (recipe: KitchenRecipeTemplate) => void
}) {
  const [recipes, setRecipes] = useState<KitchenRecipeTemplate[]>([])
  const [editing, setEditing] = useState<KitchenRecipeTemplate | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selectedMeal, setSelectedMeal] = useState<BoardingMealType>(mealType)
  const [selectedBand, setSelectedBand] = useState<SchoolAgeBand>(ageBand)
  const [rows, setRows] = useState<DraftRow[]>([newRow()])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [filterMeal, setFilterMeal] = useState<BoardingMealType | ''>('')
  const [filterBand, setFilterBand] = useState<SchoolAgeBand | ''>('')
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [suggestionNote, setSuggestionNote] = useState('')

  const refresh = async () => {
    setRecipes(await listKitchenRecipeTemplates())
    window.dispatchEvent(new Event('cantinso:recipes-updated'))
  }
  useEffect(() => {
    let active = true
    listKitchenRecipeTemplates().then(items => { if (active) setRecipes(items) })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Không tải được thư viện công thức.') })
    return () => { active = false }
  }, [])

  const eligible = useMemo(() => ingredientCatalog.filter(item => item.nutritionProfiles?.length > 0), [ingredientCatalog])
  const suggestions = useMemo(() => selectedBand === 'KINDERGARTEN_UNSPECIFIED'
    ? [] : suggestMeals(selectedMeal, selectedBand, 'BALANCED', []), [selectedMeal, selectedBand])
  const byId = useMemo(() => new Map(ingredientCatalog.map(item => [item.id, item])), [ingredientCatalog])
  const filtered = useMemo(() => recipes.filter(recipe =>
    (!onSelect ? recipe.mealType === mealType && recipe.ageBand === ageBand
      : (!filterMeal || recipe.mealType === filterMeal) && (!filterBand || recipe.ageBand === filterBand)) &&
    recipe.name.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi'))
  ), [recipes, mealType, ageBand, query, onSelect, filterMeal, filterBand])

  const beginCreate = () => {
    setEditing(null); setName(''); setDescription('')
    setSelectedMeal(mealType); setSelectedBand(ageBand)
    setRows([newRow()]); setError(''); setSuggestionNote(''); setShowSuggestions(false); setShowForm(true)
  }
  const beginEdit = (recipe: KitchenRecipeTemplate) => {
    setEditing(recipe); setName(recipe.name); setDescription(recipe.description)
    setSelectedMeal(recipe.mealType); setSelectedBand(recipe.ageBand)
    setRows(recipe.ingredients.map(row => ({key: Math.random(), ingredientId: row.ingredientId, quantity: String(row.quantity), unitCode: row.unitCode})))
    setError(''); setSuggestionNote(''); setShowSuggestions(false); setShowForm(true)
  }
  const applySuggestion = (suggestion: (typeof suggestions)[number]) => {
    const used = new Set<string>()
    const matchedRows = suggestion.ingredients.map(food => {
      const match = eligible.find(item => normalizeIngredient(item.name) === normalizeIngredient(food.name) && !used.has(item.id))
      if (match) used.add(match.id)
      return { key: Math.random(), ingredientId: match?.id ?? '', quantity: String(food.amount), unitCode: food.unit }
    })
    setName(suggestion.title)
    setDescription(suggestion.description)
    setRows(matchedRows)
    setSuggestionNote(matchedRows.some(row => !row.ingredientId)
      ? 'Một số nguyên liệu chưa có tên trùng trong danh mục chuẩn. Hãy chọn đúng nguyên liệu trước khi lưu.'
      : 'Đã điền nguyên liệu và định lượng tham khảo. Bếp cần kiểm tra lại trước khi lưu.')
    setError('')
    setShowSuggestions(false)
  }
  const save = async () => {
    const ingredients: KitchenRecipeIngredient[] = rows.map(row => ({
      ingredientId: row.ingredientId,
      quantity: Number(row.quantity),
      unitCode: row.unitCode,
    }))
    if (!name.trim() || !description.trim() || !ingredients.length ||
      ingredients.some(row => !row.ingredientId || !Number.isFinite(row.quantity) || row.quantity <= 0) ||
      new Set(ingredients.map(row => row.ingredientId)).size !== ingredients.length) {
      setError('Điền tên, hướng dẫn chế biến và các nguyên liệu không trùng với định lượng lớn hơn 0.')
      return
    }
    setBusy(true); setError('')
    try {
      const input = { name: name.trim(), description: description.trim(), mealType: selectedMeal, ageBand: selectedBand, ingredients }
      if (editing) await updateKitchenRecipeTemplate(editing.id, input)
      else await createKitchenRecipeTemplate(input)
      await refresh()
      setShowForm(false)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Không lưu được công thức.') }
    finally { setBusy(false) }
  }
  const remove = async (recipe: KitchenRecipeTemplate) => {
    if (!window.confirm(`Xóa công thức “${recipe.name}” khỏi thư viện của Bếp?`)) return
    setBusy(true); setError('')
    try { await deleteKitchenRecipeTemplate(recipe.id); await refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Không xóa được công thức.') }
    finally { setBusy(false) }
  }

  return <section className="kitchen-recipe-library" aria-label="Thư viện công thức của Bếp">
    <div className="kitchen-recipes-header">
      <div><strong>Công thức có sẵn của Bếp</strong>
        <small>Công thức do Bếp tự lưu, dùng lại cho nhiều món. Chọn công thức để tự điền thông tin.</small></div>
      <button type="button" className="dish-secondary" onClick={beginCreate}><Plus size={15}/> Tạo công thức</button>
    </div>
    {error && <p role="alert" className="kitchen-recipe-error"><AlertTriangle size={15}/>{error}</p>}
    {onSelect && <div className="kitchen-recipe-filterbar">
      <label>Bữa ăn <select value={filterMeal} onChange={event => setFilterMeal(event.target.value as BoardingMealType | '')}>
        <option value="">Tất cả bữa</option>{mealTypeOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select></label>
      <label>Nhóm lớp <select value={filterBand} onChange={event => setFilterBand(event.target.value as SchoolAgeBand | '')}>
        <option value="">Tất cả nhóm lớp</option>{AGE_BANDS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select></label>
      <label>Tìm công thức <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Tên công thức…" /></label>
    </div>}
    {!onSelect && recipes.length > 3 && <input className="kitchen-recipe-search" type="search" value={query}
      onChange={event => setQuery(event.target.value)} placeholder="Tìm công thức theo tên…" aria-label="Tìm công thức"/>}
    <p className="kitchen-recipe-count" role="status">Hiển thị {filtered.length}/{recipes.length} công thức của Bếp</p>
    <div className="kitchen-recipe-grid">
      {filtered.map(recipe => <article key={recipe.id} className="kitchen-recipe-card">
        <span className="kitchen-recipe-card-tag"><Leaf size={13}/> CÔNG THỨC CỦA BẾP</span>
        <strong>{recipe.name}</strong><p>{recipe.description}</p>
        <small>{recipe.ingredients.length} nguyên liệu · {AGE_BAND_LABEL(recipe.ageBand)}</small>
        <div className="kitchen-recipe-actions">
          {onSelect && <button type="button" onClick={() => onSelect(recipe)}>Dùng công thức →</button>}
          <button type="button" onClick={() => beginEdit(recipe)} aria-label={`Sửa công thức ${recipe.name}`}><Pencil size={15}/></button>
          <button type="button" disabled={busy} onClick={() => void remove(recipe)} aria-label={`Xóa công thức ${recipe.name}`}><Trash2 size={15}/></button>
        </div>
      </article>)}
      {!filtered.length && <div className="kitchen-recipe-empty">{recipes.length ? 'Không có công thức khớp bộ lọc. Hãy chọn Tất cả bữa / Tất cả nhóm lớp hoặc thay từ khóa.' : 'Thư viện Bếp chưa có công thức. Bấm Tạo công thức để lưu công thức đầu tiên.'}</div>}
    </div>
    {showForm && <div className="kitchen-recipe-overlay" onMouseDown={event => { if (event.target === event.currentTarget && !busy) setShowForm(false) }}>
      <section role="dialog" aria-modal="true" aria-label={editing ? 'Sửa công thức' : 'Tạo công thức mới'} className="kitchen-recipe-dialog">
        <div className="kitchen-recipes-header"><h3>{editing ? 'Sửa công thức' : 'Tạo công thức mới'}</h3>
          <button type="button" disabled={busy} onClick={() => setShowForm(false)} aria-label="Đóng"><X size={19}/></button></div>
        {!editing && <div className="kitchen-suggestion-picker">
          <button type="button" className="dish-secondary" onClick={() => setShowSuggestions(open => !open)} aria-expanded={showSuggestions}>
            <Lightbulb size={16}/> {showSuggestions ? 'Ẩn gợi ý công thức' : 'Gợi ý tạo công thức'}
          </button>
          <small>Gợi ý tham khảo theo bữa ăn và nhóm lớp, không phải AI. Không tự lưu.</small>
          {showSuggestions && <div className="kitchen-suggestion-results">
            {suggestions.map(suggestion => <button key={suggestion.id} type="button" onClick={() => applySuggestion(suggestion)}>
              <strong>{suggestion.title}</strong>
              <span>{suggestion.description}</span>
              <small>{suggestion.ingredients.length} nguyên liệu · Chọn để tự điền</small>
            </button>)}
            {!suggestions.length && <p>Chưa có mẫu tham khảo cho bữa ăn và nhóm lớp này.</p>}
          </div>}
        </div>}
        {suggestionNote && <p role="status" className="kitchen-recipe-hint">{suggestionNote}</p>}
        <label>Tên công thức <input value={name} maxLength={120} onChange={event => setName(event.target.value)} placeholder="Ví dụ: Cơm gà rau củ và canh"/></label>
        <label>Mô tả / cách chế biến <textarea value={description} maxLength={2000} rows={3} onChange={event => setDescription(event.target.value)}/></label>
        <div className="kitchen-recipe-two">
          <label>Bữa ăn <select value={selectedMeal} onChange={event => setSelectedMeal(event.target.value as BoardingMealType)}>
            {mealTypeOptions.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select></label>
          <label>Nhóm lớp <select value={selectedBand} onChange={event => setSelectedBand(event.target.value as SchoolAgeBand)}>
            {AGE_BANDS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select></label>
        </div>
        <div className="kitchen-recipe-ingredients"><strong>Nguyên liệu và định lượng / suất</strong>
          {rows.map((row, i) => <div key={row.key} className="kitchen-recipe-ingredient-row">
            <select aria-label={`Nguyên liệu ${i+1}`} value={row.ingredientId} onChange={event => setRows(items => items.map(item => item.key === row.key ? {...item, ingredientId: event.target.value} : item))}>
              <option value="">Chọn nguyên liệu chuẩn…</option>
              {eligible.map(item => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}
              {row.ingredientId && !eligible.some(item => item.id === row.ingredientId) &&
                <option value={row.ingredientId}>{byId.get(row.ingredientId)?.name ?? 'Nguyên liệu không còn khả dụng'}</option>}
            </select>
            <input aria-label={`Định lượng ${i+1}`} type="number" min="0.01" step="any" value={row.quantity} onChange={event => setRows(items => items.map(item => item.key === row.key ? {...item, quantity:event.target.value} : item))}/>
            <select aria-label={`Đơn vị ${i+1}`} value={row.unitCode} onChange={event => setRows(items => items.map(item => item.key === row.key ? {...item,unitCode:event.target.value as 'g'|'ml'} : item))}><option value="g">g</option><option value="ml">ml</option></select>
            <button type="button" aria-label="Xóa dòng" onClick={() => setRows(items => items.filter(item => item.key !== row.key))}><Trash2 size={15}/></button>
          </div>)}
          <button type="button" className="dish-secondary" onClick={() => setRows(items => [...items,newRow()])}><Plus size={15}/> Thêm nguyên liệu</button>
        </div>
        {error && <p role="alert" className="kitchen-recipe-error">{error}</p>}
        <div className="kitchen-recipe-dialog-actions">
          <button type="button" disabled={busy} onClick={() => setShowForm(false)}>Hủy</button>
          <button type="button" disabled={busy} className="dish-primary" onClick={() => void save()}><Check size={15}/>{busy ? 'Đang lưu…' : 'Lưu công thức'}</button>
        </div>
      </section>
    </div>}
  </section>
}
