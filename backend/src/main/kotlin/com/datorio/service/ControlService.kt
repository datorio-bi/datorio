package com.datorio.service

import com.datorio.datasource.ConnectionManager
import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import com.datorio.query.ReadOnlySql
import com.datorio.query.SqlIdentifiers
import com.datorio.query.compiler.ParameterResolver
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

@Service
class ControlService(
    private val filterConfigRepo: GlobalFilterConfigRepository,
    private val paramControlRepo: ParameterControlRepository,
    private val dataSourceRepository: DataSourceRepository,
    private val connectionManager: ConnectionManager,
    private val objectMapper: ObjectMapper
) {
    private val log = LoggerFactory.getLogger(javaClass)

    // ═══════════════════════════════════════════
    //  Global Filter Config
    // ═══════════════════════════════════════════

    fun getFiltersForReport(reportId: Long): List<GlobalFilterConfigResponse> =
        filterConfigRepo.findByReportId(reportId).map { it.toResponse() }

    fun getActiveFilters(reportId: Long): List<GlobalFilterConfigResponse> =
        filterConfigRepo.findByReportIdAndIsEnabledTrue(reportId).map { it.toResponse() }

    fun getFilterSources(reportId: Long): List<GlobalFilterConfigResponse> =
        filterConfigRepo.findByReportIdAndIsFilterSourceTrue(reportId).map { it.toResponse() }

    @Transactional
    fun saveFilterConfig(request: GlobalFilterConfigRequest): GlobalFilterConfigResponse {
        val existing = filterConfigRepo.findByReportIdAndWidgetId(request.reportId, request.widgetId)
        val config = if (existing != null) {
            existing.isFilterSource = request.isFilterSource
            existing.filterField = request.filterField
            existing.excludedTargets = request.excludedTargets
            existing.isEnabled = request.isEnabled
            existing
        } else {
            GlobalFilterConfig(
                reportId = request.reportId,
                widgetId = request.widgetId,
                isFilterSource = request.isFilterSource,
                filterField = request.filterField,
                excludedTargets = request.excludedTargets,
                isEnabled = request.isEnabled
            )
        }
        return filterConfigRepo.save(config).toResponse()
    }

    @Transactional
    fun deleteFilterConfig(reportId: Long, widgetId: Long) {
        filterConfigRepo.deleteByReportIdAndWidgetId(reportId, widgetId)
    }

    /**
     * Resolve which target widgets should be filtered when a source widget triggers.
     * Returns widget IDs that should receive the filter, excluding those in the exclude-list.
     */
    fun resolveFilterTargets(reportId: Long, sourceWidgetId: Long, allWidgetIds: List<Long>): List<Long> {
        val config = filterConfigRepo.findByReportIdAndWidgetId(reportId, sourceWidgetId)
            ?: return emptyList()

        if (!config.isFilterSource || !config.isEnabled) return emptyList()

        val excluded = config.excludedTargets?.split(",")
            ?.mapNotNull { it.trim().toLongOrNull() }?.toSet() ?: emptySet()

        return allWidgetIds.filter { it != sourceWidgetId && it !in excluded }
    }

    // ═══════════════════════════════════════════
    //  Parameter Controls
    // ═══════════════════════════════════════════

    fun getParameterControls(reportId: Long): List<ParameterControlResponse> =
        paramControlRepo.findByReportIdOrderBySortOrder(reportId).map { it.toResponse() }

    @Transactional
    fun saveParameterControl(request: ParameterControlRequest): ParameterControlResponse {
        val existing = paramControlRepo.findByReportIdAndParameterName(request.reportId, request.parameterName)
        val control = if (existing != null) {
            existing.controlType = request.controlType
            existing.datasourceId = request.datasourceId
            existing.optionsQuery = request.optionsQuery
            existing.sliderMin = request.sliderMin
            existing.sliderMax = request.sliderMax
            existing.sliderStep = request.sliderStep
            existing.config = objectMapper.writeValueAsString(request.config)
            existing.sortOrder = request.sortOrder
            existing
        } else {
            ParameterControl(
                reportId = request.reportId,
                parameterName = request.parameterName,
                controlType = request.controlType,
                datasourceId = request.datasourceId,
                optionsQuery = request.optionsQuery,
                sliderMin = request.sliderMin,
                sliderMax = request.sliderMax,
                sliderStep = request.sliderStep,
                config = objectMapper.writeValueAsString(request.config),
                sortOrder = request.sortOrder
            )
        }
        return paramControlRepo.save(control).toResponse()
    }

    @Transactional
    fun deleteParameterControl(reportId: Long, parameterName: String) {
        paramControlRepo.deleteByReportIdAndParameterName(reportId, parameterName)
    }

    /**
     * Load dynamic options for a parameter (data-driven dropdown).
     * Executes the optionsQuery against the datasource.
     */
    fun loadParameterOptions(
        reportId: Long,
        parameterName: String,
        parentValues: Map<String, String> = emptyMap()
    ): ParameterOptionsResponse {
        val control = paramControlRepo.findByReportIdAndParameterName(reportId, parameterName)
            ?: return ParameterOptionsResponse(parameterName, emptyList())

        if (control.optionsQuery.isNullOrBlank() || control.datasourceId == null) {
            return ParameterOptionsResponse(parameterName, emptyList())
        }

        val ds = dataSourceRepository.findById(control.datasourceId!!)
            .orElseThrow { NoSuchElementException("DataSource not found: ${control.datasourceId}") }

        val query = resolveOptionsQuery(ds, control.optionsQuery!!, parentValues)

        val threshold = 1000
        return try {
            val result = connectionManager.executeQuery(ds, query, threshold + 1)
            val firstCol = result.columns.firstOrNull()?.name
            val allOptions = result.rows.mapNotNull { row ->
                (if (firstCol != null) row[firstCol] else null)?.toString()?.takeIf { it.isNotBlank() }
            }.distinct()
            val hasMore = allOptions.size > threshold
            ParameterOptionsResponse(
                parameterName = parameterName,
                options = if (hasMore) allOptions.take(threshold) else allOptions,
                hasMore = hasMore,
                columnName = firstCol
            )
        } catch (e: Exception) {
            log.error("Failed to load options for parameter {}: {}", parameterName, e.message)
            ParameterOptionsResponse(parameterName, emptyList(), error = e.message)
        }
    }

    /**
     * Search options for a parameter using a case-insensitive substring match.
     * Wraps the stored optionsQuery in a subquery filtered by the given column.
     */
    fun searchParameterOptions(
        reportId: Long,
        parameterName: String,
        searchQuery: String,
        columnName: String,
        limit: Int = 50,
        parentValues: Map<String, String> = emptyMap()
    ): ParameterOptionsResponse {
        val control = paramControlRepo.findByReportIdAndParameterName(reportId, parameterName)
            ?: return ParameterOptionsResponse(parameterName, emptyList())

        if (control.optionsQuery.isNullOrBlank() || control.datasourceId == null) {
            return ParameterOptionsResponse(parameterName, emptyList())
        }

        val ds = dataSourceRepository.findById(control.datasourceId!!)
            .orElseThrow { NoSuchElementException("DataSource not found: ${control.datasourceId}") }

        val baseQuery = resolveOptionsQuery(ds, control.optionsQuery!!, parentValues)

        // The column name comes from the browser: quoted, it can only be a column of the options query
        if (columnName.isBlank()) return ParameterOptionsResponse(parameterName, emptyList())
        val safeCol = SqlIdentifiers.quote(ds.type, columnName)
        val safeLimit = limit.coerceIn(1, 1000)
        val safeSearch = ParameterResolver(ds.type).resolve(":q", mapOf("q" to searchQuery))
        val condition = when (ds.type) {
            DataSourceType.CLICKHOUSE -> "positionCaseInsensitive(toString($safeCol), $safeSearch) > 0"
            DataSourceType.POSTGRESQL -> "position(lower($safeSearch) in lower(CAST($safeCol AS TEXT))) > 0"
        }

        val wrappedQuery = """
            SELECT $safeCol FROM ($baseQuery) AS _opts
            WHERE $condition
            LIMIT $safeLimit
        """.trimIndent()

        return try {
            val result = connectionManager.executeQuery(ds, wrappedQuery, safeLimit)
            val firstCol = result.columns.firstOrNull()?.name
            val options = result.rows.mapNotNull { row ->
                (if (firstCol != null) row[firstCol] else null)?.toString()?.takeIf { it.isNotBlank() }
            }.distinct()
            ParameterOptionsResponse(parameterName, options, false, columnName)
        } catch (e: Exception) {
            log.error("Failed to search options for parameter {}: {}", parameterName, e.message)
            ParameterOptionsResponse(parameterName, emptyList(), error = e.message)
        }
    }

    // Parent values fill their placeholders; the other placeholders are removed as in widget queries.
    // Only a query that reads data is run: the options query is stored by the report editor,
    // but it is run on behalf of every viewer.
    private fun resolveOptionsQuery(ds: DataSource, optionsQuery: String, parentValues: Map<String, String>): String {
        ReadOnlySql.requireReadOnly(optionsQuery)
        return ParameterResolver(ds.type).resolve(optionsQuery, parentValues)
    }

    // ═══════════════════════════════════════════
    //  Mappers
    // ═══════════════════════════════════════════

    private fun GlobalFilterConfig.toResponse() = GlobalFilterConfigResponse(
        id = id, reportId = reportId, widgetId = widgetId,
        isFilterSource = isFilterSource, filterField = filterField,
        excludedTargets = excludedTargets, isEnabled = isEnabled,
        createdAt = createdAt
    )

    private fun ParameterControl.toResponse(): ParameterControlResponse {
        val configMap: Map<String, Any?> = try {
            objectMapper.readValue(config)
        } catch (_: Exception) { emptyMap() }
        return ParameterControlResponse(
            id = id, reportId = reportId, parameterName = parameterName,
            controlType = controlType, datasourceId = datasourceId,
            optionsQuery = optionsQuery, sliderMin = sliderMin,
            sliderMax = sliderMax, sliderStep = sliderStep,
            config = configMap, sortOrder = sortOrder, createdAt = createdAt
        )
    }
}
