package com.datorio.service

import com.datorio.config.AppMetrics
import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import tools.jackson.core.JacksonException
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import org.slf4j.LoggerFactory
import org.springframework.data.domain.PageRequest
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.support.TransactionTemplate
import java.time.Instant

/**
 * Server-side report rendering engine.
 *
 * For each widget in a report:
 * 1. Resolve the data source (from widget or saved query)
 * 2. Map report parameters → query parameters
 * 3. Execute the query via SavedQueryService
 * 4. Return data alongside chart/table config for the frontend to render
 */
@Service
class ReportRenderService(
    private val reportRepo: ReportRepository,
    private val widgetRepo: ReportWidgetRepository,
    private val layerRepo: ChartLayerRepository,
    private val savedQueryService: SavedQueryService,
    private val scriptService: ScriptService,
    private val calculatedFields: CalculatedFieldService,
    private val snapshotRepo: ReportSnapshotRepository,
    private val objectMapper: ObjectMapper,
    private val liveDataService: LiveDataService,
    private val metrics: AppMetrics,
    txManager: PlatformTransactionManager
) {
    private val log = LoggerFactory.getLogger(javaClass)
    private val readTx = TransactionTemplate(txManager).apply { isReadOnly = true }

    private class RenderPlan(
        val report: Report, val parameters: Map<String, Any?>, val widgets: List<ReportWidget>, val layers: Map<Long, List<ChartLayer>>
    )

    /**
     * Render a full report: execute all visible widget queries and return data.
     *
     * Not transactional: the definition is read in a short transaction, and the queries run after it, so a
     * long query does not hold a connection of the metadata pool. With [useCache] the results may come from
     * the query cache, when it is on. The [excludedWidgets] are hidden from the reader and are not run.
     */
    fun renderReport(
        reportId: Long, request: RenderReportRequest, username: String, useCache: Boolean = false,
        excludedWidgets: Set<Long> = emptySet()
    ): RenderReportResponse {
        val startMs = System.currentTimeMillis()

        // Each visible widget, or only the requested ones
        val requestedIds = request.widgetIds?.toSet()
        val plan = readTx.execute {
            val report = reportRepo.findById(reportId)
                .orElseThrow { NoSuchElementException("Report not found: $reportId") }
            val widgets = widgetRepo.findByReportIdOrderBySortOrder(reportId)
                .filter { it.isVisible && (requestedIds == null || it.id in requestedIds) && it.id !in excludedWidgets }
            val charts = widgets.filter { it.widgetType == WidgetType.CHART }.map { it.id }
            val layers = if (charts.isEmpty()) emptyList() else layerRepo.findByWidgetIdInOrderBySortOrder(charts)
            RenderPlan(
                report, resolveParameters(report, request.parameters), widgets,
                layers.filter { it.queryId != null || (it.datasourceId != null && !it.rawSql.isNullOrBlank()) }.groupBy { it.widgetId }
            )
        }
        val report = plan.report
        val resolvedParams = plan.parameters
        val renderedWidgets = plan.widgets.map { widget ->
            renderWidget(widget, plan.layers[widget.id].orEmpty(), resolvedParams, username, useCache)
        }

        val totalMs = System.currentTimeMillis() - startMs
        metrics.reportRendered(totalMs)
        if (requestedIds == null) {
            log.info("Rendered report '{}' (id={}) with {} widgets in {}ms",
                report.name, reportId, renderedWidgets.size, totalMs)
        } else {
            log.info("Rendered report '{}' (id={}) widgets {} in {}ms",
                report.name, reportId, renderedWidgets.map { it.widgetId }, totalMs)
        }

        val response = RenderReportResponse(
            reportId = report.id,
            reportName = report.name,
            parameters = resolvedParams,
            widgets = renderedWidgets,
            executionMs = totalMs
        )

        // Push to live subscribers on a full render only: a page rendering widget by widget would send one event per widget
        if (requestedIds == null) {
            try { liveDataService.notifyReportUpdate(reportId, response) } catch (_: Exception) {}
        }

        return response
    }

    /** A saved snapshot and the data it was made of; no data when the render failed. */
    class SnapshotRender(val snapshot: ReportSnapshot, val result: RenderReportResponse?)

    /**
     * Render and save a snapshot (for scheduling or manual snapshots). A failed render is saved as well.
     */
    fun renderAndSnapshot(reportId: Long, params: Map<String, Any?>, username: String,
                          scheduleId: Long? = null, outputFormat: OutputFormat = OutputFormat.JSON,
                          createdBy: Long? = null): SnapshotRender {
        val startMs = System.currentTimeMillis()
        var result: RenderReportResponse? = null
        var error: String? = null
        try {
            result = renderReport(reportId, RenderReportRequest(params), username)
        } catch (e: Exception) {
            log.error("Failed to render report {} for snapshot: {}", reportId, e.message)
            error = e.message ?: e.javaClass.simpleName
        }
        val snapshot = snapshotRepo.save(ReportSnapshot(
            reportId = reportId,
            scheduleId = scheduleId,
            parameters = objectMapper.writeValueAsString(params),
            resultData = result?.let { objectMapper.writeValueAsString(it) } ?: "{}",
            outputFormat = outputFormat,
            status = if (error == null) "SUCCESS" else "ERROR",
            executionMs = System.currentTimeMillis() - startMs,
            errorMessage = error,
            createdBy = createdBy
        ))
        return SnapshotRender(snapshot, result)
    }

    /**
     * Get the latest snapshot for a report.
     */
    fun getLatestSnapshot(reportId: Long): SnapshotResponse? {
        val page = snapshotRepo.findLatestByReportId(reportId, PageRequest.of(0, 1))
        return page.content.firstOrNull()?.let { toSnapshotResponse(it) }
    }

    /**
     * List snapshots for a report.
     */
    fun listSnapshots(reportId: Long, page: Int = 0, size: Int = 20): List<SnapshotResponse> {
        return snapshotRepo.findByReportIdOrderByCreatedAtDesc(reportId, PageRequest.of(page, size))
            .content.map { toSnapshotResponse(it) }
    }

    // ── Internal helpers ──

    private fun resolveParameters(report: Report, provided: Map<String, Any?>): Map<String, Any?> {
        val resolved = mutableMapOf<String, Any?>()

        for (param in report.parameters) {
            val value = provided[param.name]
            if (value != null) {
                // A multi-select arrives as the string "a,b": report SQL splits it, e.g. splitByChar(',', :p)
                resolved[param.name] = value
            } else if (param.defaultValue != null) {
                resolved[param.name] = resolveDefaultValue(param)
            } else if (param.isRequired) {
                throw IllegalArgumentException("Missing required parameter: '${param.name}'")
            }
        }

        // Pass through any extra params not defined in the report
        for ((key, value) in provided) {
            if (key !in resolved) {
                resolved[key] = value
            }
        }

        return resolved
    }

    private fun resolveDefaultValue(param: ReportParameter): Any? = ParameterDefaults.resolve(param.defaultValue)

    companion object {
        private const val MAX_WIDGET_ROWS = 10000

        // Widgets that never have a data source attached. TEXT used to be in
        // this set but TEXT widgets can carry placeholder syntax in their
        // body and need their bound query executed for {column:format}
        // interpolation to work in view mode - so TEXT now goes through the
        // normal render path; without a source it has no data.
        private val NON_DATA_WIDGETS = setOf(
            WidgetType.IMAGE, WidgetType.BUTTON,
            WidgetType.WEBPAGE, WidgetType.SPACER, WidgetType.DIVIDER
        )
    }

    /** The [layers] are the series of the chart that have their own query. */
    private fun renderWidget(
        widget: ReportWidget, layers: List<ChartLayer>, reportParams: Map<String, Any?>, username: String, useCache: Boolean
    ): RenderedWidget {
        val rendered = RenderedWidget(
            widgetId = widget.id, widgetType = widget.widgetType,
            title = widget.title, body = widget.body,
            chartConfig = widget.chartConfig,
            position = widget.position, style = widget.style,
            data = null
        )
        if (widget.widgetType in NON_DATA_WIDGETS) return rendered

        return try {
            val params = mapParams(widget.paramMapping, reportParams)
            val result = runQuery(widget.queryId, widget.datasourceId, widget.rawSql, params, username, useCache)
            rendered.copy(
                data = result?.let { calculatedFields.addTo(transformed(widget, it.data, params, username), widget.chartConfig, it.types, params) },
                layerData = layers.associate { it.id to layerData(it, params, username, useCache) }.ifEmpty { null }
            )
        } catch (e: Exception) {
            log.warn("Widget {} (id={}) failed: {}", widget.title ?: widget.widgetType, widget.id, e.message)
            rendered.copy(error = e.message)
        }
    }

    private fun transformed(widget: ReportWidget, data: WidgetData, params: Map<String, Any?>, username: String): WidgetData {
        val scriptId = try {
            objectMapper.readTree(widget.chartConfig)?.get("transformScriptId")?.takeIf { it.isIntegralNumber }?.asLong()
        } catch (_: JacksonException) { null } ?: return data
        return scriptService.transform(scriptId, data, params, username)
    }

    private fun layerData(layer: ChartLayer, widgetParams: Map<String, Any?>, username: String, useCache: Boolean): WidgetData = try {
        runQuery(layer.queryId, layer.datasourceId, layer.rawSql, mapParams(layer.paramMapping, widgetParams), username, useCache)!!.data
    } catch (e: Exception) {
        // Without one of its series the chart would look complete
        throw IllegalStateException("${layer.label?.ifBlank { null } ?: layer.name}: ${e.message}", e)
    }

    /**
     * Report parameters under the names the query knows. The mapping is a JSON like
     * {"dateFrom": "reportStartDate"}: names of the query to names of the report. All report parameters are
     * passed as well, so :param in the SQL always resolves.
     */
    private fun mapParams(paramMapping: String, reportParams: Map<String, Any?>): Map<String, Any?> {
        val mapping: Map<String, String> = try {
            objectMapper.readValue(paramMapping)
        } catch (_: JacksonException) {
            emptyMap()
        }
        return reportParams + mapping.filterValues { it in reportParams }.mapValues { reportParams[it.value] }
    }

    /** Rows and the types of their columns as the database names them */
    private class TypedData(val data: WidgetData, val types: Map<String, String>)

    /** The rows of a saved query or, without one, of the own SQL; null when neither is set. */
    private fun runQuery(
        queryId: Long?, datasourceId: Long?, sql: String?, params: Map<String, Any?>, username: String, useCache: Boolean
    ): TypedData? {
        val startMs = System.currentTimeMillis()
        val result = when {
            queryId != null -> savedQueryService.executeSavedQuery(
                queryId = queryId, parameters = params, limit = MAX_WIDGET_ROWS,
                username = username, ipAddress = "system", useCache = useCache
            )
            sql != null && datasourceId != null -> savedQueryService.executeAdHocQuery(
                QueryExecuteRequest(datasourceId = datasourceId, sql = sql, parameters = params, limit = MAX_WIDGET_ROWS),
                username = username, ipAddress = "system", useCache = useCache
            )
            else -> return null
        }
        val data = WidgetData(
            columns = result.columns.map { it.name }, rows = result.rows, rowCount = result.rowCount,
            executionMs = System.currentTimeMillis() - startMs, truncated = result.truncated
        )
        return TypedData(data, result.columns.associate { it.name to it.type })
    }

    private fun toSnapshotResponse(s: ReportSnapshot) = SnapshotResponse(
        id = s.id, reportId = s.reportId, scheduleId = s.scheduleId,
        parameters = s.parameters, outputFormat = s.outputFormat,
        status = s.status, executionMs = s.executionMs,
        errorMessage = s.errorMessage, createdBy = s.createdBy,
        createdAt = s.createdAt
    )
}
