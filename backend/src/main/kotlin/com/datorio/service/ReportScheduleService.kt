package com.datorio.service

import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import com.datorio.scheduling.CronExpressions
import tools.jackson.core.JacksonException
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.time.ZoneId

@Service
class ReportScheduleService(
    private val scheduleRepo: ReportScheduleRepository,
    private val reportRepo: ReportRepository,
    private val renderService: ReportRenderService,
    private val objectMapper: ObjectMapper,
    private val emailService: EmailService,
    @Value("\${datorio.scheduling.time-zone:UTC}") timeZone: String = "UTC"
) {
    /** The zone the cron expressions are written in. */
    val zone: ZoneId = ZoneId.of(timeZone)

    private val log = LoggerFactory.getLogger(javaClass)

    @Transactional
    fun createSchedule(request: CreateScheduleRequest, username: String, userId: Long? = null): ScheduleResponse {
        require(reportRepo.existsById(request.reportId)) {
            "Report not found: ${request.reportId}"
        }
        val schedule = ReportSchedule(
            reportId = request.reportId,
            cronExpression = validateCron(request.cronExpression),
            parameters = request.parameters,
            outputFormat = request.outputFormat,
            recipients = request.recipients,
            createdBy = userId
        )
        validate(schedule)
        val saved = scheduleRepo.save(schedule)
        log.info("Created schedule id={} for report {}, cron='{}'",
            saved.id, saved.reportId, saved.cronExpression)
        return toResponse(saved)
    }

    fun getSchedule(id: Long): ScheduleResponse {
        return toResponse(find(id))
    }

    fun listSchedulesForReport(reportId: Long): List<ScheduleResponse> {
        return scheduleRepo.findByReportId(reportId).map { toResponse(it) }
    }

    fun listActiveSchedules(): List<ScheduleResponse> {
        return scheduleRepo.findActiveSchedules().map { toResponse(it) }
    }

    /** Paused schedules included, so that they can be turned on again. */
    fun listAllSchedules(): List<ScheduleResponse> =
        scheduleRepo.findAll(Sort.by("id")).map { toResponse(it) }

    @Transactional
    fun updateSchedule(id: Long, request: UpdateScheduleRequest): ScheduleResponse {
        val schedule = find(id)

        request.cronExpression?.let { schedule.cronExpression = validateCron(it) }
        request.isActive?.let { schedule.isActive = it }
        request.parameters?.let { schedule.parameters = it }
        request.outputFormat?.let { schedule.outputFormat = it }
        request.recipients?.let { schedule.recipients = it }
        validate(schedule)
        schedule.updatedAt = Instant.now()

        val saved = scheduleRepo.save(schedule)
        log.info("Updated schedule id={}", saved.id)
        return toResponse(saved)
    }

    @Transactional
    fun toggleSchedule(id: Long): ScheduleResponse {
        val schedule = find(id)
        schedule.isActive = !schedule.isActive
        schedule.updatedAt = Instant.now()
        val saved = scheduleRepo.save(schedule)
        log.info("Schedule id={} is now {}", saved.id, if (saved.isActive) "ACTIVE" else "PAUSED")
        return toResponse(saved)
    }

    @Transactional
    fun deleteSchedule(id: Long) {
        require(scheduleRepo.existsById(id)) { "Schedule not found: $id" }
        scheduleRepo.deleteById(id)
        log.info("Deleted schedule id={}", id)
    }

    /**
     * Runs a schedule now (by hand or by cron): renders the report, saves a snapshot and sends it to the
     * recipients. Not transactional, as the queries and the mail may take minutes; the status is always saved.
     */
    fun executeSchedule(scheduleId: Long, username: String): ReportSnapshot {
        val schedule = find(scheduleId)
        val startedAt = Instant.now()
        var error: String? = "The run was interrupted"
        try {
            val render = renderService.renderAndSnapshot(
                reportId = schedule.reportId,
                params = objectMapper.readValue(schedule.parameters),
                username = username,
                scheduleId = schedule.id,
                outputFormat = schedule.outputFormat,
                createdBy = schedule.createdBy
            )
            val result = render.result
            error = if (result == null) render.snapshot.errorMessage ?: "The report failed"
                else listOfNotNull(failedWidgets(result), sendToRecipients(schedule, result, username))
                    .joinToString("; ").ifEmpty { null }
            log.info("Executed schedule id={} for report {}: {}", scheduleId, schedule.reportId, error ?: "SUCCESS")
            return render.snapshot
        } catch (e: Exception) {
            error = e.message ?: e.javaClass.simpleName
            throw e
        } finally {
            scheduleRepo.saveRun(scheduleId, startedAt, if (error == null) ScheduleStatus.SUCCESS else ScheduleStatus.ERROR, error)
        }
    }

    // ── Helpers ──

    private fun find(id: Long): ReportSchedule =
        scheduleRepo.findById(id).orElseThrow { NoSuchElementException("Schedule not found: $id") }

    private fun failedWidgets(result: RenderReportResponse): String? =
        result.widgets.filter { it.error != null }
            .joinToString("; ") { "${it.title ?: "Widget ${it.widgetId}"}: ${it.error}" }
            .ifEmpty { null }

    /** The recipients of the schedule get the report in its output format; returns the error text, if any. */
    private fun sendToRecipients(schedule: ReportSchedule, result: RenderReportResponse, username: String): String? {
        val recipients: List<String> = objectMapper.readValue(schedule.recipients)
        if (recipients.isEmpty()) return null
        val format = if (schedule.outputFormat == OutputFormat.JSON) "CSV" else schedule.outputFormat.name
        val delivery = emailService.sendReportEmail(
            EmailDeliveryRequest(reportId = schedule.reportId, recipients = recipients, format = format), username, result
        )
        return if (delivery.success) null else delivery.message
    }

    /** The coming runs of a cron expression, for the schedule form. */
    fun preview(cronExpression: String): SchedulePreview =
        SchedulePreview(zone.id, CronExpressions.nextRuns(CronExpressions.parse(cronExpression), Instant.now(), zone, 3))

    /** A schedule that would fail at every run is refused when it is saved. */
    private fun validate(schedule: ReportSchedule) {
        require(schedule.outputFormat != OutputFormat.PDF) { "PDF is made in the browser only; choose CSV or EXCEL for a schedule" }
        require(isJson(schedule.parameters) { it.isObject }) { "Schedule parameters must be a JSON object" }
        require(isJson(schedule.recipients) { node -> node.isArray && node.all { it.isString } }) { "Recipients must be a JSON array of email addresses" }
        val recipients: List<String> = objectMapper.readValue(schedule.recipients)
        recipients.firstOrNull { '@' !in it }?.let { throw IllegalArgumentException("Not an email address: $it") }
    }

    private fun isJson(text: String, check: (JsonNode) -> Boolean): Boolean =
        try { check(objectMapper.readTree(text)) } catch (_: JacksonException) { false }

    /** Checks the expression and returns it in the stored five-field form. */
    private fun validateCron(expression: String): String {
        CronExpressions.parse(expression)
        val parts = expression.trim().split(Regex("\\s+"))
        return if (parts.size == 6 && parts[0] == "0") parts.drop(1).joinToString(" ") else parts.joinToString(" ")
    }

    private fun nextRun(cron: String): Instant? =
        try { CronExpressions.nextRuns(CronExpressions.parse(cron), Instant.now(), zone, 1).firstOrNull() } catch (_: IllegalArgumentException) { null }

    private fun toResponse(s: ReportSchedule): ScheduleResponse {
        val reportName = try {
            reportRepo.findById(s.reportId).orElse(null)?.name
        } catch (_: Exception) { null }

        return ScheduleResponse(
            id = s.id, reportId = s.reportId, reportName = reportName,
            cronExpression = s.cronExpression, isActive = s.isActive,
            parameters = s.parameters, outputFormat = s.outputFormat,
            recipients = s.recipients, lastRunAt = s.lastRunAt,
            lastStatus = s.lastStatus, lastError = s.lastError,
            createdBy = s.createdBy, createdAt = s.createdAt, updatedAt = s.updatedAt,
            nextRunAt = if (s.isActive) nextRun(s.cronExpression) else null, timeZone = zone.id
        )
    }
}
