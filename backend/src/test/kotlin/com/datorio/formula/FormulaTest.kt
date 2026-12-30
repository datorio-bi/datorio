package com.datorio.formula

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import java.time.LocalDateTime

class FormulaTest {

    private val columns = listOf(
        FormulaColumn("region", "LowCardinality(String)"), FormulaColumn("day", "Nullable(Date)"), FormulaColumn("sales", "Nullable(Decimal(18, 2))"),
        FormulaColumn("cost", "Float64"), FormulaColumn("code", "text"), FormulaColumn("online", "bool"), FormulaColumn("at", "DateTime64(3, 'UTC')")
    )
    private val rows = listOf(
        listOf("North", "2026-01-01", "100.00", "80", "007", "t", "2026-01-01 10:15:30.123"),
        listOf("South", "2026-01-02", "300.00", "150", "7", "f", "2026-01-02 00:00:00"),
        listOf("North", "2026-01-05", null, "0", "n/a", "t", null),
        listOf("South", null, "50.50", "nan", "", "f", "2026-12-31 23:59:59")
    )

    private fun calculate(fields: List<CalculatedField>, parameters: Map<String, Any?> = emptyMap(), known: Set<String>? = null) = FieldCalculator(
        columns, rows.size, { column, row -> rows[row][columns.indexOfFirst { it.name == column }] }, parameters, known, LocalDateTime.of(2026, 1, 10, 12, 30)
    ).calculate(fields)

    private fun field(formula: String, parameters: Map<String, Any?> = emptyMap()) = calculate(listOf(CalculatedField("f", formula)), parameters).single()
    private fun values(formula: String, parameters: Map<String, Any?> = emptyMap()) = field(formula, parameters).let { assertNull(it.error, it.error?.message); it.values!! }
    private fun value(formula: String, parameters: Map<String, Any?> = emptyMap()) = values(formula, parameters).first()
    private fun error(formula: String) = field(formula).error ?: fail("no error in $formula")
    private fun assertValue(expected: String?, formula: String) = assertEquals(expected, value(formula), formula)

    @Test
    fun `arithmetic follows the usual order and is exact`() {
        assertValue("7", "1 + 2 * 3")
        assertValue("9", "(1 + 2) * 3")
        assertValue("0.3", "0.1 + 0.2")
        assertValue("-4", "-2 ^ 2")
        assertValue("512", "2 ^ 3 ^ 2")
        assertValue("0.25", "2 ^ -2")
        assertValue("3", "10 - 5 - 2")
        assertValue("2", "17 % 5")
        assertValue("0.333333333333", "1 / 3")
        assertValue("1", "1 / 3 * 3")
        assertValue("0.00000123456789", "1.23456789e-6")
        assertValue("12345678901234567890", "12345678901234567890")
        assertValue("100000", "1e5")
        assertValue("5", "2 --3")
        assertNull(value("1 / 0"))
        assertNull(value("10 ^ 100 ^ 1 * 10 ^ 100 * 10 ^ 100 * 10 ^ 100"))
        assertNull(value("SQRT(-1)"))
    }

    @Test
    fun `columns are read by the types of the database`() {
        assertEquals(listOf("20", "150", null, null), values("[sales] - [cost]"))
        assertEquals(listOf("true", "false", "false", "false"), values("[code] = '007'"))
        // Against a number the text is compared as a number
        assertEquals(listOf("true", "true", "false", "false"), values("[code] = 7"))
        assertEquals(listOf("yes", "no", "yes", "no"), values("IF([online], 'yes', 'no')"))
        assertEquals(listOf("2026-01-01 10:15:30", "2026-01-02 00:00:00", null, "2026-12-31 23:59:59"), values("[at]"))
        assertEquals(listOf("2026-01-02", "2026-01-03", "2026-01-06", null), values("[day] + 1"))
        assertEquals(listOf("100", "300", null, "50.5"), values("[sales]"))
    }

    @Test
    fun `an operation with an empty value is empty, and a condition with it is false`() {
        assertEquals(listOf(null, null, "true", null), values("IF([sales] IS NULL, TRUE)"))
        assertEquals(listOf("100", "300", "0", "50.5"), values("COALESCE([sales], 0)"))
        assertEquals(listOf("big", "big", "small", "small"), values("CASE WHEN [sales] >= 100 THEN 'big' ELSE 'small' END"))
        assertEquals(listOf("false", "false", "true", "false"), values("[sales] = NULL"))
        assertEquals(listOf("true", "true", "false", "true"), values("[sales] IS NOT NULL"))
        assertEquals("a", value("CONCAT('a', NULL)"))
        assertNull(value("NULLIF(5, 5.0)"))
    }

    @Test
    fun `conditions`() {
        assertValue("true", "NOT 1 = 2 AND 2 IN (1, 2) OR FALSE")
        assertValue("true", "5 BETWEEN 1 AND 5 AND 6 NOT BETWEEN 1 AND 5")
        assertValue("true", "'b' NOT IN ('a', 'c') AND 1 <> 2 AND 1 != 2 AND 1 == 1")
        assertValue("two", "CASE 2 WHEN 1 THEN 'one' WHEN 2 THEN 'two' END")
        assertValue("c", "if(1 > 2, 'a', 2 > 3, 'b', 'c')")
        assertValue("true", "[day] = '2026-01-01' AND [day] < '2026-02-01' AND [at] > [day]")
    }

    @Test
    fun `text functions`() {
        assertValue("it's", "'it''s'")
        assertValue("N-007", "LEFT([region], 1) & '-' & [code]")
        assertValue("bcd", "SUBSTRING('abcdef', 2, 3)")
        assertValue("ef", "RIGHT('abcdef', 2)")
        assertValue("b", "SPLIT_PART('a/b/c', '/', 2)")
        assertNull(value("SPLIT_PART('a/b/c', '/', 5)"))
        assertValue("79001234567", "REPLACE('7-900-123-45-67', '-', '')")
        assertValue("true", "CONTAINS([region], 'ort') AND STARTS_WITH([region], 'N') AND ENDS_WITH([region], 'th')")
        assertValue("1234.5", "NUMBER('1 234,5')")
        assertValue("1234567.5", "NUMBER('1,234,567.5')")
        assertValue("5", "LENGTH(UPPER(TRIM('  north ')))")
        assertEquals(10_000, value("REPLACE(REPLACE(REPLACE('${"a".repeat(1000)}', 'a', '${"a".repeat(500)}'), 'a', '${"a".repeat(500)}'), 'a', 'bb')")!!.length)
    }

    @Test
    fun `dates and ISO weeks`() {
        assertValue("2026-01-01", "DATE_TRUNC('quarter', '2026-03-31')")
        assertValue("2025-12-29", "DATE_TRUNC('week', [day])")
        assertValue("2026-01-01 10:00:00", "DATE_TRUNC('hour', [at])")
        assertValue("2026-02-28", "DATE_ADD('month', 1, '2026-01-31')")
        assertValue("2025-10-01", "DATE_ADD('quarter', -1, [day])")
        assertValue("2026-01-01 05:00:00", "DATE_ADD('hour', 5, [day])")
        assertValue("9", "DATE_DIFF('day', [day], TODAY())")
        assertValue("1", "DATE_DIFF('year', '2025-12-31', '2026-01-01')")
        assertValue("1", "DATE_DIFF('week', '2026-01-04', '2026-01-05')")
        assertValue("9.5", "NOW() - [day] - 1 / 48")
        assertValue("30", "DATE('31.12.2026') - DATE('20261201')")
        // January 1, 2027 is in the last week of 2026
        assertValue("26W53", "FORMAT_DATE('2027-01-01', 'GG\"W\"WW')")
        assertValue("53 2026 5", "CONCAT(WEEK('2027-01-01'), ' ', ISO_YEAR('2027-01-01'), ' ', WEEKDAY('2027-01-01'))")
        assertValue("01.01.26 10:15", "FORMAT_DATE([at], 'dd.MM.yy HH:mm')")
        assertNull(value("DATE('2026-02-30')"))
    }

    @Test
    fun `totals and functions over the rows`() {
        assertEquals(listOf("450.5", "450.5", "450.5", "450.5"), values("SUM([sales])"))
        assertEquals(listOf("100", "350.5", "100", "350.5"), values("SUM([sales] BY [region])"))
        assertEquals(listOf("1", "0.8559", null, "0.1441"), values("ROUND([sales] / SUM([sales] BY [region]), 4)"))
        assertEquals(listOf("4", "3", "2"), listOf("COUNT()", "COUNT([sales])", "COUNT_DISTINCT([region])").map { value(it) })
        assertEquals("4", value("COUNT(*)"))
        assertEquals(listOf("100", "50.5", "300"), listOf("MEDIAN([sales])", "MIN([sales])", "MAX([sales])").map { value(it) })
        assertEquals(listOf("2", "1", null, "3"), values("RANK([sales])"))
        assertEquals(listOf("1", "1", "2", "2"), values("ROW_NUMBER(BY [region])"))
        assertEquals(listOf("100", "400", "400", "450.5"), values("RUNNING_SUM([sales])"))
        assertEquals(listOf("100", "200", "300", "50.5"), values("MOVING_AVG([sales], 2)"))
        assertEquals(listOf(null, "200", null, null), values("[sales] - PREVIOUS([sales])"))
        assertEquals(listOf(null, null, "2026-01-01", "2026-01-02"), values("PREVIOUS([day] BY [region])"))
        assertEquals(listOf("South", "North", "South", null), values("NEXT([region], 1)"))
        assertEquals(listOf("100", "300", "100", "300"), values("FIRST([sales] BY [region])"))
        assertEquals("300", value("MAX(SUM([sales] BY [day]))"))
    }

    @Test
    fun `the total of a ratio is the ratio of the totals`() {
        val fields = calculate(listOf(
            CalculatedField("margin", "[profit] / [sales] * 100"), CalculatedField("profit", "[sales] - 10"),
            CalculatedField("share", "[sales] / SUM([sales])"), CalculatedField("label", "[region] & '!'")
        )).associateBy { it.name }
        assertEquals("440.5", fields.getValue("profit").total)
        assertEquals(listOf("90", "96.666666666667", null, "80.19801980198"), fields.getValue("margin").values)
        assertEquals("97.780244173141", fields.getValue("margin").total)
        assertEquals("1", fields.getValue("share").total)
        assertEquals(listOf(false, true, false), listOf("margin", "profit", "share").map { fields.getValue(it).additive })
        assertTrue(field("[cost] * [sales]").additive)
        assertTrue(field("[sales] / 1000").additive)
        assertFalse(field("ROUND(IF([cost] > 0, [sales] / [cost] - 1, 0), 2)").additive)
    }

    @Test
    fun `data that does not fit makes the value empty and is noted`() {
        val result = field("[code] * 2 / IF([region] = 'South', 0, 1)")
        assertEquals(listOf("14", null, null, null), result.values)
        assertEquals(listOf("not_number n/a 1", "division_by_zero 14 1"), result.notes.map { "${it.code} ${it.sample} ${it.count}" }.sortedDescending())
        // What a condition keeps away is not calculated
        assertTrue(field("IF([cost] = 0, 0, [sales] / [cost])").notes.isEmpty())
    }

    @Test
    fun `filters of the report`() {
        assertEquals(listOf("true", "false", "true", "false"), values("[region] IN (:regions)", mapOf("regions" to "North,West")))
        assertEquals(listOf("true", "true", "true", "true"), values("[region] IN (:regions)", mapOf("regions" to listOf("North", "South"))))
        assertEquals(listOf("100", "300", null, null), values("IF([sales] >= :least, [sales])", mapOf("least" to "100")))
        assertEquals(listOf("false", "true", "true", "false"), values("[day] >= :from", mapOf("from" to "2026-01-02")))
        assertNull(value(":missing"))
        assertEquals("unknown_parameter", calculate(listOf(CalculatedField("f", ":missing")), known = setOf("from")).single().error!!.code)
    }

    @Test
    fun `an error has a code and a place in the text`() {
        fun check(formula: String, code: String, place: String) {
            val e = error(formula)
            assertEquals("$code <$place>", "${e.code} <${formula.substring(e.from, e.to)}>", formula)
        }
        check("[sales] + [revenue]", "unknown_column", "[revenue]")
        check("[sales] + sales", "unknown_name", "sales")
        check("SUMM([sales])", "unknown_function", "SUMM")
        check("[sales] +", "unfinished", "+")
        check("([sales] + 1", "expected", "1")
        check("1 2", "unexpected", "2")
        check("ROUND(1, 2, 3)", "arguments", "ROUND(1, 2, 3)")
        check("ABS([sales] BY [region])", "by_not_allowed", "BY")
        check("DATE_TRUNC('decade', [day])", "unit", "'decade'")
        check("'abc", "unclosed_text", "'abc")
        check("1 + [abc", "unclosed_column", "[abc")
        check("1 # 2", "unexpected", "#")
        check("CASE WHEN 1 = 1 THEN 2", "expected", "2")
        check("${"(".repeat(80)}1${")".repeat(80)}", "too_complex", "(")
        assertEquals("empty", error("  ").code)
        assertEquals("too_complex", error((1..600).joinToString("+")).code)
        assertEquals("too_complex", error("1".padEnd(6000, '0')).code)
    }

    @Test
    fun `errors between fields`() {
        val codes = calculate(listOf(
            CalculatedField("a", "[b] + 1"), CalculatedField("b", "[a] + 1"), CalculatedField("sales", "1"), CalculatedField("", "1"),
            CalculatedField("twice", "1"), CalculatedField("twice", "2"), CalculatedField("bad", "[none]"), CalculatedField("user", "[bad]"),
            CalculatedField("x]y", "1"), CalculatedField("quoted", "[x]]y] + 1")
        )).map { it.error?.code }
        assertEquals(listOf("broken_field", "cycle", "name_taken", "name_empty", "name_taken", "name_taken", "unknown_column", "broken_field", null, null), codes)
    }

    @Test
    fun `columns without a type are read by their values`() {
        val cells = mapOf("n" to listOf(1, 2.5, null), "s" to listOf("10", "20", ""), "z" to listOf("007", "8", "9"), "d" to listOf("2026-01-01", null, "2026-01-03"))
        fun values(formula: String) = FieldCalculator(cells.keys.map { FormulaColumn(it) }, 3, { c, r -> cells.getValue(c)[r] })
            .calculate(listOf(CalculatedField("f", formula))).single().values
        assertEquals(listOf("11", "22.5", null), values("[n] + [s]"))
        assertEquals(listOf("30", "30", "30"), values("SUM([s])"))
        assertEquals(listOf("false", "false", "false"), values("[z] = '7'"))
        assertEquals(listOf("2026-01-02", null, "2026-01-04"), values("[d] + 1"))
    }

    @Test
    fun `every example of the reference is a correct formula`() {
        for (function in FormulaFunctions.all) {
            val parsed = FormulaParser.parse(function.example)
            assertTrue(parsed.walk().any { it is Node.Call && it.function === function } || function.name == "IF", function.name)
            assertEquals(1, listOfNotNull(function.scalar, function.total, function.series).size, function.name)
        }
    }

    @Test
    fun `ten thousand rows are quick`() {
        val started = System.nanoTime()
        val result = FieldCalculator(listOf(FormulaColumn("g", "String"), FormulaColumn("v", "Float64")), 10_000, { c, r -> if (c == "g") "g${r % 100}" else "${r}.25" })
            .calculate((1..10).map { CalculatedField("f$it", "ROUND([v] / SUM([v] BY [g]) * 100, 2) + RUNNING_SUM([v]) + MOVING_AVG([v], 30) + RANK([v] BY [g])") })
        assertTrue(result.all { it.error == null })
        val ms = (System.nanoTime() - started) / 1_000_000
        assertTrue(ms < 10_000, "$ms ms")
    }
}
