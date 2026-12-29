package com.datorio.service

import com.datorio.model.dto.QueryResult
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class QueryCacheServiceTest {

    private fun result(value: String) = QueryResult(columns = emptyList(), rows = listOf(mapOf("a" to value)), rowCount = 1, executionTimeMs = 1)

    @Test
    fun `off by default and keeps nothing while it is off`() {
        val cache = QueryCacheService(false, 60, 1)
        cache.put(1, "SELECT 1", 10, result("x"))
        assertNull(cache.get(1, "SELECT 1", 10))
        cache.setEnabled(true)
        assertNull(cache.get(1, "SELECT 1", 10))
    }

    @Test
    fun `a result belongs to its data source, query and limit`() {
        val cache = QueryCacheService(true, 60, 1)
        cache.put(1, "SELECT 1", 10, result("x"))
        assertEquals("x", cache.get(1, "SELECT 1", 10)!!.rows[0]["a"])
        assertNull(cache.get(2, "SELECT 1", 10))
        assertNull(cache.get(1, "SELECT 2", 10))
        assertNull(cache.get(1, "SELECT 1", 20))

        cache.put(2, "SELECT 1", 10, result("y"))
        cache.invalidateByDatasource(1)
        assertNull(cache.get(1, "SELECT 1", 10))
        assertEquals("y", cache.get(2, "SELECT 1", 10)!!.rows[0]["a"])

        cache.setEnabled(false)
        cache.setEnabled(true)
        assertNull(cache.get(2, "SELECT 1", 10))
    }

    @Test
    fun `the size limit holds for large results`() {
        val cache = QueryCacheService(true, 60, 1)
        repeat(20) { cache.put(1, "SELECT $it", 10, result("x".repeat(100_000))) }
        val stats = cache.getStats()
        assertTrue(stats.estimatedSizeBytes <= 1024 * 1024, "kept ${stats.estimatedSizeBytes} bytes")
        assertTrue(stats.evictionCount > 0)
    }
}
