import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Loader2 } from 'lucide-react'
import axios from 'axios'
import clsx from 'clsx'
import { calculatedFieldApi, type CalculatedField, type EvaluatedField, type FormulaFunction } from '@/api/calculatedFields'
import { apiErrorMessage } from '@/components/common/apiError'
import { formatNumber } from '@/components/common/dates'
import Field from '@/components/common/Field'
import Modal from '@/components/common/Modal'
import { isNumericType } from '@/components/sql/cells'
import type { WidgetData } from '@/types'
import { sumNumbers, toFiniteNumber } from '@/utils/toFiniteNumber'
import type { FormulaNames } from './formulaCompletion'
import FormulaEditor, { type FormulaEditorHandle } from './FormulaEditor'
import { formulaErrorText, formulaNoteText, functionText } from './formulaMessages'
import FormulaReference, { CALCULATED } from './FormulaReference'
import { columnRef, columnsIn, evaluationTable, fieldsUsedBy, functionAt } from './formulaText'

interface Props {
  /** The field that is changed; without it a new one is made, starting with `draft` */
  field?: CalculatedField
  draft?: CalculatedField
  /** All calculated fields of the widget */
  fields: CalculatedField[]
  /** Rows of the query without the calculated fields */
  data: WidgetData
  types: Record<string, string>
  filters: FormulaNames['filters']
  /** Values of the filters by the names a formula may use */
  parameters: Record<string, unknown>
  /** The rows are only the first ones of the query */
  sample: boolean
  /** The widget has a row of totals */
  totals: boolean
  onSave: (field: CalculatedField, result: EvaluatedField) => void
  onClose: () => void
}

interface Checked { formula: string; results?: EvaluatedField[]; failure?: string }

const CHECK_DELAY_MS = 250
const SHOWN_ROWS = 50

/** Name and formula of a calculated field with the result for the rows of the widget */
export default function FormulaDialog({ field, draft, fields, data, types, filters, parameters, sample, totals, onSave, onClose }: Props) {
  const { t } = useTranslation()
  const start = field ?? draft
  const [name, setName] = useState(start?.name ?? '')
  const [formula, setFormula] = useState(start?.formula ?? '')
  const [cursor, setCursor] = useState(formula.length)
  const [checked, setChecked] = useState<Checked | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [functions, setFunctions] = useState<FormulaFunction[]>([])
  const editor = useRef<FormulaEditorHandle>(null)

  useEffect(() => {
    let current = true
    calculatedFieldApi.functions().then(list => { if (current) setFunctions(list) }, () => undefined)
    return () => { current = false }
  }, [])

  const others = useMemo(() => fields.filter(f => f.name !== field?.name), [fields, field])
  const names = useMemo<FormulaNames>(() => ({
    columns: [...data.columns.map(c => ({ name: c, kind: types[c] })), ...others.map(f => ({ name: f.name, kind: CALCULATED }))], filters, functions,
  }), [data.columns, types, others, filters, functions])

  const trimmed = name.trim()
  const nameError = !trimmed ? t('formula.error.name_empty')
    : names.columns.some(c => c.name === trimmed) ? t('formula.error.name_taken', { name: trimmed }) : undefined

  // A new field has no name for the others yet, any free one will do for the check
  const own = useMemo(() => {
    let free = field?.name ?? 'result'
    while (names.columns.some(c => c.name === free)) free += '_'
    return free
  }, [field, names])

  const check = async (text: string, signal?: AbortSignal): Promise<Checked> => {
    const edited = { name: own, formula: text }
    const used = fieldsUsedBy([text], [...others, edited]).filter(f => f !== edited)
    try {
      const results = await calculatedFieldApi.evaluate({
        ...evaluationTable(data, types, [text, ...used.map(f => f.formula)]), fields: [...used, edited], parameters,
      }, signal)
      return { formula: text, results }
    } catch (e) {
      if (axios.isCancel(e)) throw e
      return { formula: text, failure: apiErrorMessage(e, t('formula.check_failed')) }
    }
  }
  const checkRef = useRef(check)
  useEffect(() => { checkRef.current = check })

  useEffect(() => {
    if (!formula.trim()) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      checkRef.current(formula, controller.signal).then(setChecked, () => undefined)
    }, CHECK_DELAY_MS)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [formula])

  const blank = !formula.trim()
  const upToDate = !blank && checked?.formula === formula
  // The last results stay on the screen while the next ones are on the way
  const result = blank ? undefined : checked?.results?.find(r => r.name === own)
  const error = upToDate ? result?.error : undefined
  // A word that is still being typed is not a mistake yet
  const typing = !!error && !attempted && (error.code === 'unfinished' || cursor >= error.from && cursor <= error.to && /^[)\]'"\s]*$/.test(formula.slice(cursor, error.to)))
  const errorRange = useMemo(() => error && !typing ? { from: error.from, to: error.to } : null, [error, typing])
  const help = functions.find(f => f.name === functionAt(formula, cursor))

  const submit = async () => {
    setAttempted(true)
    if (nameError || blank || saving) return
    setSaving(true)
    const done = upToDate && checked.results ? checked : await check(formula)
    setSaving(false)
    setChecked(done)
    const answer = done.results?.find(r => r.name === own)
    if (answer?.values) onSave({ name: trimmed, formula: formula.trim() }, answer)
    else editor.current?.focus()
  }

  const numeric = data.columns.filter(c => isNumericType(types[c])).map(columnRef)
  const example = numeric.length > 1 ? `${numeric[numeric.length - 1]} / ${numeric[numeric.length - 2]}`
    : numeric.length === 1 ? `ROUND(${numeric[0]}, 2)` : data.columns.length > 0 ? `UPPER(${columnRef(data.columns[0])})` : '1 + 2'

  return (
    <Modal
      size="xl" title={t(field ? 'formula.field' : 'formula.new_title')} onClose={onClose} onSubmit={() => void submit()}
      dirty={name !== (field?.name ?? '') || formula !== (field?.formula ?? '')}
      footer={(
        <>
          <button type="button" onClick={onClose} className="btn-secondary">{t('common.cancel')}</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving && <Loader2 className="w-4 h-4 animate-spin" />} {t('common.save')}</button>
        </>
      )}
    >
      <div className="grid md:grid-cols-[minmax(0,1fr)_19rem] gap-4 md:h-[min(36rem,calc(100vh-15rem))]">
        <div className="flex flex-col gap-3 min-w-0 min-h-0">
          <Field label={t('common.name')} error={attempted ? nameError : undefined}>
            <input value={name} onChange={e => setName(e.target.value)} placeholder={t('formula.name_placeholder')} maxLength={200} className="input" />
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">{t('formula.formula')}</p>
            <FormulaEditor
              ref={editor} value={formula} onChange={setFormula} onCursor={setCursor} onSubmit={() => void submit()} names={names} errorRange={errorRange}
              label={t('formula.formula')} placeholder={t('formula.placeholder', { example })} autoFocus={!!start} className="h-28 resize-y"
            />
            <div className="mt-1.5 min-h-9 space-y-1 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
              {blank && attempted && <p data-field-error className="text-red-600 dark:text-red-400">{t('formula.error.empty')}</p>}
              {error && (typing
                ? <p>{formulaErrorText(error)}</p>
                : <p data-field-error className="text-red-600 dark:text-red-400 break-words">{formulaErrorText(error)}</p>)}
              {upToDate && checked.failure && <p data-field-error className="text-red-600 dark:text-red-400">{checked.failure}</p>}
              {upToDate && result?.notes.map(note => (
                <p key={note.code} className="flex gap-1.5 text-amber-700 dark:text-amber-400"><AlertTriangle className="w-3.5 h-3.5 mt-px shrink-0" /> <span className="min-w-0 break-words">{formulaNoteText(note)}</span></p>
              ))}
              {help && <p><span dir="ltr" className="font-mono text-violet-700 dark:text-violet-300">{help.signature}</span> - {functionText(help.name)} <span dir="ltr" className="font-mono text-slate-400 dark:text-slate-500">{help.example}</span></p>}
              {!help && blank && !attempted && <p>{t('formula.hint')}</p>}
            </div>
          </div>
          <Results data={data} formula={formula} name={trimmed || t('formula.result')} results={checked?.results ?? []} result={result} stale={!blank && !upToDate} sample={sample} totals={totals} />
        </div>
        <div className="h-80 md:h-auto min-h-0">
          <FormulaReference
            names={names} onColumn={c => editor.current?.insertColumn(c)} onFilter={f => editor.current?.insertFilter(f)} onFunction={f => editor.current?.insertFunction(f)}
          />
        </div>
      </div>
    </Modal>
  )
}

const areNumbers = (cells: unknown[]) => {
  const known = cells.filter(v => v !== null && v !== undefined && v !== '')
  return known.length > 0 && known.every(v => toFiniteNumber(v) !== null)
}

/** The columns that the formula reads, next to what it gives */
function Results({ data, formula, name, results, result, stale, sample, totals }: {
  data: WidgetData; formula: string; name: string; results: EvaluatedField[]; result: EvaluatedField | undefined; stale: boolean; sample: boolean; totals: boolean
}) {
  const { t } = useTranslation()
  const { columns, rows } = data
  const named = columnsIn(formula).filter(c => columns.includes(c) || results.some(r => r.name === c && r !== result && r.values))
  const shown = named.length > 0 ? named : columns.slice(0, 3)
  const cellsOf = (column: string) => results.find(r => r.name === column && r !== result)?.values ?? rows.map(r => r[column])
  const table = shown.map(column => { const cells = cellsOf(column); return { column, cells, right: areNumbers(cells) } })
  const values = result?.values
  const right = !!values && areNumbers(values)
  const total = !totals || !right ? null
    : result.additive ? sumNumbers(values.flatMap(v => toFiniteNumber(v) ?? [])) : toFiniteNumber(result.total)

  return (
    <div className="flex-1 min-h-40 flex flex-col">
      <div className="flex items-baseline justify-between gap-3 mb-1.5">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{t('formula.result')}</p>
        {sample && <p className="text-xs text-slate-400 dark:text-slate-500">{t('formula.sample', { rows: formatNumber(rows.length) })}</p>}
      </div>
      <div className={clsx('flex-1 min-h-0 max-md:max-h-72 overflow-auto rounded-lg border border-surface-200 dark:border-dark-surface-100 transition-opacity', stale && 'opacity-60')}>
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-surface-50 dark:bg-dark-surface-100">
            <tr>
              {table.map(c => <th key={c.column} className={clsx('px-3 py-1.5 font-medium whitespace-nowrap text-slate-500 dark:text-slate-400', c.right ? 'text-right' : 'text-left')}>{c.column}</th>)}
              <th className={clsx('px-3 py-1.5 font-semibold whitespace-nowrap text-brand-700 dark:text-brand-300 bg-brand-50 dark:bg-brand-900/30', right ? 'text-right' : 'text-left')}>{name}</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, SHOWN_ROWS).map((_, i) => (
              <tr key={i} className="border-t border-surface-100 dark:border-dark-surface-100">
                {table.map(({ column, cells }) => <Cell key={column} value={cells[i]} />)}
                {values ? <Cell value={values[i]} strong /> : <td className="bg-brand-50/50 dark:bg-brand-900/10" />}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={shown.length + 1} className="px-3 py-4 text-center text-slate-400">{t('common.no_data')}</td></tr>}
          </tbody>
          {total !== null && (
            <tfoot className="sticky bottom-0 bg-surface-50 dark:bg-dark-surface-100 font-semibold">
              <tr>
                <td colSpan={shown.length} className="px-3 py-1.5 text-slate-500 dark:text-slate-400">{t('common.total')}</td>
                <Cell value={total} strong />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

function Cell({ value, strong }: { value: unknown; strong?: boolean }) {
  const text = value === null || value === undefined ? null : typeof value === 'object' ? JSON.stringify(value) : String(value)
  const number = toFiniteNumber(value)
  // Rounded for the eye only, the exact value is in the tooltip
  const short = number !== null && /\.\d{5,}/.test(text!) ? formatNumber(number, 4) : text
  return (
    <td title={text ?? undefined} className={clsx('px-3 py-1 max-w-56 truncate', number !== null && 'text-right tabular-nums', strong ? 'bg-brand-50/50 dark:bg-brand-900/10 text-slate-800 dark:text-white' : 'text-slate-600 dark:text-slate-300')}>
      {short ?? <span className="text-slate-300 dark:text-slate-600">null</span>}
    </td>
  )
}
