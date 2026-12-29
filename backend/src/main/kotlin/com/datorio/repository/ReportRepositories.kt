package com.datorio.repository

import com.datorio.model.*
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.stereotype.Repository
import org.springframework.transaction.annotation.Transactional

@Repository
interface ReportRepository : JpaRepository<Report, Long> {

    fun findBySlug(slug: String): java.util.Optional<Report>

    fun findByStatus(status: ReportStatus, pageable: Pageable): Page<Report>

    fun findByCreatedBy(userId: Long, pageable: Pageable): Page<Report>

    fun findByIsTemplateTrue(pageable: Pageable): Page<Report>

    fun findByIsTemplateTrueAndTemplateCategory(category: String, pageable: Pageable): Page<Report>

    @Query("SELECT DISTINCT r.templateCategory FROM Report r WHERE r.isTemplate = true AND r.templateCategory IS NOT NULL ORDER BY r.templateCategory")
    fun findDistinctTemplateCategories(): List<String>

    @Query("SELECT r FROM Report r WHERE r.folderId = :folderId ORDER BY r.name")
    fun findByFolderId(folderId: Long, pageable: Pageable): Page<Report>

    @Query("SELECT r FROM Report r WHERE LOWER(r.name) LIKE LOWER(CONCAT('%', :term, '%'))")
    fun searchByName(term: String, pageable: Pageable): Page<Report>

    fun findByNameContainingIgnoreCaseOrDescriptionContainingIgnoreCase(name: String, description: String): List<Report>

    @Query("""
        SELECT r FROM Report r
        WHERE (:status IS NULL OR r.status = :status)
        AND (:createdBy IS NULL OR r.createdBy = :createdBy)
        AND (:folderId IS NULL OR r.folderId = :folderId)
        ORDER BY r.updatedAt DESC
    """)
    fun findFiltered(
        status: ReportStatus?,
        createdBy: Long?,
        folderId: Long?,
        pageable: Pageable
    ): Page<Report>

    @Query("""
        SELECT DISTINCT r FROM Report r
        WHERE (:status IS NULL OR r.status = :status)
        AND (:folderId IS NULL OR r.folderId = :folderId)
        AND (
            r.createdBy = :userId
            OR EXISTS (
                SELECT p FROM ObjectPermission p
                WHERE p.objectType = 'REPORT' AND p.objectId = r.id
                AND (p.user.id = :userId OR p.role.id IN :roleIds)
            )
        )
        ORDER BY r.updatedAt DESC
    """)
    fun findFilteredForViewer(
        status: ReportStatus?,
        folderId: Long?,
        userId: Long,
        roleIds: Collection<Long>,
        pageable: Pageable
    ): Page<Report>

    @Query("""
        SELECT DISTINCT r FROM Report r
        WHERE LOWER(r.name) LIKE LOWER(CONCAT('%', :term, '%'))
        AND (
            r.createdBy = :userId
            OR EXISTS (
                SELECT p FROM ObjectPermission p
                WHERE p.objectType = 'REPORT' AND p.objectId = r.id
                AND (p.user.id = :userId OR p.role.id IN :roleIds)
            )
        )
    """)
    fun searchByNameForViewer(
        term: String,
        userId: Long,
        roleIds: Collection<Long>,
        pageable: Pageable
    ): Page<Report>
}

@Repository
interface ReportParameterRepository : JpaRepository<ReportParameter, Long> {

    fun findByReportIdOrderBySortOrder(reportId: Long): List<ReportParameter>

    fun deleteByReportId(reportId: Long)

    fun countByReportId(reportId: Long): Long
}

@Repository
interface ReportWidgetRepository : JpaRepository<ReportWidget, Long> {

    @Query("SELECT w.id FROM ReportWidget w WHERE w.report.id = :reportId")
    fun findIdsByReport(reportId: Long): List<Long>

    fun countByDatasourceId(datasourceId: Long): Long

    @Query("SELECT w.report.id FROM ReportWidget w WHERE w.id = :widgetId")
    fun findReportId(widgetId: Long): Long?

    fun findByReportIdOrderBySortOrder(reportId: Long): List<ReportWidget>

    fun findByQueryId(queryId: Long): List<ReportWidget>

    fun deleteByReportId(reportId: Long)

    fun countByReportId(reportId: Long): Long
}

@Repository
interface DashboardReportRepository : JpaRepository<DashboardReport, Long> {

    fun findByDashboardIdOrderBySortOrder(dashboardId: Long): List<DashboardReport>

    fun findByReportId(reportId: Long): List<DashboardReport>

    fun deleteByDashboardIdAndReportId(dashboardId: Long, reportId: Long)
}

@Repository
interface ReportScheduleRepository : JpaRepository<ReportSchedule, Long> {

    fun findByReportId(reportId: Long): List<ReportSchedule>

    fun findByIsActiveTrue(): List<ReportSchedule>

    @Query("SELECT s FROM ReportSchedule s WHERE s.isActive = true ORDER BY s.updatedAt ASC")
    fun findActiveSchedules(): List<ReportSchedule>

    // Only the run state: the schedule may have been edited while the report was running
    @Transactional
    @Modifying
    @Query("UPDATE ReportSchedule s SET s.lastRunAt = :at, s.lastStatus = :status, s.lastError = :error WHERE s.id = :id")
    fun saveRun(id: Long, at: java.time.Instant, status: ScheduleStatus, error: String?)
}

@Repository
interface ReportSnapshotRepository : JpaRepository<ReportSnapshot, Long> {

    fun findByReportIdOrderByCreatedAtDesc(reportId: Long, pageable: Pageable): Page<ReportSnapshot>

    fun findByScheduleIdOrderByCreatedAtDesc(scheduleId: Long, pageable: Pageable): Page<ReportSnapshot>

    @Query("SELECT s FROM ReportSnapshot s WHERE s.reportId = :reportId ORDER BY s.createdAt DESC")
    fun findLatestByReportId(reportId: Long, pageable: Pageable): Page<ReportSnapshot>
}
