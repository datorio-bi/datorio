package com.datorio.controller

import com.datorio.model.dto.*
import com.datorio.service.ReportAccess
import com.datorio.service.VisualizationService
import jakarta.validation.Valid
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.Authentication

@RestController
@RequestMapping("/visualization")
class VisualizationController(
    private val vizService: VisualizationService,
    private val reportAccess: ReportAccess
) {

    // ─── Annotations ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/annotations/widget/{widgetId}")
    fun getAnnotations(@PathVariable widgetId: Long, auth: Authentication): ResponseEntity<List<AnnotationResponse>> {
        reportAccess.requireOpenWidget(widgetId, auth)
        return ResponseEntity.ok(vizService.getAnnotations(widgetId))
    }

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/annotations/widgets")
    fun getAnnotationsForWidgets(
        @RequestParam widgetIds: List<Long>,
        auth: Authentication
    ): ResponseEntity<Map<Long, List<AnnotationResponse>>> =
        ResponseEntity.ok(vizService.getAnnotationsForWidgets(reportAccess.openWidgets(widgetIds, auth)))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/annotations")
    fun createAnnotation(
        @Valid @RequestBody request: AnnotationRequest
    ): ResponseEntity<AnnotationResponse> =
        ResponseEntity.ok(vizService.createAnnotation(request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PutMapping("/annotations/{id}")
    fun updateAnnotation(
        @PathVariable id: Long,
        @Valid @RequestBody request: AnnotationRequest
    ): ResponseEntity<AnnotationResponse> =
        ResponseEntity.ok(vizService.updateAnnotation(id, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/annotations/{id}")
    fun deleteAnnotation(@PathVariable id: Long): ResponseEntity<Void> {
        vizService.deleteAnnotation(id)
        return ResponseEntity.noContent().build()
    }

    // ─── Tooltips ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/tooltips/widget/{widgetId}")
    fun getTooltip(@PathVariable widgetId: Long, auth: Authentication): ResponseEntity<TooltipConfigResponse> {
        reportAccess.requireOpenWidget(widgetId, auth)
        return vizService.getTooltipConfig(widgetId)?.let { ResponseEntity.ok(it) } ?: ResponseEntity.noContent().build()
    }

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/tooltips/widgets")
    fun getTooltips(
        @RequestParam widgetIds: List<Long>,
        auth: Authentication
    ): ResponseEntity<Map<Long, TooltipConfigResponse>> =
        ResponseEntity.ok(vizService.getTooltipConfigs(reportAccess.openWidgets(widgetIds, auth)))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/tooltips")
    fun saveTooltip(
        @Valid @RequestBody request: TooltipConfigRequest
    ): ResponseEntity<TooltipConfigResponse> =
        ResponseEntity.ok(vizService.saveTooltipConfig(request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/tooltips/widget/{widgetId}")
    fun deleteTooltip(@PathVariable widgetId: Long): ResponseEntity<Void> {
        vizService.deleteTooltipConfig(widgetId)
        return ResponseEntity.noContent().build()
    }

    // ─── Containers ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/containers/{reportId}")
    fun getContainers(@PathVariable reportId: Long, auth: Authentication): ResponseEntity<List<ContainerResponse>> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(vizService.getContainers(reportId))
    }

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/containers")
    fun createContainer(
        @Valid @RequestBody request: ContainerRequest
    ): ResponseEntity<ContainerResponse> =
        ResponseEntity.ok(vizService.createContainer(request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PutMapping("/containers/{id}")
    fun updateContainer(
        @PathVariable id: Long,
        @Valid @RequestBody request: ContainerRequest
    ): ResponseEntity<ContainerResponse> =
        ResponseEntity.ok(vizService.updateContainer(id, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/containers/{id}")
    fun deleteContainer(@PathVariable id: Long): ResponseEntity<Void> {
        vizService.deleteContainer(id)
        return ResponseEntity.noContent().build()
    }
}
