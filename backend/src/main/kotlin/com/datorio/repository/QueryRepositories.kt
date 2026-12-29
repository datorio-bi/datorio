package com.datorio.repository

import com.datorio.model.*
import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.repository.JpaRepository
import org.springframework.data.jpa.repository.Modifying
import org.springframework.data.jpa.repository.Query
import org.springframework.data.repository.query.Param
import org.springframework.stereotype.Repository
import java.time.OffsetDateTime

@Repository
interface SavedQueryRepository : JpaRepository<SavedQuery, Long> {

    // Only the statistics: saving the whole row would bring back the SQL read before a long execution
    @Modifying
    @Query("""
        UPDATE SavedQuery q SET q.executionCount = q.executionCount + 1, q.lastExecutedAt = :at,
            q.avgExecutionMs = CASE WHEN COALESCE(q.avgExecutionMs, 0) = 0 THEN :ms ELSE (q.avgExecutionMs + :ms) / 2 END
        WHERE q.id = :id
    """)
    fun addExecution(@Param("id") id: Long, @Param("ms") ms: Long, @Param("at") at: OffsetDateTime)

    fun findByDatasourceId(datasourceId: Long): List<SavedQuery>

    fun findByCreatedById(userId: Long): List<SavedQuery>

    fun findByFolderId(folderId: Long?): List<SavedQuery>

    fun findByIsFavoriteTrue(): List<SavedQuery>

    @Query("SELECT q FROM SavedQuery q WHERE LOWER(q.name) LIKE LOWER(CONCAT('%', :term, '%'))")
    fun search(@Param("term") term: String): List<SavedQuery>

    fun findByNameContainingIgnoreCaseOrDescriptionContainingIgnoreCase(name: String, description: String): List<SavedQuery>

    @Query("""
        SELECT q FROM SavedQuery q 
        WHERE (:datasourceId IS NULL OR q.datasource.id = :datasourceId)
        AND (:folderId IS NULL OR q.folder.id = :folderId)
        ORDER BY q.updatedAt DESC
    """)
    fun findFiltered(
        @Param("datasourceId") datasourceId: Long?,
        @Param("folderId") folderId: Long?,
        pageable: Pageable
    ): Page<SavedQuery>
}

@Repository
interface QueryVersionRepository : JpaRepository<QueryVersion, Long> {

    fun findByQueryIdOrderByVersionNumberDesc(queryId: Long): List<QueryVersion>

    @Query("SELECT MAX(v.versionNumber) FROM QueryVersion v WHERE v.query.id = :queryId")
    fun findMaxVersionNumber(@Param("queryId") queryId: Long): Int?
}

@Repository
interface QueryExecutionRepository : JpaRepository<QueryExecution, Long> {

    fun findByUserIdOrderByCreatedAtDesc(userId: Long, pageable: Pageable): Page<QueryExecution>

    fun findByDatasourceIdOrderByCreatedAtDesc(datasourceId: Long, pageable: Pageable): Page<QueryExecution>

    @Query("""
        SELECT e FROM QueryExecution e
        WHERE (:userId IS NULL OR e.user.id = :userId)
        AND (:dsId IS NULL OR e.datasource.id = :dsId)
        AND (:status IS NULL OR e.status = :status)
        AND e.createdAt >= :from AND e.createdAt <= :to
        AND COALESCE(e.executionMs, 0) >= :minMs
    """)
    fun findFiltered(
        @Param("userId") userId: Long?,
        @Param("dsId") datasourceId: Long?,
        @Param("status") status: ExecutionStatus?,
        @Param("from") from: OffsetDateTime,
        @Param("to") to: OffsetDateTime,
        @Param("minMs") minMs: Long,
        pageable: Pageable
    ): Page<QueryExecution>

    @Query("""
        SELECT e.datasource.id, COUNT(e), AVG(e.executionMs) 
        FROM QueryExecution e 
        WHERE e.status = 'SUCCESS' AND e.createdAt > :since
        GROUP BY e.datasource.id
    """)
    fun getExecutionStats(@Param("since") since: OffsetDateTime): List<Array<Any>>
}

@Repository
interface QueryFolderRepository : JpaRepository<QueryFolder, Long> {

    fun findByParentId(parentId: Long?): List<QueryFolder>

    fun findByParentIsNull(): List<QueryFolder>
}
