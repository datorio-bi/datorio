package com.datorio.datasource

import com.datorio.model.DataSource
import com.datorio.model.DataSourceType
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

class ClickHouseDriverCompatTest {

    @Test
    fun `the JDBC URL has no tab or space around the host and the database`() {
        val ch = DataSource(name = "ch", type = DataSourceType.CLICKHOUSE, host = "\tch.local ", port = 8123, databaseName = " reports\t")
        assertEquals("jdbc:clickhouse://ch.local:8123/reports?compress=0", ch.buildJdbcUrl())
        val blank = DataSource(name = "ch", type = DataSourceType.CLICKHOUSE, host = "ch.local", port = 8123, databaseName = " ")
        assertEquals("jdbc:clickhouse://ch.local:8123/default?compress=0", blank.buildJdbcUrl())
        val pg = DataSource(name = "pg", type = DataSourceType.POSTGRESQL, host = " pg.local", port = 5432, databaseName = "web ")
        assertEquals("jdbc:postgresql://pg.local:5432/web", pg.buildJdbcUrl())
    }

    @Test
    fun `a tuple is printed as driver 0_6 printed it`() {
        assertEquals("[1, a]", ConnectionManager.formatNested(arrayOf<Any?>(1, "a")))
        assertEquals("[1, x, 2026-01-01]", ConnectionManager.formatNested(arrayOf<Any?>(1, "x", LocalDate.of(2026, 1, 1))))
        assertEquals("[null, 1]", ConnectionManager.formatNested(arrayOf<Any?>(null, 1)))
        val dt = ZonedDateTime.of(2026, 12, 2, 10, 15, 30, 0, ZoneId.of("UTC"))
        assertEquals("[1, 2026-12-02T10:15:30]", ConnectionManager.formatNested(arrayOf<Any?>(1, dt)))
        assertNull(ConnectionManager.formatNested(null))
    }

    @Test
    fun `tuples inside arrays and maps and arrays inside tuples`() {
        assertEquals("[[1, a], [2, b]]", ConnectionManager.formatNested(arrayOf<Any?>(arrayOf<Any?>(1, "a"), arrayOf<Any?>(2, "b"))))
        assertEquals("{k=[1, a]}", ConnectionManager.formatNested(linkedMapOf("k" to arrayOf<Any?>(1, "a"))))
        assertEquals("[1, [2, 3]]", ConnectionManager.formatNested(arrayOf<Any?>(1, intArrayOf(2, 3))))
        assertEquals("[1, [x, y]]", ConnectionManager.formatNested(arrayOf<Any?>(1, listOf("x", "y"))))
        // The driver keeps an array nested in a tuple as its own class with asList()
        assertEquals("[1, [4, 5]]", ConnectionManager.formatNested(arrayOf<Any?>(1, DriverArrayValue(listOf(4, 5)))))
    }

    @Test
    fun `a float is printed without the exponent`() {
        assertEquals("10012792.059999999", ConnectionManager.plainNumber("1.0012792059999999E7"))
        assertEquals("10000000", ConnectionManager.plainNumber("1.0E7"))
        assertEquals("-0.00025", ConnectionManager.plainNumber("-2.5E-4"))
        assertEquals("0.00001", ConnectionManager.plainNumber("1e-05"))
        assertEquals("1000000000000000", ConnectionManager.plainNumber("1e+15"))
        listOf("983129.21", "0.0", "-7", "1.7E308", "NaN", "Infinity", "[1.0E7, 2.0E7]").forEach {
            assertEquals(it, ConnectionManager.plainNumber(it))
        }
    }

    class DriverArrayValue(private val items: List<Any?>) {
        @Suppress("unused")
        fun asList(): List<Any?> = items
    }
}
