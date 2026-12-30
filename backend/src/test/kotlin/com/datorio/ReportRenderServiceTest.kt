package com.datorio

import com.datorio.config.AppMetrics
import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import com.datorio.service.*
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import tools.jackson.module.kotlin.jacksonObjectMapper
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.mockito.kotlin.*
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.TransactionStatus
import java.util.*

class ReportRenderServiceTest {

    private lateinit var liveDataService: LiveDataService
    private lateinit var renderService: ReportRenderService
    private val queries: SavedQueryService = mock()
    private val scripts: ScriptService = mock()
    private val layerRepo: ChartLayerRepository = mock()
    private lateinit var chart: ReportWidget

    @BeforeEach
    fun setup() {
        val report = Report(id = 1L, name = "Report", createdBy = 1L, updatedBy = 1L)
        val reportRepo: ReportRepository = mock()
        whenever(reportRepo.findById(1L)).thenReturn(Optional.of(report))
        val widgetRepo: ReportWidgetRepository = mock()
        chart = ReportWidget(id = 21L, report = report, widgetType = WidgetType.CHART, datasourceId = 5L, rawSql = "SELECT main",
            paramMapping = """{"day": "date_from"}""", chartConfig = """{"transformScriptId": 8}""", isVisible = false)
        whenever(widgetRepo.findByReportIdOrderBySortOrder(1L)).thenAnswer { listOf(
            chart,
            ReportWidget(id = 11L, report = report, widgetType = WidgetType.SPACER, sortOrder = 0),
            ReportWidget(id = 12L, report = report, widgetType = WidgetType.SPACER, sortOrder = 1),
            ReportWidget(id = 13L, report = report, widgetType = WidgetType.SPACER, sortOrder = 2, isVisible = false)
        ) }
        liveDataService = mock()
        val txManager: PlatformTransactionManager = mock()
        whenever(txManager.getTransaction(anyOrNull())).thenReturn(mock<TransactionStatus>())
        renderService = ReportRenderService(reportRepo, widgetRepo, layerRepo, queries, scripts, CalculatedFieldService(jacksonObjectMapper()), mock(), jacksonObjectMapper(),
            liveDataService, AppMetrics(SimpleMeterRegistry()), txManager)
    }

    @Test
    fun `full render returns every visible widget and notifies live subscribers`() {
        val result = renderService.renderReport(1L, RenderReportRequest(), "user")

        assertEquals(listOf(11L, 12L), result.widgets.map { it.widgetId })
        verify(liveDataService).notifyReportUpdate(eq(1L), any())
    }

    private fun answer(sql: String, value: Int) = whenever(queries.executeAdHocQuery(argThat { this.sql == sql }, any(), any(), any()))
        .thenReturn(QueryResult(listOf(ColumnMeta("v", "Int32")), listOf(mapOf("v" to value)), 1, 1))

    @Test
    fun `a chart series with its own query gets its own rows`() {
        chart.isVisible = true
        whenever(layerRepo.findByWidgetIdInOrderBySortOrder(listOf(21L))).thenReturn(listOf(
            ChartLayer(id = 31L, widgetId = 21L, name = "plan", datasourceId = 6L, rawSql = "SELECT plan"),
            ChartLayer(id = 32L, widgetId = 21L, name = "fact")
        ))
        answer("SELECT main", 1); answer("SELECT plan", 2)
        whenever(scripts.transform(eq(8L), any(), any(), any())).thenAnswer { it.getArgument<WidgetData>(1).copy(rows = listOf(mapOf("v" to 10))) }

        val widget = renderService.renderReport(1L, RenderReportRequest(mapOf("date_from" to "2026-01-01"), listOf(21L)), "user").widgets.single()

        assertNull(widget.error)
        assertEquals(10, widget.data!!.rows[0]["v"])
        assertEquals(mapOf(31L to 2), widget.layerData!!.mapValues { it.value.rows[0]["v"] })
        verify(queries).executeAdHocQuery(argThat { sql == "SELECT plan" && datasourceId == 6L && parameters["day"] == "2026-01-01" }, any(), any(), any())
    }

    @Test
    fun `a failed series or script is an error of the chart`() {
        chart.isVisible = true
        whenever(layerRepo.findByWidgetIdInOrderBySortOrder(listOf(21L))).thenReturn(listOf(
            ChartLayer(id = 31L, widgetId = 21L, name = "plan", datasourceId = 6L, rawSql = "SELECT plan")))
        answer("SELECT main", 1)
        whenever(scripts.transform(any(), any(), any(), any())).thenAnswer { it.getArgument<WidgetData>(1) }
        whenever(queries.executeAdHocQuery(argThat { sql == "SELECT plan" }, any(), any(), any())).thenThrow(RuntimeException("no table"))
        val widget = renderService.renderReport(1L, RenderReportRequest(widgetIds = listOf(21L)), "user").widgets.single()
        assertEquals("plan: no table", widget.error)
        assertNull(widget.data)
    }

    @Test
    fun `calculated fields are the last columns of the widget and an error in one is an error of the widget`() {
        chart.isVisible = true
        chart.chartConfig = """{"calculatedFields": [{"name": "double", "formula": "[v] * 2"}, {"name": "late", "formula": "[v] > :limit"}]}"""
        answer("SELECT main", 4)
        fun render() = renderService.renderReport(1L, RenderReportRequest(mapOf("limit" to "3"), listOf(21L)), "user").widgets.single()

        val data = render().data!!
        assertEquals(listOf("v", "double", "late"), data.columns)
        assertEquals(mapOf("v" to 4, "double" to "8", "late" to "true"), data.rows.single())
        assertEquals("8", data.fieldTotals!!["double"])

        chart.chartConfig = """{"calculatedFields": [{"name": "a", "formula": "[b]"}, {"name": "b", "formula": "[w] + 1"}]}"""
        assertEquals("Calculated field 'b': the data has no column [w]", render().error)
    }

    @Test
    fun `render of chosen widgets returns the visible ones among them without a live event`() {
        val result = renderService.renderReport(1L, RenderReportRequest(widgetIds = listOf(12L, 13L)), "user")

        assertEquals(listOf(12L), result.widgets.map { it.widgetId })
        verify(liveDataService, never()).notifyReportUpdate(any(), anyOrNull())
    }
}
