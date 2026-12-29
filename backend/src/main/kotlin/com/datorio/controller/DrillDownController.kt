package com.datorio.controller

import com.datorio.model.dto.*
import com.datorio.service.DrillDownService
import com.datorio.service.ReportAccess
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/drill-actions")
class DrillDownController(
    private val drillDownService: DrillDownService,
    private val reportAccess: ReportAccess
) {

    @PostMapping
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun create(@RequestBody request: DrillActionCreateRequest): ResponseEntity<DrillActionResponse> {
        return ResponseEntity.status(HttpStatus.CREATED).body(drillDownService.create(request))
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun getById(@PathVariable id: Long, auth: Authentication): DrillActionResponse =
        drillDownService.getById(id).also { reportAccess.requireOpenWidget(it.sourceWidgetId, auth) }

    @PutMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun update(
        @PathVariable id: Long,
        @RequestBody request: DrillActionUpdateRequest
    ): DrillActionResponse {
        return drillDownService.update(id, request)
    }

    @DeleteMapping("/{id}")
    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    fun delete(@PathVariable id: Long): ResponseEntity<Void> {
        drillDownService.delete(id)
        return ResponseEntity.noContent().build()
    }

    // ── Query actions ──

    @GetMapping("/widget/{widgetId}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun getActionsForWidget(@PathVariable widgetId: Long, auth: Authentication): List<DrillActionResponse> {
        reportAccess.requireOpenWidget(widgetId, auth)
        return drillDownService.getActionsForWidget(widgetId)
    }

    @GetMapping("/report/{reportId}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun getActionsForReport(@PathVariable reportId: Long, auth: Authentication): Map<Long, List<DrillActionResponse>> {
        reportAccess.requireOpen(reportId, auth)
        return drillDownService.getActionsForReport(reportId)
    }

    // ── Navigation ──

    @PostMapping("/navigate")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun navigate(@RequestBody request: DrillNavigateRequest, auth: Authentication): DrillNavigateResponse {
        reportAccess.requireOpenWidget(drillDownService.getById(request.actionId).sourceWidgetId, auth)
        return drillDownService.resolveNavigation(request).also { reportAccess.requireOpen(it.targetReportId, auth) }
    }
}
