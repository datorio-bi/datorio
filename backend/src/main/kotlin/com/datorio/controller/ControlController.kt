package com.datorio.controller

import com.datorio.model.dto.*
import com.datorio.service.ControlService
import com.datorio.service.ReportAccess
import jakarta.validation.Valid
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.Authentication

@RestController
@RequestMapping("/controls")
class ControlController(
    private val controlService: ControlService,
    private val reportAccess: ReportAccess
) {

    // ─── Global Filter Config ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/filters/{reportId}")
    fun getFilters(@PathVariable reportId: Long, auth: Authentication): ResponseEntity<List<GlobalFilterConfigResponse>> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(controlService.getFiltersForReport(reportId))
    }

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/filters/{reportId}/active")
    fun getActiveFilters(@PathVariable reportId: Long, auth: Authentication): ResponseEntity<List<GlobalFilterConfigResponse>> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(controlService.getActiveFilters(reportId))
    }

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/filters/{reportId}/sources")
    fun getFilterSources(@PathVariable reportId: Long, auth: Authentication): ResponseEntity<List<GlobalFilterConfigResponse>> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(controlService.getFilterSources(reportId))
    }

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/filters")
    fun saveFilter(
        @Valid @RequestBody request: GlobalFilterConfigRequest
    ): ResponseEntity<GlobalFilterConfigResponse> =
        ResponseEntity.ok(controlService.saveFilterConfig(request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/filters/{reportId}/{widgetId}")
    fun deleteFilter(
        @PathVariable reportId: Long,
        @PathVariable widgetId: Long
    ): ResponseEntity<Void> {
        controlService.deleteFilterConfig(reportId, widgetId)
        return ResponseEntity.noContent().build()
    }

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/filters/{reportId}/resolve-targets")
    fun resolveTargets(
        @PathVariable reportId: Long,
        @RequestParam sourceWidgetId: Long,
        @RequestBody allWidgetIds: List<Long>
    ): ResponseEntity<List<Long>> =
        ResponseEntity.ok(controlService.resolveFilterTargets(reportId, sourceWidgetId, allWidgetIds))

    // ─── Parameter Controls ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/parameters/{reportId}")
    fun getParameterControls(
        @PathVariable reportId: Long,
        auth: Authentication
    ): ResponseEntity<List<ParameterControlResponse>> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(controlService.getParameterControls(reportId))
    }

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/parameters")
    fun saveParameterControl(
        @Valid @RequestBody request: ParameterControlRequest
    ): ResponseEntity<ParameterControlResponse> =
        ResponseEntity.ok(controlService.saveParameterControl(request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/parameters/{reportId}/{parameterName}")
    fun deleteParameterControl(
        @PathVariable reportId: Long,
        @PathVariable parameterName: String
    ): ResponseEntity<Void> {
        controlService.deleteParameterControl(reportId, parameterName)
        return ResponseEntity.noContent().build()
    }

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/parameters/{reportId}/{parameterName}/options")
    fun loadOptions(
        @PathVariable reportId: Long,
        @PathVariable parameterName: String,
        @RequestParam allParams: Map<String, String>,
        auth: Authentication
    ): ResponseEntity<ParameterOptionsResponse> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(controlService.loadParameterOptions(reportId, parameterName, allParams))
    }

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/parameters/{reportId}/{parameterName}/search")
    fun searchOptions(
        @PathVariable reportId: Long,
        @PathVariable parameterName: String,
        @RequestParam allParams: Map<String, String>,
        auth: Authentication
    ): ResponseEntity<ParameterOptionsResponse> {
        reportAccess.requireOpen(reportId, auth)
        val q = allParams["q"] ?: ""
        val column = allParams["column"] ?: ""
        val limit = allParams["limit"]?.toIntOrNull() ?: 50
        val parentValues = allParams.filterKeys { it !in setOf("q", "column", "limit") }
        return ResponseEntity.ok(
            controlService.searchParameterOptions(reportId, parameterName, q, column, limit, parentValues)
        )
    }
}
