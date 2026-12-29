package com.datorio.service

import com.datorio.config.AppMetrics
import com.datorio.model.OutputFormat
import com.datorio.model.ReportSnapshot
import com.datorio.model.WidgetType
import com.datorio.model.dto.*
import com.datorio.repository.ReportSnapshotRepository
import tools.jackson.databind.ObjectMapper
import org.apache.poi.xssf.usermodel.XSSFWorkbook
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import java.io.ByteArrayOutputStream
import java.nio.file.Files
import java.nio.file.Paths
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

@Service
class ExportService(
    private val renderService: ReportRenderService,
    private val snapshotRepo: ReportSnapshotRepository,
    private val objectMapper: ObjectMapper,
    private val metrics: AppMetrics
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Value("\${datorio.export.directory:/tmp/datorio-exports}")
    private lateinit var exportDir: String

    private class ReportData(val name: String, val widgets: List<RenderedWidget>)

    /**
     * Export a report to the requested format. Returns file bytes and the file name.
     */
    fun exportReport(reportId: Long, request: ExportRequest, username: String): Pair<ByteArray, String> {
        checkFormat(request.format)
        val file = buildFile(loadData(reportId, request, username), request)
        metrics.reportExported()
        return file
    }

    /**
     * Files of an already rendered report, each at most [maxBytes]: one file when it fits, otherwise a zip,
     * otherwise the rows split between numbered zip parts.
     */
    fun exportParts(rendered: RenderReportResponse, request: ExportRequest, maxBytes: Int): List<Pair<ByteArray, String>> {
        checkFormat(request.format)
        val data = ReportData(rendered.reportName, rendered.widgets.filter { it.data != null })
        val whole = buildFile(data, request)
        metrics.reportExported()
        if (whole.first.size <= maxBytes) return listOf(whole)
        var parts = 1
        while (parts <= MAX_PARTS) {
            val base = sanitizeFilename(data.name)
            val files = (0 until parts).map { n ->
                val file = if (parts == 1) whole else buildFile(slice(data, n, parts), request)
                zip(file) to if (parts == 1) "$base.zip" else "${base}_part${n + 1}of$parts.zip"
            }
            val largest = files.maxOf { it.first.size }
            if (largest <= maxBytes) return files
            parts = maxOf(parts + 1, parts * largest / maxBytes + 1)
        }
        throw IllegalStateException("The report is too large to send by email")
    }

    private fun slice(data: ReportData, part: Int, parts: Int) = ReportData(data.name, data.widgets.map { widget ->
        val rows = widget.data!!.rows
        val from = (rows.size.toLong() * part / parts).toInt()
        val to = (rows.size.toLong() * (part + 1) / parts).toInt()
        widget.copy(data = widget.data.copy(rows = rows.subList(from, to), rowCount = to - from))
    })

    private fun zip(file: Pair<ByteArray, String>): ByteArray {
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            zip.putNextEntry(ZipEntry(file.second))
            zip.write(file.first)
        }
        return out.toByteArray()
    }

    /** What is on the screen when the client sends it, otherwise a fresh render. */
    private fun loadData(reportId: Long, request: ExportRequest, username: String): ReportData {
        val snapshot = request.snapshot
        if (snapshot != null) {
            return ReportData(snapshot.reportName, snapshot.widgets.map { ws ->
                RenderedWidget(
                    widgetId = ws.widgetId, widgetType = WidgetType.TABLE, title = ws.title, body = null,
                    chartConfig = "", position = "", style = "", error = null,
                    data = WidgetData(columns = ws.columns, rows = ws.rows, rowCount = ws.rows.size, executionMs = 0L)
                )
            })
        }
        val rendered = renderService.renderReport(
            reportId, RenderReportRequest(request.parameters, request.widgetIds), username
        )
        return ReportData(rendered.reportName, rendered.widgets.filter { it.data != null })
    }

    private fun checkFormat(format: String) {
        require(format.uppercase() != "PDF") {
            "PDF export is made in the browser; this endpoint only handles CSV and EXCEL"
        }
        require(format.uppercase() in FORMATS) { "Unsupported format: $format" }
    }

    private fun buildFile(data: ReportData, request: ExportRequest): Pair<ByteArray, String> =
        if (request.format.equals("CSV", ignoreCase = true)) {
            exportCsv(data.widgets, request) to "${sanitizeFilename(data.name)}.csv"
        } else {
            exportExcel(data.name, data.widgets, request) to "${sanitizeFilename(data.name)}.xlsx"
        }

    /**
     * Export and save to disk, returning the snapshot with file path.
     */
    fun exportAndSave(reportId: Long, request: ExportRequest, username: String, createdBy: Long? = null): ExportStatusResponse {
        val startMs = System.currentTimeMillis()
        val (bytes, filename) = exportReport(reportId, request, username)

        val dir = Paths.get(exportDir)
        Files.createDirectories(dir)
        // An ASCII name on disk: a container without a UTF-8 locale refuses other letters
        val filePath = dir.resolve("report_${reportId}_${UUID.randomUUID()}.${filename.substringAfterLast('.')}")
        Files.write(filePath, bytes)

        val snapshot = snapshotRepo.save(ReportSnapshot(
            reportId = reportId,
            parameters = objectMapper.writeValueAsString(request.parameters),
            outputFormat = if (request.format.equals("CSV", ignoreCase = true)) OutputFormat.CSV else OutputFormat.EXCEL,
            filePath = filePath.toString(),
            executionMs = System.currentTimeMillis() - startMs,
            createdBy = createdBy
        ))
        log.info("Exported report {} as {} to {}", reportId, request.format, filePath)

        return ExportStatusResponse(
            snapshotId = snapshot.id,
            status = snapshot.status,
            format = request.format,
            downloadUrl = "/api/export/download/${snapshot.id}"
        )
    }

    /** The report a saved export belongs to, for the access check; null when there is no such export. */
    fun reportOfExport(snapshotId: Long): Long? = snapshotRepo.findById(snapshotId).orElse(null)?.reportId

    /**
     * Get export file bytes by snapshot ID.
     */
    fun getExportFile(snapshotId: Long): Triple<ByteArray, String, String>? {
        val snapshot = snapshotRepo.findById(snapshotId).orElse(null) ?: return null
        val filePath = snapshot.filePath ?: return null
        val path = Paths.get(filePath)
        if (!Files.exists(path)) return null

        val contentType = when (snapshot.outputFormat) {
            OutputFormat.CSV -> "text/csv"
            OutputFormat.EXCEL -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            OutputFormat.PDF -> "application/pdf"
            else -> "application/octet-stream"
        }
        val ext = when (snapshot.outputFormat) {
            OutputFormat.CSV -> "csv"
            OutputFormat.EXCEL -> "xlsx"
            OutputFormat.PDF -> "pdf"
            else -> "json"
        }

        return Triple(Files.readAllBytes(path), "report_${snapshot.reportId}.$ext", contentType)
    }

    // ── CSV Export ──

    private fun exportCsv(
        widgets: List<RenderedWidget>,
        request: ExportRequest
    ): ByteArray {
        val sb = StringBuilder()

        for ((idx, widget) in widgets.withIndex()) {
            val data = widget.data ?: continue
            val cols = data.columns
            val rows = data.rows

            // Widget separator
            if (idx > 0) sb.appendLine()
            if (widgets.size > 1) {
                sb.appendLine("# ${widget.title ?: "Widget ${widget.widgetId}"}")
            }

            // Headers
            if (request.includeHeaders) {
                sb.appendLine(cols.joinToString(",") { escapeCsv(it) })
            }

            // Rows
            for (row in rows) {
                val values = cols.map { col ->
                    val value = row[col]
                    escapeCsv(value?.toString() ?: "")
                }
                sb.appendLine(values.joinToString(","))
            }
        }

        // The byte order mark makes Excel read the file as UTF-8
        return ("\uFEFF" + sb.toString()).toByteArray(Charsets.UTF_8)
    }

    // ── Excel Export ──

    private fun exportExcel(
        reportName: String,
        widgets: List<RenderedWidget>,
        request: ExportRequest
    ): ByteArray {
        val workbook = XSSFWorkbook()

        // Header style
        val headerStyle = workbook.createCellStyle().apply {
            val font = workbook.createFont().apply {
                bold = true
                fontHeightInPoints = 11
            }
            setFont(font)
        }

        if (request.sheetPerWidget && widgets.size > 1) {
            // One sheet per widget; two widgets with one title get numbered sheets
            val usedNames = mutableSetOf<String>()
            for (widget in widgets) {
                val data = widget.data ?: continue
                var sheetName = sanitizeSheetName(widget.title ?: "Widget ${widget.widgetId}")
                var n = 2
                while (!usedNames.add(sheetName.lowercase())) {
                    sheetName = sanitizeSheetName(widget.title ?: "Widget ${widget.widgetId}").take(28) + " $n"
                    n++
                }
                val sheet = workbook.createSheet(sheetName)
                writeWidgetToSheet(sheet, data, headerStyle, request.includeHeaders)
            }
        } else {
            // All in one sheet
            val sheet = workbook.createSheet(sanitizeSheetName(reportName))
            var rowOffset = 0
            for ((idx, widget) in widgets.withIndex()) {
                val data = widget.data ?: continue
                if (idx > 0) rowOffset++ // blank row separator

                // Widget title row
                if (widgets.size > 1) {
                    val titleRow = sheet.createRow(rowOffset++)
                    val cell = titleRow.createCell(0)
                    cell.setCellValue(widget.title ?: "Widget ${widget.widgetId}")
                    cell.cellStyle = headerStyle
                }

                rowOffset = writeWidgetToSheet(sheet, data, headerStyle, request.includeHeaders, rowOffset)
            }
        }

        val out = ByteArrayOutputStream()
        workbook.write(out)
        workbook.close()
        return out.toByteArray()
    }

    private fun writeWidgetToSheet(
        sheet: org.apache.poi.ss.usermodel.Sheet,
        data: WidgetData,
        headerStyle: org.apache.poi.ss.usermodel.CellStyle,
        includeHeaders: Boolean,
        startRow: Int = 0
    ): Int {
        var rowIdx = startRow

        // Headers
        if (includeHeaders) {
            val headerRow = sheet.createRow(rowIdx++)
            data.columns.forEachIndexed { colIdx, colName ->
                val cell = headerRow.createCell(colIdx)
                cell.setCellValue(colName)
                cell.cellStyle = headerStyle
            }
        }

        // Data rows
        for (row in data.rows) {
            val excelRow = sheet.createRow(rowIdx++)
            data.columns.forEachIndexed { colIdx, col ->
                val cell = excelRow.createCell(colIdx)
                val value = row[col]
                // Values arrive as text from the drivers; an amount becomes a number, while a code with
                // leading zeros or a long identifier (a phone, an id) stays text as before
                val number = (value as? String)?.takeIf { NUMBER.matches(it) }?.toDoubleOrNull()
                when {
                    value == null -> cell.setBlank()
                    value is Number -> cell.setCellValue(value.toDouble())
                    value is Boolean -> cell.setCellValue(value)
                    number != null -> cell.setCellValue(number)
                    else -> cell.setCellValue(value.toString())
                }
            }
        }

        // Auto-size columns
        for (i in data.columns.indices) {
            try { sheet.autoSizeColumn(i) } catch (_: Exception) {}
        }

        return rowIdx
    }

    // ── Utilities ──

    internal fun escapeCsv(value: String): String {
        // A text that Excel would run as a formula is opened as text
        val safe = if (FORMULA.containsMatchIn(value)) "'$value" else value
        return if (safe.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) {
            "\"${safe.replace("\"", "\"\"")}\""
        } else safe
    }

    internal fun sanitizeFilename(name: String): String =
        name.replace(Regex("[^\\p{L}\\p{M}\\p{N}_\\-. ]"), "_").trim(' ', '.').take(100).ifEmpty { "report" }

    internal fun sanitizeSheetName(name: String): String =
        name.replace(Regex("[\\[\\]\\\\/*?:\\p{Cntrl}]"), "_").take(31).trim('\'', ' ').ifEmpty { "Report" }

    companion object {
        private const val MAX_PARTS = 50
        private val FORMATS = setOf("CSV", "EXCEL", "XLSX")
        private val FORMULA = Regex("^(=|[+\\-@].*([A-Za-z]\\(|\\|))")
        private val NUMBER = Regex("-?(0|[1-9]\\d{0,9})(\\.\\d+)?")
    }
}
