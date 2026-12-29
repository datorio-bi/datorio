import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, Code2, Copy, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import { queryApi } from '@/api/queries'
import { apiErrorMessage } from '@/components/common/apiError'
import { confirmDialog } from '@/components/common/confirmStore'
import NumberInput from '@/components/common/NumberInput'
import OptionPicker from '@/components/reports/OptionPicker'
import { useDatasourceStore } from '@/components/sql/schemaStore'
import { extractSqlParams } from '@/components/sql/sqlText'
import SqlWorkbenchDialog from '@/components/sql/SqlWorkbenchDialog'
import { useDesignerStore } from '@/store/useDesignerStore'
import { copyText } from '@/utils/clipboard'
import { queryParameterValues } from '@/utils/designerParameters'
import { paramGroup, withParamGroup } from '@/utils/paramConfig'
import type { DesignerParameter, DesignerWidget, FilterControl } from '../model'
import { NumberField, Row, Segmented, Select, Toggle, control as controlClass, iconButton } from '../ui'
import { filterFor } from '../usedFilters'
import { widgetName } from '../widgetTypes'
import { useSuggestedDatasource } from '../settings/suggestedDatasource'
import { FILTER_KINDS, hasOptions, kindOf, placeholders, typedOptions, withKind, withTypedOptions } from './filterKinds'

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const OPTIONS_LIMIT = 1000

interface Props {
  parameter: DesignerParameter
  parameters: DesignerParameter[]
  usedBy: DesignerWidget[]
  onRemoved: () => void
}

/** All settings of one filter */
export default function FilterEditor({ parameter: p, parameters, usedBy, onRemoved }: Props) {
  const { t } = useTranslation()
  const { updateParameter, setParameters, selectWidget } = useDesignerStore.getState()
  const kind = kindOf(p)
  const update = (patch: Partial<DesignerParameter>) => updateParameter(p.key, patch)
  const groups = [...new Set(parameters.map(x => paramGroup(x.config)).filter(Boolean))]
  const options = useOptions(p, parameters)

  const remove = async () => {
    if (usedBy.length > 0 && !await confirmDialog({
      title: t('designer.filter_delete_title', { name: p.label || p.name }), message: t('designer.filter_delete_message', { count: usedBy.length }),
      confirmText: t('common.delete'), danger: true,
    })) return
    setParameters(useDesignerStore.getState().parameters.filter(x => x.key !== p.key))
    onRemoved()
  }

  return (
    <div className="px-3 pt-1 pb-3 space-y-3 border-t border-surface-200 dark:border-dark-surface-100">
      <div className="grid grid-cols-3 gap-1 pt-2" role="radiogroup" aria-label={t('designer.filter_kind')}>
        {FILTER_KINDS.map(({ kind: k, icon: Icon }) => (
          <button
            key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => update(withKind(p, k))}
            className={clsx('min-w-0 flex flex-col items-center gap-1 px-1 py-2 rounded-lg border text-[11px] leading-3 text-center', k === kind
              ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
              : 'border-surface-200 dark:border-dark-surface-100 text-slate-600 dark:text-slate-300 hover:border-brand-300 dark:hover:border-brand-700')}
          >
            <Icon className="w-4 h-4" /><span className="max-w-full break-words">{t(`designer.filter_kind.${k}`)}</span>
          </button>
        ))}
      </div>

      <Row label={t('designer.filter_label')}>
        <input value={p.label} onChange={e => update({ label: e.target.value })} placeholder={p.name} aria-label={t('designer.filter_label')} className={controlClass} />
      </Row>
      <NameField parameter={p} taken={parameters.filter(x => x.key !== p.key).map(x => x.name.trim())} />
      <Row label={t('designer.filter_group')} hint={t('designer.filter_group_hint')}>
        <input value={paramGroup(p.config)} onChange={e => update({ config: withParamGroup(p.config, e.target.value) })} list={`groups-${p.key}`} aria-label={t('designer.filter_group')} className={controlClass} />
        <datalist id={`groups-${p.key}`}>{groups.map(g => <option key={g} value={g} />)}</datalist>
      </Row>
      {hasOptions(kind) && <OptionsSource parameter={p} parameters={parameters} options={options} update={update} />}
      {kind === 'slider' && <SliderRange control={p.control!} onChange={control => update({ control })} />}
      <DefaultValue parameter={p} options={options.items} update={update} />
      {kind !== 'flag' && (
        <Toggle label={t('designer.filter_required')} hint={hasOptions(kind) ? t('designer.filter_required_hint') : undefined} checked={p.isRequired} onChange={isRequired => update({ isRequired })} />
      )}

      <div className="flex items-start gap-2 pt-2 border-t border-surface-200 dark:border-dark-surface-100 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex-1 min-w-0">
          {usedBy.length === 0 ? t('designer.filter_unused_hint') : (
            <>
              {t('designer.filter_used', { count: usedBy.length })}:{' '}
              {usedBy.map((w, i) => (
                <span key={w.id}>{i > 0 && ', '}<button type="button" onClick={() => selectWidget(w.id)} className="text-brand-600 dark:text-brand-400 hover:underline">{widgetName(w, t)}</button></span>
              ))}
            </>
          )}
        </div>
        <button type="button" onClick={() => void remove()} title={t('common.delete')} aria-label={t('common.delete')} className={clsx(iconButton, 'hover:text-red-600 dark:hover:text-red-400')}><Trash2 className="w-4 h-4" /></button>
      </div>
    </div>
  )
}

/** The name is taken when the typing is over: queries are linked by it */
function NameField({ parameter: p, taken }: { parameter: DesignerParameter; taken: string[] }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(p.name)
  const [seen, setSeen] = useState(p.name)
  if (p.name !== seen) { setSeen(p.name); setDraft(p.name) }
  const name = draft.trim()
  const error = name === p.name.trim() ? null : !NAME.test(name) ? t('designer.filter_name_invalid') : taken.includes(name) ? t('designer.filter_name_repeated', { name }) : null
  const commit = () => { if (!error && name !== p.name) useDesignerStore.getState().renameParameter(p.key, name) }
  const copy = async (text: string) => {
    if (await copyText(text)) toast.success(t('common.copied'), { id: 'copied' })
  }
  return (
    <div>
      <Row label={t('designer.filter_name')} hint={t('designer.filter_name_hint')}>
        <input
          value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} spellCheck={false} aria-label={t('designer.filter_name')} aria-invalid={!!error}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setDraft(p.name) }}
          className={clsx(controlClass, 'font-mono', error && 'border-red-400 dark:border-red-500')}
        />
      </Row>
      {error
        ? <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
        : (
          <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
            {t('designer.filter_in_query')}
            {placeholders(p).map(text => (
              <button key={text} type="button" onClick={() => void copy(text)} title={t('common.copy')} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm font-mono bg-surface-100 dark:bg-dark-surface-100 text-slate-700 dark:text-slate-200 hover:text-brand-600 dark:hover:text-brand-400">
                {text} <Copy className="w-3 h-3" />
              </button>
            ))}
          </p>
        )}
    </div>
  )
}

interface Options { items: string[]; loading: boolean; error?: string; cut: boolean; reload: () => void }

/** Values of a list: the typed ones, or the first column of its query run with the defaults of the other filters */
function useOptions(p: DesignerParameter, parameters: DesignerParameter[]): Options {
  const { t } = useTranslation()
  const [loaded, setLoaded] = useState<{ items: string[]; loading: boolean; error?: string; cut: boolean }>({ items: [], loading: false, cut: false })
  const [attempt, setAttempt] = useState(0)
  const sql = hasOptions(kindOf(p)) ? p.control?.optionsQuery.trim() ?? '' : ''
  const datasourceId = p.control?.datasourceId ?? null
  const others = parameters.filter(x => x.key !== p.key)
  const values = JSON.stringify(sql ? queryParameterValues(sql, others) : {})

  useEffect(() => {
    if (!sql || !datasourceId) { setLoaded({ items: [], loading: false, cut: false }); return }
    const controller = new AbortController()
    setLoaded(prev => ({ ...prev, loading: true, error: undefined }))
    queryApi.executeAdHoc({ datasourceId, sql, parameters: JSON.parse(values) as Record<string, unknown>, limit: OPTIONS_LIMIT }, controller.signal)
      .then(result => {
        const column = result.columns[0]?.name
        const items = result.rows.map(row => row[column]).filter(v => v !== null && v !== undefined && String(v).trim()).map(String)
        setLoaded({ items: [...new Set(items)], loading: false, cut: result.rows.length >= OPTIONS_LIMIT })
      })
      .catch(err => { if (!controller.signal.aborted) setLoaded({ items: [], loading: false, cut: false, error: apiErrorMessage(err, t('designer.preview_failed')) }) })
    return () => controller.abort()
  }, [sql, datasourceId, values, attempt, t])

  return { ...loaded, items: loaded.items.length > 0 ? loaded.items : typedOptions(p.config), reload: () => setAttempt(a => a + 1) }
}

function OptionsSource({ parameter: p, parameters, options, update }: {
  parameter: DesignerParameter; parameters: DesignerParameter[]; options: Options; update: (patch: Partial<DesignerParameter>) => void
}) {
  const { t } = useTranslation()
  const datasources = useDatasourceStore(s => s.items)
  const control = p.control
  const sql = control?.optionsQuery ?? ''
  const [source, setSource] = useState<'list' | 'sql'>(() => sql || (control?.datasourceId && typedOptions(p.config).length === 0) ? 'sql' : 'list')
  const [editing, setEditing] = useState(false)
  // The query taken away by a switch to a typed list comes back with the switch back
  const dropped = useRef<Pick<FilterControl, 'datasourceId' | 'optionsQuery'> | null>(null)
  const [text, setText] = useState(() => typedOptions(p.config).join('\n'))

  useEffect(() => { void useDatasourceStore.getState().load() }, [])

  const setControl = (patch: Partial<FilterControl>) => update({
    control: { controlType: 'DROPDOWN', datasourceId: null, optionsQuery: '', sliderMin: null, sliderMax: null, sliderStep: null, config: {}, ...control, ...patch },
  })
  const choose = (next: 'list' | 'sql') => {
    setSource(next)
    if (next === 'list') {
      dropped.current = { datasourceId: control?.datasourceId ?? null, optionsQuery: sql }
      setControl({ datasourceId: null, optionsQuery: '' })
    } else if (dropped.current) setControl(dropped.current)
  }
  const parents = extractSqlParams(sql).map(name => filterFor(name, parameters)?.label || name)
  const datasource = datasources.find(d => d.id === control?.datasourceId)
  const suggested = useSuggestedDatasource()

  return (
    <div data-setting className="space-y-2">
      <Row label={t('designer.filter_values_from')}>
        <Segmented label={t('designer.filter_values_from')} value={source} onChange={choose} choices={[{ value: 'list', label: t('designer.filter_values_list') }, { value: 'sql', label: 'SQL' }]} />
      </Row>
      {source === 'list' ? (
        <textarea
          value={text} rows={4} spellCheck={false} placeholder={t('designer.filter_values_placeholder')} aria-label={t('designer.filter_values_list')} className="input text-[13px] resize-y"
          onChange={e => {
            setText(e.target.value)
            update({ config: withTypedOptions(p.config, [...new Set(e.target.value.split('\n').map(s => s.trim()).filter(Boolean))]) })
          }}
        />
      ) : (
        <>
          <button
            type="button" onClick={() => setEditing(true)}
            className="w-full text-left rounded-lg border border-surface-300 dark:border-dark-surface-200 bg-surface-50 dark:bg-dark-surface-0/40 hover:border-brand-400 dark:hover:border-brand-500"
          >
            {sql.trim()
              ? <pre className="p-2 max-h-24 overflow-hidden text-xs leading-4 whitespace-pre-wrap break-words text-slate-700 dark:text-slate-300">{sql}</pre>
              : <span className="flex items-center gap-2 p-3 text-xs text-slate-500 dark:text-slate-400"><Code2 className="w-4 h-4" /> {t('designer.filter_sql_empty')}</span>}
            <span className="flex items-center gap-2 px-2 py-1.5 border-t border-surface-200 dark:border-dark-surface-100 text-xs text-slate-500 dark:text-slate-400">
              <span className="flex-1 truncate">{datasource?.name ?? t('designer.select_datasource_first')}</span>
              <span className="shrink-0 font-medium text-brand-600 dark:text-brand-400">{t('designer.open_sql_editor')}</span>
            </span>
          </button>
          {sql.trim() && (
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              {options.loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : options.error ? <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-500" /> : null}
              <span className={clsx('flex-1 min-w-0 break-words', options.error && 'text-red-600 dark:text-red-400')}>
                {options.loading ? t('common.loading') : options.error ?? t(options.cut ? 'designer.filter_values_cut' : 'designer.filter_values_count', { count: options.items.length })}
              </span>
              <button type="button" onClick={options.reload} title={t('common.refresh')} aria-label={t('common.refresh')} className={iconButton}><RefreshCw className="w-3.5 h-3.5" /></button>
            </div>
          )}
          {parents.length > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">{t('designer.filter_depends', { names: parents.join(', ') })}</p>}
        </>
      )}
      {editing && (
        <SqlWorkbenchDialog
          title={t('designer.filter_sql_title', { name: p.label || p.name })} sql={sql} datasourceId={control?.datasourceId ?? suggested} canChangeDatasource
          parameters={parameters.filter(x => x.key !== p.key).map(x => ({ name: x.name, label: x.label, paramType: x.paramType, value: x.defaultValue }))}
          onApply={(optionsQuery, datasourceId) => setControl({ optionsQuery, datasourceId })} onClose={() => setEditing(false)}
        />
      )}
    </div>
  )
}

function SliderRange({ control, onChange }: { control: FilterControl; onChange: (control: FilterControl) => void }) {
  const { t } = useTranslation()
  const field = (key: 'sliderMin' | 'sliderMax' | 'sliderStep', label: string, fallback: number) => (
    <label className="block min-w-0 text-xs text-slate-600 dark:text-slate-300">
      <span className="block mb-1">{label}</span>
      <NumberField value={control[key] ?? undefined} placeholder={String(fallback)} onChange={v => onChange({ ...control, [key]: v ?? null })} />
    </label>
  )
  return (
    <div data-setting className="grid grid-cols-3 gap-2">
      {field('sliderMin', t('interactive.control.min'), 0)}
      {field('sliderMax', t('interactive.control.max'), 100)}
      {field('sliderStep', t('interactive.control.step'), 1)}
    </div>
  )
}

const DATE_TOKENS = ['__today__', '__start_of_month__', '__start_of_year__', '__end_of_year__'] as const

/** A date that moves with the calendar, or a fixed one */
function DateDefault({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const { t } = useTranslation()
  const token = value.trim().toLowerCase().replace(/^\$\{(.*)\}$/, '__$1__')
  const [fixed, setFixed] = useState(false)
  const known = token === '' ? (fixed ? 'fixed' : 'none') : DATE_TOKENS.find(x => x === token || x === `__${token}__`) ?? 'fixed'
  return (
    <div className="space-y-1">
      <Select
        label={label} value={known}
        onChange={next => {
          setFixed(next === 'fixed')
          onChange(next === 'none' || next === 'fixed' ? '' : next)
        }}
        choices={[
          { value: 'none', label: t('designer.date_default.none') },
          ...DATE_TOKENS.map(x => ({ value: x, label: t(`designer.date_default.${x.replace(/__/g, '')}`) })),
          { value: 'fixed', label: t('designer.date_default.fixed') },
        ]}
      />
      {known === 'fixed' && <input type="date" value={/^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? ''} onChange={e => onChange(e.target.value)} aria-label={label} className={clsx(controlClass, 'dark:[color-scheme:dark]')} />}
    </div>
  )
}

function DefaultValue({ parameter: p, options, update }: { parameter: DesignerParameter; options: string[]; update: (patch: Partial<DesignerParameter>) => void }) {
  const { t } = useTranslation()
  const kind = kindOf(p)
  const label = t('designer.filter_default')
  const set = (defaultValue: string) => update({ defaultValue })
  if (kind === 'flag') return <Toggle label={t('designer.filter_default_on')} checked={p.defaultValue === 'true'} onChange={on => set(on ? 'true' : 'false')} />
  if (kind === 'period') {
    const [from = '', to = ''] = p.defaultValue.split(',')
    const range = (a: string, b: string) => set(a || b ? `${a},${b}` : '')
    return (
      <>
        <Row label={t('designer.filter_default_from')}><DateDefault label={t('designer.filter_default_from')} value={from} onChange={v => range(v, to)} /></Row>
        <Row label={t('designer.filter_default_to')}><DateDefault label={t('designer.filter_default_to')} value={to} onChange={v => range(from, v)} /></Row>
      </>
    )
  }
  return (
    <Row label={label} hint={kind === 'date' ? t('designer.filter_default_date_hint') : undefined} stacked={kind === 'multi'}>
      {kind === 'date' ? <DateDefault label={label} value={p.defaultValue} onChange={set} />
        : kind === 'multi' ? <OptionPicker multiple options={options} value={p.defaultValue.split(',').map(s => s.trim()).filter(Boolean)} onChange={next => set(next.join(','))} emptyLabel={t('common.all')} ariaLabel={label} />
          : hasOptions(kind) ? <OptionPicker options={options} value={p.defaultValue ? [p.defaultValue] : []} onChange={next => set(next[0] ?? '')} emptyLabel={t(p.isRequired ? 'designer.filter_first_value' : 'common.all')} ariaLabel={label} />
            : p.paramType === 'NUMBER' ? <NumberInput value={p.defaultValue} onChange={v => { if (v !== p.defaultValue) set(v) }} className={controlClass} />
              : <input value={p.defaultValue} onChange={e => set(e.target.value)} aria-label={label} className={controlClass} />}
    </Row>
  )
}
