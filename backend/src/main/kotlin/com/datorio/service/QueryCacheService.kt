package com.datorio.service

import com.datorio.model.dto.QueryResult
import com.github.benmanes.caffeine.cache.Cache
import com.github.benmanes.caffeine.cache.Caffeine
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Service
import java.util.concurrent.TimeUnit

data class CacheKey(
    val datasourceId: Long,
    val sql: String,
    val limit: Int
)

data class CachedResult(
    val result: QueryResult,
    val sizeBytes: Long
)

data class CacheStatsResponse(
    val hitCount: Long,
    val missCount: Long,
    val hitRate: Double,
    val evictionCount: Long,
    val entryCount: Long,
    val estimatedSizeBytes: Long
)

/**
 * Results of the widget queries kept for a short time, so a report opened by many people runs its queries
 * once. Off by default: with it a report may show data up to the TTL old. The refresh button of a report,
 * the query console, alerts and schedules always run the query.
 */
@Service
class QueryCacheService(
    @Value("\${datorio.cache.enabled:false}") enabled: Boolean,
    @Value("\${datorio.cache.query-ttl-seconds:300}") ttlSeconds: Long,
    @Value("\${datorio.cache.query-max-mb:64}") private val maxMb: Long
) {
    private val log = LoggerFactory.getLogger(javaClass)

    @Volatile
    private var cacheEnabled: Boolean = enabled

    // Limited by size, not by the number of entries: one result may hold thousands of rows
    private val cache: Cache<CacheKey, CachedResult> = Caffeine.newBuilder()
        .maximumWeight(maxMb * 1024)
        .weigher<CacheKey, CachedResult> { _, value -> (value.sizeBytes / 1024 + 1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt() }
        .expireAfterWrite(ttlSeconds, TimeUnit.SECONDS)
        .recordStats()
        .build()

    /** The kept result, or null when there is none or the cache is off. */
    fun get(datasourceId: Long, sql: String, limit: Int): QueryResult? =
        if (cacheEnabled) cache.getIfPresent(CacheKey(datasourceId, sql, limit))?.result else null

    fun put(datasourceId: Long, sql: String, limit: Int, result: QueryResult) {
        if (!cacheEnabled) return
        cache.put(CacheKey(datasourceId, sql, limit), CachedResult(result, estimateSize(result)))
    }

    fun invalidateByDatasource(datasourceId: Long) {
        val keys = cache.asMap().keys.filter { it.datasourceId == datasourceId }
        cache.invalidateAll(keys)
        log.info("Invalidated {} cache entries for datasource {}", keys.size, datasourceId)
    }

    fun invalidateAll() {
        val count = cache.estimatedSize()
        cache.invalidateAll()
        log.info("Invalidated all {} cache entries", count)
    }

    fun getStats(): CacheStatsResponse {
        cache.cleanUp()
        val stats = cache.stats()
        return CacheStatsResponse(
            hitCount = stats.hitCount(),
            missCount = stats.missCount(),
            hitRate = if (stats.requestCount() > 0) stats.hitRate() else 0.0,
            evictionCount = stats.evictionCount(),
            entryCount = cache.estimatedSize(),
            estimatedSizeBytes = cache.asMap().values.sumOf { it.sizeBytes }
        )
    }

    fun isEnabled() = cacheEnabled

    fun setEnabled(enabled: Boolean) {
        cacheEnabled = enabled
        if (!enabled) invalidateAll()
        log.info("Query cache {}", if (enabled) "enabled" else "disabled")
    }

    // Two bytes per character and about 48 for the object around each value
    private fun estimateSize(result: QueryResult): Long =
        result.rows.sumOf { row -> row.values.sumOf { (it?.toString()?.length ?: 0) * 2L + 48 } }
}
