package com.datorio.controller

import com.datorio.model.dto.JobStatusResponse
import com.datorio.model.dto.RunJobRequest
import com.datorio.model.dto.RunJobResponse
import com.datorio.service.JobRunService
import com.datorio.service.ReportAccess
import org.springframework.http.ResponseEntity
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.security.core.Authentication
import org.springframework.web.bind.annotation.*

/** RUN_JOB buttons: start the job of a button with the parameter values of the report, follow its progress. */
@RestController
@RequestMapping("/reports")
class JobRunController(
    private val jobRunService: JobRunService,
    private val reportAccess: ReportAccess
) {

    @PostMapping("/{reportId}/widgets/{widgetId}/run-job")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun runJob(
        @PathVariable reportId: Long,
        @PathVariable widgetId: Long,
        @RequestBody(required = false) request: RunJobRequest?,
        auth: Authentication
    ): ResponseEntity<RunJobResponse> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(
            jobRunService.runJob(reportId, widgetId, request?.parameters ?: emptyMap(), auth.name)
        )
    }

    /** The run id goes as a query parameter: Airflow run ids contain ":" and "+". */
    @GetMapping("/{reportId}/widgets/{widgetId}/run-job/status")
    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    fun jobStatus(
        @PathVariable reportId: Long,
        @PathVariable widgetId: Long,
        @RequestParam runId: String,
        auth: Authentication
    ): ResponseEntity<JobStatusResponse> {
        reportAccess.requireOpen(reportId, auth)
        return ResponseEntity.ok(jobRunService.getJobStatus(reportId, widgetId, runId))
    }
}
