package com.datorio.controller

import com.datorio.model.dto.*
import com.datorio.service.ExportService
import com.datorio.service.EmailService
import com.datorio.service.ReportAccess
import org.springframework.http.*
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/export")
class ExportController(
    private val exportService: ExportService,
    private val emailService: EmailService,
    private val reportAccess: ReportAccess
) {
    /**
     * Export report directly (streaming download).
     */
    @PostMapping("/reports/{reportId}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun exportReport(
        @PathVariable reportId: Long,
        @RequestBody request: ExportRequest,
        auth: Authentication
    ): ResponseEntity<ByteArray> {
        reportAccess.requireOpen(reportId, auth)
        val (bytes, filename) = exportService.exportReport(reportId, request, auth.name)

        val contentType = when (request.format.uppercase()) {
            "CSV" -> MediaType.parseMediaType("text/csv; charset=UTF-8")
            "EXCEL", "XLSX" -> MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            "PDF" -> MediaType.APPLICATION_PDF
            else -> MediaType.APPLICATION_OCTET_STREAM
        }

        return ResponseEntity.ok()
            .contentType(contentType)
            .header(HttpHeaders.CONTENT_DISPOSITION, attachment(filename))
            .header(HttpHeaders.CONTENT_LENGTH, bytes.size.toString())
            .body(bytes)
    }

    /**
     * Export and save as snapshot (returns download URL).
     */
    @PostMapping("/reports/{reportId}/save")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun exportAndSave(
        @PathVariable reportId: Long,
        @RequestBody request: ExportRequest,
        auth: Authentication
    ): ResponseEntity<ExportStatusResponse> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(exportService.exportAndSave(reportId, request, auth.name, reportAccess.userId(auth).takeIf { it > 0 }))
    }

    /**
     * Download a previously saved export by snapshot ID.
     */
    @GetMapping("/download/{snapshotId}")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun downloadExport(@PathVariable snapshotId: Long, auth: Authentication): ResponseEntity<ByteArray> {
        val reportId = exportService.reportOfExport(snapshotId) ?: return ResponseEntity.notFound().build()
        reportAccess.requireOpen(reportId, auth)
        val result = exportService.getExportFile(snapshotId)
            ?: return ResponseEntity.notFound().build()

        val (bytes, filename, contentType) = result

        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType(contentType))
            .header(HttpHeaders.CONTENT_DISPOSITION, attachment(filename))
            .body(bytes)
    }

    /**
     * Send report via email.
     */
    @PostMapping("/reports/{reportId}/email")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun emailReport(
        @PathVariable reportId: Long,
        @RequestBody request: EmailDeliveryRequest,
        auth: Authentication
    ): ResponseEntity<EmailDeliveryResponse> {
        reportAccess.requireOpen(reportId, auth)
        val emailRequest = request.copy(reportId = reportId)
        return ResponseEntity.ok(emailService.sendReportEmail(emailRequest, auth.name))
    }

    /** The name in both forms: file names with letters outside ASCII need filename*. */
    private fun attachment(filename: String): String =
        ContentDisposition.attachment().filename(filename, Charsets.UTF_8).build().toString()
}
