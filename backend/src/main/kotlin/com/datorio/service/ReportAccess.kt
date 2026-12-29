package com.datorio.service

import com.datorio.repository.ReportRepository
import com.datorio.repository.ReportWidgetRepository
import com.datorio.repository.UserRepository
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.core.Authentication
import org.springframework.stereotype.Service

/** Who may open a report: editors and admins open every report, others their own and the ones shared with them. */
@Service
class ReportAccess(
    private val userRepository: UserRepository,
    private val objectPermissionService: ObjectPermissionService,
    private val widgetRepo: ReportWidgetRepository,
    private val reportRepo: ReportRepository
) {

    fun canOpenAll(auth: Authentication): Boolean = auth.authorities.any { it.authority in OPEN_ALL }

    fun userId(auth: Authentication): Long = userRepository.findByUsername(auth.name).map { it.id }.orElse(0L)

    fun canOpen(reportId: Long, auth: Authentication): Boolean =
        canOpenAll(auth) || objectPermissionService.canAccess("REPORT", reportId, userId(auth))

    /** Answers 403 (GlobalExceptionHandler) when the user may not open the report. */
    fun requireOpen(reportId: Long, auth: Authentication) {
        if (!canOpen(reportId, auth)) throw AccessDeniedException("No access to report $reportId")
    }

    /** The same rule for data found by a widget. */
    fun requireOpenWidget(widgetId: Long, auth: Authentication) {
        if (canOpenAll(auth)) return
        val reportId = reportIdOf(widgetId) ?: throw AccessDeniedException("No access to widget $widgetId")
        requireOpen(reportId, auth)
    }

    /** The widgets of the list that belong to reports the user may open. */
    fun openWidgets(widgetIds: List<Long>, auth: Authentication): List<Long> {
        if (canOpenAll(auth)) return widgetIds
        val allowed = HashMap<Long, Boolean>()
        return widgetIds.filter { id ->
            reportIdOf(id)?.let { reportId -> allowed.getOrPut(reportId) { canOpen(reportId, auth) } } ?: false
        }
    }

    /** Names of the reports of the list that still exist and may be opened by the user. */
    fun openReportNames(reportIds: Collection<Long>, auth: Authentication): Map<Long, String> =
        reportRepo.findAllById(reportIds.distinct()).filter { canOpen(it.id, auth) }.associate { it.id to it.name }

    private fun reportIdOf(widgetId: Long): Long? = widgetRepo.findReportId(widgetId)

    companion object {
        private val OPEN_ALL = setOf("REPORT_EDIT", "SYSTEM_ADMIN")
    }
}
