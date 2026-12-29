package com.datorio.service

import com.datorio.config.AppMetrics
import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import io.micrometer.core.instrument.simple.SimpleMeterRegistry
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.*
import org.springframework.data.domain.PageImpl
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.TransactionStatus
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.time.Instant
import java.util.*

class DataAlertServiceTest {

    private val alertRepo: DataAlertRepository = mock()
    private val eventRepo: AlertEventRepository = mock()
    private val render: ReportRenderService = mock()
    private val reportRepo: ReportRepository = mock()
    private val widgetRepo: ReportWidgetRepository = mock()
    private val email: EmailService = mock()
    private val txManager = mock<PlatformTransactionManager> { on { getTransaction(anyOrNull()) } doReturn mock<TransactionStatus>() }
    private val service = DataAlertService(alertRepo, eventRepo, render, reportRepo, widgetRepo, email,
        jacksonObjectMapper(), AppMetrics(SimpleMeterRegistry()), txManager)

    private fun data(vararg values: Any?) = WidgetData(listOf("v"), values.map { mapOf("v" to it) }, values.size, 1)

    private fun alert(
        type: ConditionType = ConditionType.THRESHOLD, operator: AlertOperator = AlertOperator.GT, threshold: Double? = 10.0,
        high: Double? = null, last: Double? = null, field: String = "v"
    ) = DataAlert(id = 5, name = "A", reportId = 1, conditionType = type, fieldName = field, operator = operator,
        thresholdValue = threshold, thresholdHigh = high, lastValue = last)

    @Test
    fun `a threshold looks at the first row and a row count at all of them`() {
        assertEquals(12.0, service.measure(alert(), data(12, 99)).measure)
        assertEquals(12.5, service.measure(alert(), data("12.5")).measure)
        assertEquals(3.0, service.measure(alert(ConditionType.ROW_COUNT, field = ""), data(1, 2, 3)).measure)
        assertNull(service.measure(alert(), data()).measure)
        assertEquals("The widget has no column 'x'", service.measure(alert(field = "x"), data(1)).error)
    }

    @Test
    fun `a change is counted from the value of the previous check`() {
        val type = ConditionType.CHANGE_PERCENT
        assertNull(service.measure(alert(type), data(50)).measure)
        assertEquals(-50.0, service.measure(alert(type, last = 100.0), data(50)).measure)
        assertEquals(50.0, service.measure(alert(type, last = -100.0), data(-50)).measure)
        assertNull(service.measure(alert(type, last = 0.0), data(50)).measure)
    }

    @Test
    fun `an anomaly is the last value far from the earlier ones`() {
        val type = ConditionType.ANOMALY
        assertNull(service.measure(alert(type), data(1, 2, 50)).measure)
        assertTrue(service.measure(alert(type), data(10, 12, 11, 9, 50)).measure!! > 3)
        assertTrue(service.measure(alert(type), data(10, 12, 11, 9, 11)).measure!! < 3)
        assertTrue(service.conditionMet(alert(type, threshold = null), 3.5))
        assertFalse(service.conditionMet(alert(type, threshold = null), 2.5))
    }

    @Test
    fun `operators compare with the threshold`() {
        fun met(op: AlertOperator, value: Double, high: Double? = null) = service.conditionMet(alert(operator = op, high = high), value)
        assertTrue(met(AlertOperator.GTE, 10.0)); assertFalse(met(AlertOperator.GT, 10.0))
        assertTrue(met(AlertOperator.LTE, 10.0)); assertFalse(met(AlertOperator.LT, 10.0))
        assertTrue(met(AlertOperator.EQ, 10.0)); assertTrue(met(AlertOperator.NEQ, 11.0))
        assertTrue(met(AlertOperator.BETWEEN, 15.0, 20.0)); assertFalse(met(AlertOperator.BETWEEN, 21.0, 20.0))
    }

    @Test
    fun `an alert is checked at its own interval`() {
        val alert = alert().apply { checkIntervalMin = 15 }
        val now = Instant.parse("2026-03-10T12:00:00Z")
        assertTrue(service.isDue(alert, now))
        alert.lastCheckedAt = now.minusSeconds(14 * 60)
        assertFalse(service.isDue(alert, now))
        alert.lastCheckedAt = now.minusSeconds(15 * 60 - 3)
        assertTrue(service.isDue(alert, now))
    }

    @Test
    fun `one message is sent for a series of triggers`() {
        val alert = alert().apply { notificationType = NotificationType.EMAIL; recipients = "ann@example.com; bob@example.com" }
        whenever(alertRepo.findById(5L)).thenReturn(Optional.of(alert))
        whenever(eventRepo.save(any<AlertEvent>())).thenAnswer { it.getArgument<AlertEvent>(0) }
        whenever(eventRepo.findById(any())).thenReturn(Optional.empty())
        whenever(eventRepo.findByAlertIdOrderByCreatedAtDesc(any(), any())).thenReturn(PageImpl(emptyList()))
        whenever(render.renderReport(eq(1L), any(), any(), any(), any())).thenReturn(RenderReportResponse(1, "R", emptyMap(),
            listOf(RenderedWidget(1, WidgetType.KPI, "K", null, "", "", "", data(12))), 1))
        whenever(email.sendPlainEmail(any(), any(), any())).thenReturn(true)

        whenever(eventRepo.existsByAlertIdAndEventTypeAndNotifiedTrueAndCreatedAtAfter(any(), any(), any())).thenReturn(false)
        assertTrue(service.checkAlert(5).triggered)
        verify(email).sendPlainEmail(eq(listOf("ann@example.com", "bob@example.com")), any(), any())

        whenever(eventRepo.existsByAlertIdAndEventTypeAndNotifiedTrueAndCreatedAtAfter(any(), any(), any())).thenReturn(true)
        assertTrue(service.checkAlert(5).triggered)
        verify(email, times(1)).sendPlainEmail(any(), any(), any())
        assertEquals(2, alert.consecutiveTriggers)
    }

    @Test
    fun `refuses an alert that could never work`() {
        whenever(reportRepo.existsById(1L)).thenReturn(true)
        val good = AlertCreateRequest(name = "A", reportId = 1, fieldName = "v", thresholdValue = 1.0)
        listOf(
            good.copy(name = " "),
            good.copy(fieldName = ""),
            good.copy(thresholdValue = null),
            good.copy(operator = AlertOperator.BETWEEN),
            good.copy(operator = AlertOperator.BETWEEN, thresholdHigh = 0.5),
            good.copy(checkIntervalMin = 0),
            good.copy(notificationType = NotificationType.EMAIL),
            good.copy(notificationType = NotificationType.EMAIL, recipients = "ann"),
            good.copy(notificationType = NotificationType.WEBHOOK, webhookUrl = "file:///etc/passwd")
        ).forEach { assertThrows<IllegalArgumentException>(it.toString()) { service.create(it) } }
        verify(alertRepo, never()).save(any<DataAlert>())
    }
}
