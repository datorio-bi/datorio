package com.datorio.service

import com.datorio.config.AppMetrics
import com.datorio.model.WidgetType
import com.datorio.model.dto.*
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import jakarta.mail.Session
import jakarta.mail.internet.MimeMessage
import jakarta.mail.internet.MimeMultipart
import jakarta.mail.internet.MimeUtility
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.mockito.kotlin.mock
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.Properties
import java.util.zip.ZipInputStream
import kotlin.random.Random

class ExportAndEmailTest {

    private val export = ExportService(mock(), mock(), jacksonObjectMapper(), AppMetrics(SimpleMeterRegistry()))
    private val csv = ExportRequest(format = "CSV")

    private fun report(rows: List<Map<String, Any?>>, name: String = "Sales") = RenderReportResponse(
        reportId = 1, reportName = name, parameters = emptyMap(), executionMs = 1,
        widgets = listOf(RenderedWidget(
            widgetId = 1, widgetType = WidgetType.TABLE, title = "T", body = null, chartConfig = "", position = "", style = "",
            data = WidgetData(columns = listOf("id", "text"), rows = rows, rowCount = rows.size, executionMs = 1), error = null
        ))
    )

    private fun unzip(bytes: ByteArray): String = ZipInputStream(ByteArrayInputStream(bytes)).use {
        assertTrue(it.nextEntry.name.endsWith(".csv"))
        it.readBytes().toString(Charsets.UTF_8)
    }

    @Test
    fun `a small export is sent as it is and a large one is zipped`() {
        val small = export.exportParts(report(listOf(mapOf("id" to 1, "text" to "a"))), csv, 10_000)
        assertEquals(listOf("Sales.csv"), small.map { it.second })

        val even = (1..2000).map { mapOf("id" to it, "text" to "same text in every row") }
        assertEquals(listOf("Sales.zip"), export.exportParts(report(even), csv, 20_000).map { it.second })
    }

    @Test
    fun `an export over the limit is split into parts that keep every row once`() {
        val random = Random(1)
        val rows = (1..3000).map { mapOf("id" to it, "text" to (1..20).map { random.nextInt(33, 126).toChar() }.joinToString("")) }
        val files = export.exportParts(report(rows), csv, 20_000)

        assertTrue(files.size > 1)
        assertTrue(files.all { it.first.size <= 20_000 })
        assertEquals("Sales_part1of${files.size}.zip", files.first().second)
        val ids = files.flatMap { (bytes, _) -> unzip(bytes).lines().mapNotNull { it.substringBefore(',').toIntOrNull() } }
        assertEquals((1..3000).toList(), ids)
    }

    @Test
    fun `texts that a spreadsheet would run as a formula are kept as texts`() {
        assertEquals("'=1+1", export.escapeCsv("=1+1"))
        assertEquals("'=SUM(A1)", export.escapeCsv("=SUM(A1)"))
        assertEquals("'@cmd|'", export.escapeCsv("@cmd|'"))
        listOf("-5", "+79990000000", "-", "@name", "a=b").forEach { assertEquals(it, export.escapeCsv(it)) }
        assertEquals("\"a,\"\"b\"\"\"", export.escapeCsv("a,\"b\""))
    }

    @Test
    fun `file and sheet names keep letters of any alphabet`() {
        assertEquals("Продажи _ 2026", export.sanitizeFilename("Продажи / 2026"))
        assertEquals("report", export.sanitizeFilename("..."))
        assertEquals("Продажи_2026", export.sanitizeSheetName("Продажи/2026"))
        assertEquals("Report", export.sanitizeSheetName("''"))
        assertEquals(31, export.sanitizeSheetName("x".repeat(50)).length)
    }

    @Test
    fun `a message carries the text, the subject and the file name in any alphabet`() {
        val email = EmailService(export, mock())
        val message = email.buildReportMessage(
            Session.getInstance(Properties()), "ann@example.com", "Отчёт за март", "Привет", byteArrayOf(1, 2, 3), "Продажи.xlsx"
        )
        val raw = ByteArrayOutputStream().also { message.writeTo(it) }.toByteArray()
        assertTrue(raw.all { it >= 0 }, "the message must be plain ASCII on the wire")

        val read = MimeMessage(Session.getInstance(Properties()), ByteArrayInputStream(raw))
        assertEquals("Отчёт за март", read.subject)
        val parts = read.content as MimeMultipart
        assertEquals("Привет", parts.getBodyPart(0).content)
        assertEquals("Продажи.xlsx", MimeUtility.decodeText(parts.getBodyPart(1).fileName))
        assertArrayEquals(byteArrayOf(1, 2, 3), parts.getBodyPart(1).inputStream.readBytes())
    }
}
