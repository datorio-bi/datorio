package com.datorio.query

import com.datorio.model.*
import com.datorio.model.dto.ExploreFilter
import com.datorio.model.dto.ExploreSort
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows

class ExploreSqlBuilderTest {

    private val orders = ModelTable(id = 1, modelId = 1, tableSchema = "shop", tableName = "orders", alias = "o", isPrimary = true)
    private val shops = ModelTable(id = 2, modelId = 1, tableSchema = "shop", tableName = "shops", alias = "s")
    private val regions = ModelTable(id = 3, modelId = 1, tableName = "regions", alias = "r")
    private val lonely = ModelTable(id = 4, modelId = 1, tableName = "lonely", alias = "l")
    private val amount = ModelField(id = 10, modelTableId = 1, columnName = "amount", fieldRole = "MEASURE", label = "Amount", dataType = "number")
    private val shopName = ModelField(id = 20, modelTableId = 2, columnName = "name", label = "Name", dataType = "string")
    private val regionName = ModelField(id = 30, modelTableId = 3, columnName = "name", label = "Name", dataType = "string")
    private val lonelyName = ModelField(id = 40, modelTableId = 4, columnName = "name", label = "Lonely", dataType = "string")
    private val fields = listOf(amount, shopName, regionName, lonelyName)
    private val links = listOf(
        ModelRelationship(id = 1, modelId = 1, leftTableId = 1, leftColumn = "shop_id", rightTableId = 2, rightColumn = "id", joinType = "LEFT"),
        ModelRelationship(id = 2, modelId = 1, leftTableId = 1, leftColumn = "company_id", rightTableId = 2, rightColumn = "company_id", joinType = "LEFT"),
        ModelRelationship(id = 3, modelId = 1, leftTableId = 3, leftColumn = "id", rightTableId = 2, rightColumn = "region_id", joinType = "LEFT")
    )

    private fun build(
        ids: List<Long>, filters: List<ExploreFilter> = emptyList(), sorts: List<ExploreSort> = emptyList(),
        type: DataSourceType = DataSourceType.POSTGRESQL, limit: Int = 100, tables: List<ModelTable> = listOf(orders, shops, regions, lonely)
    ) = ExploreSqlBuilder(type, tables, fields, links).build(ids, filters, sorts, limit)

    @Test
    fun `joins the tables between the chosen ones and all columns of a composite key`() {
        assertEquals(
            """
            SELECT "r"."name" AS "Name", SUM("o"."amount") AS "Amount"
            FROM "shop"."orders" AS "o"
            LEFT JOIN "shop"."shops" AS "s" ON "o"."shop_id" = "s"."id" AND "o"."company_id" = "s"."company_id"
            RIGHT JOIN "regions" AS "r" ON "s"."region_id" = "r"."id"
            GROUP BY "r"."name"
            ORDER BY "Amount" DESC
            LIMIT 100
            """.trimIndent(),
            build(listOf(10, 30), sorts = listOf(ExploreSort(10, "DESC")))
        )
    }

    @Test
    fun `two fields with one label get different column names`() {
        val sql = build(listOf(20, 30))
        assertTrue("AS \"Name\"," in sql, sql)
        assertTrue("AS \"Name (r)\"" in sql, sql)
        assertFalse("GROUP BY" in sql)
    }

    @Test
    fun `a filter by a measure goes to HAVING and other filters to WHERE`() {
        val sql = build(listOf(20, 10), filters = listOf(ExploreFilter(10, "GT", "1000"), ExploreFilter(20, "IN", values = listOf("A", "B"))))
        assertTrue("WHERE \"s\".\"name\" IN ('A', 'B')" in sql, sql)
        assertTrue("HAVING SUM(\"o\".\"amount\") > 1000" in sql, sql)
    }

    @Test
    fun `values are written as literals of the database`() {
        val evil = ExploreFilter(20, "EQ", "x' OR 1=1 --\\")
        assertTrue("= 'x'' OR 1=1 --\\'" in build(listOf(20), listOf(evil)))
        assertTrue("= 'x'' OR 1=1 --\\\\'" in build(listOf(20), listOf(evil), type = DataSourceType.CLICKHOUSE))
        assertTrue("> '1; DROP'" in build(listOf(10), listOf(ExploreFilter(10, "GT", "1; DROP"))))
    }

    @Test
    fun `the table of ClickHouse keeps FINAL after the alias`() {
        val final = ModelTable(id = 1, modelId = 1, tableName = "orders", alias = "o", isPrimary = true, sqlExpression = "shop.orders FINAL")
        assertTrue("FROM shop.orders AS `o` FINAL" in build(listOf(10), type = DataSourceType.CLICKHOUSE, tables = listOf(final)))
        val query = ModelTable(id = 1, modelId = 1, tableName = "orders", alias = "o", isPrimary = true, sqlExpression = "SELECT * FROM shop.orders;")
        assertTrue("FROM (SELECT * FROM shop.orders) AS \"o\"" in build(listOf(10), tables = listOf(query)))
    }

    @Test
    fun `says what is wrong with the request`() {
        assertThrows<IllegalArgumentException> { build(emptyList()) }
        assertThrows<IllegalArgumentException> { build(listOf(20), listOf(ExploreFilter(20, "BETWEEN", "1"))) }
        assertThrows<IllegalArgumentException> { build(listOf(20), listOf(ExploreFilter(20, "OR 1=1", "1"))) }
        assertThrows<IllegalArgumentException> { build(listOf(20, 10), sorts = listOf(ExploreSort(30))) }
        val error = assertThrows<IllegalArgumentException> { build(listOf(10, 40)) }
        assertEquals("Tables o and l have no relationship: add one to the model", error.message)
    }

    @Test
    fun `the number of rows is limited`() {
        assertTrue(build(listOf(20), limit = 1_000_000).endsWith("LIMIT 10000"))
        assertTrue(build(listOf(20), limit = 0).endsWith("LIMIT 1"))
    }
}
