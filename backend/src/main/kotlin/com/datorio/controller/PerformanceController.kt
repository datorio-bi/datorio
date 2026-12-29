package com.datorio.controller

import com.datorio.datasource.ConnectionManager
import com.datorio.model.dto.*
import com.datorio.repository.DataSourceRepository
import com.datorio.service.QueryCacheService
import com.datorio.service.QueryOptimizationService
import org.springframework.http.ResponseEntity
import org.springframework.security.access.prepost.PreAuthorize
import org.springframework.web.bind.annotation.*
import java.lang.management.ManagementFactory

@RestController
@RequestMapping("/performance")
class PerformanceController(
    private val cacheService: QueryCacheService,
    private val optimizationService: QueryOptimizationService,
    private val connectionManager: ConnectionManager,
    private val dataSourceRepository: DataSourceRepository
) {

    // ── Cache Management ──

    @GetMapping("/cache/stats")
    @PreAuthorize("hasAuthority('SYSTEM_ADMIN')")
    fun getCacheStats(): CacheStatsDto {
        val stats = cacheService.getStats()
        return CacheStatsDto(
            hitCount = stats.hitCount,
            missCount = stats.missCount,
            hitRate = stats.hitRate,
            evictionCount = stats.evictionCount,
            entryCount = stats.entryCount,
            estimatedSizeBytes = stats.estimatedSizeBytes,
            enabled = cacheService.isEnabled()
        )
    }

    @PostMapping("/cache/invalidate")
    @PreAuthorize("hasAuthority('SYSTEM_ADMIN')")
    fun invalidateCache(): ResponseEntity<Map<String, String>> {
        cacheService.invalidateAll()
        return ResponseEntity.ok(mapOf("message" to "Cache cleared"))
    }

    @PostMapping("/cache/invalidate/datasource/{id}")
    @PreAuthorize("hasAuthority('SYSTEM_ADMIN')")
    fun invalidateDatasourceCache(@PathVariable id: Long): ResponseEntity<Map<String, String>> {
        cacheService.invalidateByDatasource(id)
        return ResponseEntity.ok(mapOf("message" to "Cache cleared for datasource $id"))
    }

    @PostMapping("/cache/toggle")
    @PreAuthorize("hasAuthority('SYSTEM_ADMIN')")
    fun toggleCache(@RequestParam enabled: Boolean): ResponseEntity<Map<String, Any>> {
        cacheService.setEnabled(enabled)
        return ResponseEntity.ok(mapOf("enabled" to enabled, "message" to "Cache ${if (enabled) "enabled" else "disabled"}"))
    }

    // ── Connection Pool Stats ──

    @GetMapping("/pools")
    @PreAuthorize("hasAuthority('SYSTEM_ADMIN')")
    fun getPoolStats(): List<PoolStatsDto> = poolStats()

    // Only the pools already open: asking for the others would connect to every data source
    private fun poolStats(): List<PoolStatsDto> = dataSourceRepository.findAll().mapNotNull { ds ->
        val pool = connectionManager.openPool(ds.id) ?: return@mapNotNull null
        val state = pool.hikariPoolMXBean ?: return@mapNotNull null
        PoolStatsDto(
            datasourceId = ds.id,
            datasourceName = ds.name,
            activeConnections = state.activeConnections,
            idleConnections = state.idleConnections,
            totalConnections = state.totalConnections,
            maxPoolSize = pool.maximumPoolSize,
            waitingThreads = state.threadsAwaitingConnection
        )
    }

    // ── System Health ──

    @GetMapping("/health")
    @PreAuthorize("hasAuthority('SYSTEM_ADMIN')")
    fun getSystemHealth(): SystemHealthDto {
        val cacheStats = cacheService.getStats()

        val runtime = Runtime.getRuntime()
        val uptime = ManagementFactory.getRuntimeMXBean().uptime
        val hours = uptime / 3600000
        val minutes = (uptime % 3600000) / 60000

        return SystemHealthDto(
            cache = CacheStatsDto(
                cacheStats.hitCount, cacheStats.missCount, cacheStats.hitRate,
                cacheStats.evictionCount, cacheStats.entryCount, cacheStats.estimatedSizeBytes,
                cacheService.isEnabled()
            ),
            connectionPools = poolStats(),
            jvmHeapUsedMb = (runtime.totalMemory() - runtime.freeMemory()) / (1024 * 1024),
            jvmHeapMaxMb = runtime.maxMemory() / (1024 * 1024),
            uptime = "${hours}h ${minutes}m"
        )
    }

    // ── Query Optimization ──

    @PostMapping("/explain")
    @PreAuthorize("hasAuthority('QUERY_EXECUTE')")
    fun explain(@RequestBody request: ExplainRequest): ExplainResponse {
        val plan = optimizationService.explain(request.datasourceId, request.sql)
        return ExplainResponse(
            plan = plan.planLines,
            estimatedCost = plan.estimatedCost,
            estimatedRows = plan.estimatedRows,
            warnings = plan.warnings,
            suggestions = plan.suggestions
        )
    }

    @PostMapping("/analyze")
    @PreAuthorize("hasAuthority('QUERY_EXECUTE')")
    fun quickAnalyze(@RequestBody request: QuickAnalysisRequest): List<String> {
        return optimizationService.quickAnalysis(request.sql)
    }
}
