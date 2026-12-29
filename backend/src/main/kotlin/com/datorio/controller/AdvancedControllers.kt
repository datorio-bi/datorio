package com.datorio.controller

import com.datorio.model.dto.*
import com.datorio.service.*
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.*

// ═══════════════════════════════════════════════
//  Calculated Fields
// ═══════════════════════════════════════════════

@RestController
@RequestMapping("/calculated-fields")
class CalculatedFieldController(
    private val calcService: CalculatedFieldService,
    private val reportAccess: ReportAccess
) {

    @PostMapping
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun create(@RequestBody request: CalcFieldCreateRequest): ResponseEntity<CalcFieldResponse> {
        return ResponseEntity.status(HttpStatus.CREATED).body(calcService.create(request))
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun getById(@PathVariable id: Long, auth: Authentication): CalcFieldResponse =
        calcService.getById(id).also { reportAccess.requireOpen(it.reportId, auth) }

    @GetMapping("/report/{reportId}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun listForReport(@PathVariable reportId: Long, auth: Authentication): List<CalcFieldResponse> {
        reportAccess.requireOpen(reportId, auth)
        return calcService.listForReport(reportId)
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun update(@PathVariable id: Long, @RequestBody request: CalcFieldUpdateRequest): CalcFieldResponse =
        calcService.update(id, request)

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun delete(@PathVariable id: Long): ResponseEntity<Void> {
        calcService.delete(id)
        return ResponseEntity.noContent().build()
    }
}

// ═══════════════════════════════════════════════
//  Data Alerts
// ═══════════════════════════════════════════════

@RestController
@RequestMapping("/alerts")
class DataAlertController(
    private val alertService: DataAlertService,
    private val reportAccess: ReportAccess
) {

    @PostMapping
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun create(@RequestBody request: AlertCreateRequest, auth: Authentication): ResponseEntity<AlertResponse> {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(alertService.create(request, reportAccess.userId(auth).takeIf { it > 0 }))
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun getById(@PathVariable id: Long, auth: Authentication): AlertResponse = openAlert(id, auth)

    @GetMapping("/report/{reportId}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun listForReport(@PathVariable reportId: Long, auth: Authentication): List<AlertResponse> {
        reportAccess.requireOpen(reportId, auth)
        return alertService.listForReport(reportId)
    }

    /** All alerts, paused included, of the reports the user may open. */
    @GetMapping
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun listAll(auth: Authentication): List<AlertResponse> = openOnly(alertService.listAll(), auth)

    @GetMapping("/active")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun listActive(auth: Authentication): List<AlertResponse> = openOnly(alertService.listActive(), auth)

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun update(@PathVariable id: Long, @RequestBody request: AlertUpdateRequest): AlertResponse =
        alertService.update(id, request)

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun delete(@PathVariable id: Long): ResponseEntity<Void> {
        alertService.delete(id)
        return ResponseEntity.noContent().build()
    }

    @PostMapping("/{id}/check")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun checkAlert(@PathVariable id: Long): AlertCheckResult = alertService.checkAlert(id)

    @PostMapping("/check-all")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun checkAll(): List<AlertCheckResult> = alertService.checkDueAlerts()

    @GetMapping("/{id}/events")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun getEvents(
        @PathVariable id: Long,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") size: Int,
        auth: Authentication
    ): List<AlertEventResponse> {
        openAlert(id, auth)
        return alertService.getEvents(id, page, size.coerceIn(1, 200))
    }

    private fun openAlert(id: Long, auth: Authentication): AlertResponse =
        alertService.getById(id).also { reportAccess.requireOpen(it.reportId, auth) }

    private fun openOnly(alerts: List<AlertResponse>, auth: Authentication): List<AlertResponse> {
        val open = alerts.map { it.reportId }.distinct().filter { reportAccess.canOpen(it, auth) }.toSet()
        return alerts.filter { it.reportId in open }
    }
}

// ═══════════════════════════════════════════════
//  Bookmarks
// ═══════════════════════════════════════════════

@RestController
@RequestMapping("/bookmarks")
@PreAuthorize("hasAuthority('REPORT_VIEW')")
class BookmarkController(
    private val bookmarkService: BookmarkService,
    private val reportAccess: ReportAccess
) {

    @PostMapping
    fun create(@RequestBody request: BookmarkCreateRequest, auth: Authentication): ResponseEntity<BookmarkResponse> {
        reportAccess.requireOpen(request.reportId, auth)
        return ResponseEntity.status(HttpStatus.CREATED).body(bookmarkService.create(request, owner(auth)))
    }

    @GetMapping("/{id}")
    fun getById(@PathVariable id: Long, auth: Authentication): BookmarkResponse =
        bookmarkService.getById(id, owner(auth)).also { reportAccess.requireOpen(it.reportId, auth) }

    @GetMapping("/report/{reportId}")
    fun listForReport(@PathVariable reportId: Long, auth: Authentication): List<BookmarkResponse> {
        reportAccess.requireOpen(reportId, auth)
        return bookmarkService.listForReport(reportId, owner(auth))
    }

    @GetMapping("/report/{reportId}/default")
    fun getDefault(@PathVariable reportId: Long, auth: Authentication): ResponseEntity<BookmarkResponse> {
        reportAccess.requireOpen(reportId, auth)
        return bookmarkService.getDefaultBookmark(reportId, owner(auth))?.let { ResponseEntity.ok(it) }
            ?: ResponseEntity.noContent().build()
    }

    @PutMapping("/{id}")
    fun update(@PathVariable id: Long, @RequestBody request: BookmarkUpdateRequest, auth: Authentication): BookmarkResponse =
        bookmarkService.update(id, request, owner(auth))

    @DeleteMapping("/{id}")
    fun delete(@PathVariable id: Long, auth: Authentication): ResponseEntity<Void> {
        bookmarkService.delete(id, owner(auth))
        return ResponseEntity.noContent().build()
    }

    private fun owner(auth: Authentication) =
        BookmarkService.Owner(reportAccess.userId(auth), auth.name, reportAccess.canOpenAll(auth))
}
