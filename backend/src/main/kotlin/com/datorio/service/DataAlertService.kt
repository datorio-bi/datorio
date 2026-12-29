package com.datorio.service

import com.datorio.config.AppMetrics
import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import tools.jackson.databind.ObjectMapper
import org.slf4j.LoggerFactory
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import org.springframework.transaction.PlatformTransactionManager
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionTemplate
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.time.Duration
import java.time.Instant
import java.util.Locale
import kotlin.math.abs
import kotlin.math.sqrt

@Service
class DataAlertService(
    private val alertRepo: DataAlertRepository,
    private val eventRepo: AlertEventRepository,
    private val renderService: ReportRenderService,
    private val reportRepo: ReportRepository,
    private val widgetRepo: ReportWidgetRepository,
    private val emailService: EmailService,
    private val objectMapper: ObjectMapper,
    private val metrics: AppMetrics,
    txManager: PlatformTransactionManager
) {
    private val tx = TransactionTemplate(txManager)
    private val log = LoggerFactory.getLogger(javaClass)
    private val httpClient: HttpClient by lazy { HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build() }

    @Transactional
    fun create(request: AlertCreateRequest, createdBy: Long? = null): AlertResponse {
        requireTarget(request.reportId, request.widgetId)
        val alert = DataAlert(
            name = request.name,
            description = request.description,
            reportId = request.reportId,
            widgetId = request.widgetId,
            conditionType = request.conditionType,
            fieldName = request.fieldName,
            operator = request.operator,
            thresholdValue = request.thresholdValue,
            thresholdHigh = request.thresholdHigh,
            notificationType = request.notificationType,
            recipients = request.recipients,
            webhookUrl = request.webhookUrl,
            checkIntervalMin = request.checkIntervalMin,
            createdBy = createdBy
        )
        validate(alert)
        return toResponses(listOf(alertRepo.save(alert))).first()
    }

    @Transactional
    fun update(id: Long, request: AlertUpdateRequest): AlertResponse {
        val alert = find(id)
        val condition = listOf(alert.widgetId, alert.conditionType, alert.fieldName)
        request.reportId?.let { reportId ->
            requireTarget(reportId, request.widgetId)
            alert.reportId = reportId
            alert.widgetId = request.widgetId
        }
        request.name?.let { alert.name = it }
        request.description?.let { alert.description = it }
        request.conditionType?.let { alert.conditionType = it }
        request.fieldName?.let { alert.fieldName = it }
        request.operator?.let { alert.operator = it }
        request.thresholdValue?.let { alert.thresholdValue = it }
        request.thresholdHigh?.let { alert.thresholdHigh = it }
        request.notificationType?.let { alert.notificationType = it }
        request.recipients?.let { alert.recipients = it }
        request.webhookUrl?.let { alert.webhookUrl = it }
        request.isActive?.let { alert.isActive = it }
        request.checkIntervalMin?.let { alert.checkIntervalMin = it }
        validate(alert)
        // Another figure: neither the last value nor the running series belongs to it
        if (condition != listOf(alert.widgetId, alert.conditionType, alert.fieldName)) {
            alert.lastValue = null
            alert.consecutiveTriggers = 0
        }
        alert.updatedAt = Instant.now()
        return toResponses(listOf(alertRepo.save(alert))).first()
    }

    private fun requireTarget(reportId: Long, widgetId: Long?) {
        require(reportRepo.existsById(reportId)) { "Report not found: $reportId" }
        require(widgetId == null || widgetRepo.findReportId(widgetId) == reportId) { "Widget $widgetId is not in report $reportId" }
    }

    fun getById(id: Long): AlertResponse = toResponses(listOf(find(id))).first()

    fun listForReport(reportId: Long): List<AlertResponse> = toResponses(alertRepo.findByReportId(reportId))

    fun listActive(): List<AlertResponse> = toResponses(alertRepo.findByIsActiveTrue())

    fun listAll(): List<AlertResponse> = toResponses(alertRepo.findAll(Sort.by("name")))

    @Transactional
    fun delete(id: Long) {
        require(alertRepo.existsById(id)) { "Alert not found: $id" }
        alertRepo.deleteById(id)
    }

    fun getEvents(alertId: Long, page: Int = 0, size: Int = 20): List<AlertEventResponse> {
        return eventRepo.findByAlertIdOrderByCreatedAtDesc(alertId, PageRequest.of(page, size))
            .content.map { toEventResponse(it) }
    }

    /** Checks one alert now, whatever its interval is. */
    fun checkAlert(alertId: Long): AlertCheckResult = check(find(alertId))

    /** Checks the active alerts whose interval has passed (called by the scheduler every minute). */
    fun checkDueAlerts(): List<AlertCheckResult> {
        val now = Instant.now()
        val due = alertRepo.findByIsActiveTrue().filter { isDue(it, now) }
        if (due.isNotEmpty()) log.info("Checking {} due alerts", due.size)
        return due.mapNotNull { alert ->
            try {
                check(alert)
            } catch (e: Exception) {
                log.error("Alert check failed for '{}': {}", alert.name, e.message)
                null
            }
        }
    }

    /** What a check found: [value] is the figure of the field, [measure] is what the threshold is compared with. */
    internal class Reading(val value: Double?, val measure: Double?, val error: String? = null)

    // The report runs without a transaction, the state is written in a short one, and the message is sent after it
    private fun check(alert: DataAlert): AlertCheckResult {
        val reading = try {
            read(alert)
        } catch (e: Exception) {
            Reading(null, null, e.message ?: e.javaClass.simpleName)
        }
        val triggered = reading.measure != null && conditionMet(alert, reading.measure)
        metrics.alertChecked(triggered)
        val message = when {
            reading.error != null -> "Error: ${reading.error}"
            reading.measure == null -> "No value to compare"
            triggered -> buildMessage(alert, reading)
            else -> "OK"
        }

        val toNotify = tx.execute { recordCheck(alert.id, reading, triggered, message) }
        if (toNotify != null && notify(alert, toNotify)) {
            tx.executeWithoutResult {
                eventRepo.findById(toNotify.id).ifPresent { it.notified = true; eventRepo.save(it) }
            }
        }
        return AlertCheckResult(alert.id, triggered, reading.value, message)
    }

    /** Saves the state of the alert and its event; returns the event that has to be sent, if any. */
    private fun recordCheck(alertId: Long, reading: Reading, triggered: Boolean, message: String): AlertEvent? {
        val alert = alertRepo.findById(alertId).orElse(null) ?: return null // deleted while its report was running
        alert.lastCheckedAt = Instant.now()
        if (reading.value != null) alert.lastValue = reading.value
        var toNotify: AlertEvent? = null
        when {
            reading.error != null -> {
                log.error("Alert check failed for '{}': {}", alert.name, reading.error)
                val last = lastEvent(alertId)
                if (last?.eventType != ERROR || last.message != message) saveEvent(alert, ERROR, null, message)
            }
            triggered -> {
                alert.consecutiveTriggers++
                alert.lastTriggeredAt = Instant.now()
                val event = saveEvent(alert, TRIGGERED, reading.value, message)
                log.warn("{}", message)
                // One message per series of triggers; a message that was not delivered is sent again at the next check
                if (alert.notificationType != NotificationType.IN_APP && !deliveredInSeries(alert)) toNotify = event
            }
            // Without a value nothing is known, so a triggered alert stays triggered
            reading.measure != null && alert.consecutiveTriggers > 0 -> {
                alert.consecutiveTriggers = 0
                saveEvent(alert, RESOLVED, reading.value, "Alert '${alert.name}' resolved: ${label(alert)} = ${reading.value}")
                log.info("Alert '{}' resolved: {}", alert.name, reading.value)
            }
        }
        alertRepo.save(alert)
        return toNotify
    }

    private fun saveEvent(alert: DataAlert, type: String, value: Double?, message: String): AlertEvent =
        eventRepo.save(AlertEvent(
            alertId = alert.id, eventType = type, fieldValue = value,
            thresholdValue = alert.thresholdValue, message = message
        ))

    private fun lastEvent(alertId: Long): AlertEvent? =
        eventRepo.findByAlertIdOrderByCreatedAtDesc(alertId, PageRequest.of(0, 1)).content.firstOrNull()

    private fun deliveredInSeries(alert: DataAlert): Boolean {
        val seriesStart = eventRepo.findFirstByAlertIdAndEventTypeOrderByCreatedAtDesc(alert.id, RESOLVED)?.createdAt
            ?: Instant.EPOCH
        return eventRepo.existsByAlertIdAndEventTypeAndNotifiedTrueAndCreatedAtAfter(alert.id, TRIGGERED, seriesStart)
    }

    /** Runs the widget of the alert (the whole report when no widget is chosen) and takes the figure from it. */
    private fun read(alert: DataAlert): Reading {
        val request = RenderReportRequest(widgetIds = alert.widgetId?.let { listOf(it) })
        val widgets = renderService.renderReport(alert.reportId, request, "alert-system").widgets
        val widget = if (alert.widgetId != null) widgets.firstOrNull() else widgets.firstOrNull { it.data != null }
        val data = widget?.data
            ?: return Reading(null, null, widget?.error ?: "The report has no visible widget with data for this alert")
        return measure(alert, data)
    }

    internal fun measure(alert: DataAlert, data: WidgetData): Reading {
        if (alert.conditionType == ConditionType.ROW_COUNT) {
            val count = data.rowCount.toDouble()
            return Reading(count, count)
        }
        if (alert.fieldName !in data.columns) {
            return Reading(null, null, "The widget has no column '${alert.fieldName}'")
        }
        val values = data.rows.map { toNumber(it[alert.fieldName]) }
        return when (alert.conditionType) {
            ConditionType.CHANGE_PERCENT -> {
                val value = values.firstOrNull()
                val previous = alert.lastValue
                Reading(value, if (value == null || previous == null || previous == 0.0) null
                    else (value - previous) / abs(previous) * 100)
            }
            ConditionType.ANOMALY -> {
                val known = values.filterNotNull()
                val history = known.dropLast(1)
                Reading(known.lastOrNull(), if (history.size < MIN_HISTORY) null else deviation(history, known.last()))
            }
            else -> values.firstOrNull().let { Reading(it, it) }
        }
    }

    /** How many standard deviations the value is away from the mean of the earlier ones. */
    private fun deviation(history: List<Double>, value: Double): Double {
        val mean = history.average()
        val sd = sqrt(history.sumOf { (it - mean) * (it - mean) } / history.size)
        return when {
            sd > 0 -> abs(value - mean) / sd
            value == mean -> 0.0
            else -> Double.MAX_VALUE
        }
    }

    private fun toNumber(value: Any?): Double? = when (value) {
        is Number -> value.toDouble()
        is String -> value.toDoubleOrNull()
        else -> null
    }

    internal fun conditionMet(alert: DataAlert, value: Double): Boolean {
        val threshold = thresholdOf(alert) ?: return false
        return when (alert.operator) {
            AlertOperator.GT -> value > threshold
            AlertOperator.GTE -> value >= threshold
            AlertOperator.LT -> value < threshold
            AlertOperator.LTE -> value <= threshold
            AlertOperator.EQ -> value == threshold
            AlertOperator.NEQ -> value != threshold
            AlertOperator.BETWEEN -> alert.thresholdHigh?.let { value in threshold..it } ?: false
        }
    }

    private fun thresholdOf(alert: DataAlert): Double? =
        alert.thresholdValue ?: if (alert.conditionType == ConditionType.ANOMALY) DEFAULT_DEVIATIONS else null

    internal fun isDue(alert: DataAlert, now: Instant): Boolean {
        // The scheduler ticks once a minute, so a check a few seconds early must not wait for the next tick
        val last = alert.lastCheckedAt ?: return true
        return !now.isBefore(last.plusSeconds(alert.checkIntervalMin * 60L - 5))
    }

    /** Sends the event by email or to the webhook as the alert asks; IN_APP alerts are only recorded. */
    private fun notify(alert: DataAlert, event: AlertEvent): Boolean {
        return try {
            when (alert.notificationType) {
                NotificationType.IN_APP -> false
                NotificationType.EMAIL ->
                    emailService.sendPlainEmail(recipientsOf(alert.recipients), "Datorio alert: ${alert.name}", event.message ?: "")
                NotificationType.WEBHOOK -> {
                    val body = objectMapper.writeValueAsString(mapOf(
                        "alertId" to alert.id, "alertName" to alert.name, "reportId" to alert.reportId,
                        "eventType" to event.eventType, "fieldName" to alert.fieldName, "value" to event.fieldValue,
                        "threshold" to event.thresholdValue, "message" to event.message, "at" to Instant.now().toString()
                    ))
                    val request = HttpRequest.newBuilder(URI.create(alert.webhookUrl ?: ""))
                        .timeout(Duration.ofSeconds(15))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body))
                        .build()
                    val status = httpClient.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()
                    if (status !in 200..299) log.warn("Webhook of alert '{}' answered {}", alert.name, status)
                    status in 200..299
                }
            }
        } catch (e: Exception) {
            log.warn("Notification of alert '{}' failed: {}", alert.name, e.message)
            false
        }
    }

    private fun label(alert: DataAlert) =
        if (alert.conditionType == ConditionType.ROW_COUNT) "row count" else alert.fieldName

    private fun buildMessage(alert: DataAlert, reading: Reading): String {
        val limit = if (alert.operator == AlertOperator.BETWEEN) "${alert.thresholdValue}..${alert.thresholdHigh}"
            else "${thresholdOf(alert)}"
        val measured = when (alert.conditionType) {
            ConditionType.CHANGE_PERCENT -> ", change ${"%.2f".format(Locale.ROOT, reading.measure)}%"
            ConditionType.ANOMALY -> ", ${"%.2f".format(Locale.ROOT, reading.measure)} standard deviations from the mean"
            else -> ""
        }
        return "Alert '${alert.name}': ${label(alert)} = ${reading.value}$measured (threshold: ${alert.operator} $limit)"
    }

    private fun find(id: Long): DataAlert =
        alertRepo.findById(id).orElseThrow { NoSuchElementException("Alert not found: $id") }

    private fun recipientsOf(text: String?): List<String> =
        (text ?: "").split(',', ';', '\n').map { it.trim() }.filter { it.isNotEmpty() }

    /** An alert that could never fire or never reach anybody is refused when it is saved. */
    private fun validate(alert: DataAlert) {
        require(alert.name.isNotBlank()) { "Alert name is required" }
        require(alert.checkIntervalMin in 1..MAX_INTERVAL_MIN) { "Check interval must be from 1 to $MAX_INTERVAL_MIN minutes" }
        require(alert.conditionType == ConditionType.ROW_COUNT || alert.fieldName.isNotBlank()) { "Column is required" }
        require(thresholdOf(alert) != null) { "Threshold is required" }
        if (alert.operator == AlertOperator.BETWEEN) {
            val high = requireNotNull(alert.thresholdHigh) { "BETWEEN needs an upper threshold" }
            require(high >= thresholdOf(alert)!!) { "The upper threshold is below the lower one" }
        }
        when (alert.notificationType) {
            NotificationType.IN_APP -> {}
            NotificationType.EMAIL -> {
                val recipients = recipientsOf(alert.recipients)
                require(recipients.isNotEmpty()) { "Recipients are required for email notifications" }
                recipients.firstOrNull { '@' !in it }?.let { throw IllegalArgumentException("Not an email address: $it") }
            }
            NotificationType.WEBHOOK -> require(alert.webhookUrl?.matches(Regex("(?i)https?://\\S+")) == true) {
                "Webhook URL must start with http:// or https://"
            }
        }
    }

    private fun toResponses(alerts: List<DataAlert>): List<AlertResponse> {
        val reports = reportRepo.findAllById(alerts.map { it.reportId }.distinct()).associate { it.id to it.name }
        val widgets = widgetRepo.findAllById(alerts.mapNotNull { it.widgetId }.distinct()).associate { it.id to it.title }
        return alerts.map { toResponse(it).copy(reportName = reports[it.reportId], widgetTitle = widgets[it.widgetId]) }
    }

    private fun toResponse(a: DataAlert) = AlertResponse(
        id = a.id, name = a.name, description = a.description,
        reportId = a.reportId, widgetId = a.widgetId,
        conditionType = a.conditionType, fieldName = a.fieldName,
        operator = a.operator, thresholdValue = a.thresholdValue,
        thresholdHigh = a.thresholdHigh, notificationType = a.notificationType,
        recipients = a.recipients, webhookUrl = a.webhookUrl,
        isActive = a.isActive, lastCheckedAt = a.lastCheckedAt,
        lastTriggeredAt = a.lastTriggeredAt, lastValue = a.lastValue,
        consecutiveTriggers = a.consecutiveTriggers,
        checkIntervalMin = a.checkIntervalMin,
        createdAt = a.createdAt, updatedAt = a.updatedAt
    )

    private fun toEventResponse(e: AlertEvent) = AlertEventResponse(
        id = e.id, alertId = e.alertId, eventType = e.eventType,
        fieldValue = e.fieldValue, thresholdValue = e.thresholdValue,
        message = e.message, notified = e.notified, createdAt = e.createdAt
    )

    companion object {
        private const val TRIGGERED = "TRIGGERED"
        private const val RESOLVED = "RESOLVED"
        private const val ERROR = "ERROR"
        private const val MAX_INTERVAL_MIN = 43200
        private const val MIN_HISTORY = 3
        private const val DEFAULT_DEVIATIONS = 3.0
    }
}
