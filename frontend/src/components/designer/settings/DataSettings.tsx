import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { queryApi } from '@/api/queries'
import { scriptApi } from '@/api/scripts'
import { usePermissions } from '@/components/auth/usePermissions'
import { apiErrorMessage } from '@/components/common/apiError'
import SearchSelect from '@/components/common/SearchSelect'
import { useDesignerStore } from '@/store/useDesignerStore'
import type { QueryResult, SavedQueryListItem, ScriptSummary } from '@/types'
import { hasData, hasOwnSql, type DesignerWidget } from '../model'
import { scriptOf, usePreviews, type Preview } from '../previewStore'
import { Row, Section, Segmented, Select } from '../ui'
import { sqlOf, useQueryTexts } from '../usedFilters'
import CalculatedFields from './CalculatedFields'
import { suggestedFields } from './chartFields'
import SqlSource, { PreviewState } from './SqlSource'

/** Where the widget takes its data from */
export default function DataSettings({ widget, preview }: { widget: DesignerWidget; preview: Preview | undefined }) {
  const { t } = useTranslation()
  const texts = useQueryTexts(s => s.texts)
  const { updateWidget } = useDesignerStore.getState()
  const [source, setSource] = useState<'query' | 'sql'>(widget.queryId && !hasOwnSql(widget) ? 'query' : 'sql')
  const [queries, setQueries] = useState<SavedQueryListItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (source !== 'query' || queries) return
    let current = true
    queryApi.listAll().then(list => { if (current) setQueries(list) }, e => { if (current) { setQueries([]); setError(apiErrorMessage(e, t('queries.failed_load'))) } })
    return () => { current = false }
  }, [source, queries, t])

  const sql = sqlOf(widget, texts)
  const datasourceId = hasOwnSql(widget) ? widget.datasourceId : queries?.find(q => q.id === widget.queryId)?.datasourceId ?? widget.datasourceId

  const chooseQuery = async (id: number) => {
    setError(null)
    // The text comes first: the filters of the query are linked together with it
    try { await useQueryTexts.getState().load(id) } catch (e) { setError(apiErrorMessage(e, t('queries.failed_load'))); return }
    updateWidget(widget.id, { queryId: id, datasourceId: null, rawSql: '' })
  }
  const apply = (rawSql: string, id: number | null, result?: QueryResult) => {
    const columns = result?.columns.map(c => c.name) ?? []
    const script = scriptOf(widget)
    const suggested = result && !script ? suggestedFields(widget.widgetType, widget.chartConfig, columns, result.rows) : {}
    updateWidget(widget.id, { rawSql, datasourceId: id, queryId: null, ...(Object.keys(suggested).length > 0 ? { chartConfig: { ...widget.chartConfig, ...suggested } } : {}) })
    const next = useDesignerStore.getState().widgets.find(w => w.id === widget.id)
    if (result && !script && next && hasOwnSql(next)) usePreviews.getState().put(next, rawSql, useDesignerStore.getState().parameters, result)
    setSource('sql')
  }

  return (
    <>
      <Section id="data" title={t('designer.section_source')} defaultOpen>
        <Row label={t('designer.data_source')} stacked unlabelled>
          <Segmented
            label={t('designer.data_source')} value={source} onChange={setSource}
            choices={[{ value: 'sql', label: t('designer.own_sql') }, { value: 'query', label: t('designer.saved_query') }]}
          />
        </Row>
        {source === 'query' && (
          <SearchSelect
            value={hasOwnSql(widget) ? null : widget.queryId} loading={!queries} emptyText={error ?? undefined} placeholder={t('designer.choose_query')} ariaLabel={t('designer.saved_query')} className="h-8 py-0 text-[13px]"
            options={(queries ?? []).map(q => ({ value: q.id, label: q.name, hint: q.datasourceName }))} onChange={id => void chooseQuery(id)}
          />
        )}
        {(source === 'sql' || (widget.queryId && !hasOwnSql(widget))) && (
          <SqlSource
            title={widget.title || t(`widgets.type.${widget.widgetType.toLowerCase()}`)} sql={sql} datasourceId={datasourceId}
            action={t(widget.queryId && !hasOwnSql(widget) ? 'designer.edit_as_own_sql' : 'designer.open_sql_editor')} onApply={apply}
          />
        )}
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {hasData(widget) && <TransformScript widget={widget} />}
        {hasData(widget) && <PreviewState source={widget} preview={preview} />}
      </Section>
      {hasData(widget) && <CalculatedFields widget={widget} preview={preview} />}
    </>
  )
}

/** The list of the last widget, shown until the new one comes */
let lastScripts: ScriptSummary[] = []

/** A script that changes the rows of the query before the widget shows them */
function TransformScript({ widget }: { widget: DesignerWidget }) {
  const { t } = useTranslation()
  const can = usePermissions()
  const manage = can('SCRIPT_MANAGE')
  const [scripts, setScripts] = useState(lastScripts)
  useEffect(() => {
    if (!manage) return
    let current = true
    scriptApi.list({ type: 'TRANSFORM', size: 200 }).then(page => {
      lastScripts = page.content.filter(s => s.isActive)
      if (current) setScripts(lastScripts)
    }, () => undefined)
    return () => { current = false }
  }, [manage])

  const chosen = scriptOf(widget)
  if (scripts.length === 0 && !chosen) return null
  const choices = scripts.map(s => ({ value: String(s.id), label: s.name }))
  if (chosen && !scripts.some(s => s.id === chosen)) choices.unshift({ value: String(chosen), label: `#${chosen}` })
  return (
    <Row label={t('designer.transform_script')} hint={t('designer.transform_script_hint')}>
      <Select
        label={t('designer.transform_script')} value={chosen ? String(chosen) : ''} choices={[{ value: '', label: t('common.none') }, ...choices]}
        onChange={id => useDesignerStore.getState().setConfig(widget.id, { transformScriptId: id ? Number(id) : undefined })}
      />
    </Row>
  )
}
