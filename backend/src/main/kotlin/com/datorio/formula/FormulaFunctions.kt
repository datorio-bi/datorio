package com.datorio.formula

import com.datorio.formula.FormulaEvaluator.Companion.EXACT
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit
import java.time.temporal.IsoFields

enum class FunctionGroup { LOGIC, MATH, TEXT, DATE, TOTAL, ROWS }

/**
 * A function has one of three kinds: [scalar] gives a value of one row by the values of its arguments, [total] gives one
 * value for all rows of a group, [series] gives a value to every row of a group in their order.
 */
class FormulaFunction(
    val name: String, val group: FunctionGroup, val signature: String, val example: String, val args: IntRange,
    /** The first argument is a unit of time written as a text */
    val unit: Boolean = false,
    internal val scalar: (FormulaEvaluator.(List<Any?>) -> Any?)? = null,
    internal val total: (FormulaEvaluator.(List<Any?>) -> Any?)? = null,
    internal val series: (FormulaEvaluator.(List<Any?>, Any?) -> List<Any?>)? = null
)

object FormulaFunctions {
    val UNITS = listOf("year", "quarter", "month", "week", "day", "hour", "minute")
    private const val MAX_WINDOW = 1000

    private val byName = LinkedHashMap<String, FormulaFunction>()
    val all: Collection<FormulaFunction> get() = byName.values

    /** Names used in SQL and in spreadsheets for the same functions */
    private val aliases = mapOf(
        "IFNULL" to "COALESCE", "CEILING" to "CEIL", "POW" to "POWER", "LEN" to "LENGTH", "SUBSTR" to "SUBSTRING", "MID" to "SUBSTRING",
        "LAG" to "PREVIOUS", "LEAD" to "NEXT", "AVERAGE" to "AVG", "VALUE" to "NUMBER", "ISBLANK" to "ISNULL"
    )

    fun find(name: String): FormulaFunction? = name.uppercase().let { byName[aliases[it] ?: it] }

    private fun add(function: FormulaFunction) { byName[function.name] = function }

    private fun scalar(
        group: FunctionGroup, signature: String, example: String, args: IntRange, unit: Boolean = false, body: FormulaEvaluator.(List<Any?>) -> Any?
    ) = add(FormulaFunction(signature.substringBefore('('), group, signature, example, args, unit, scalar = body))

    private fun total(signature: String, example: String, args: IntRange = 1..1, body: FormulaEvaluator.(List<Any?>) -> Any?) =
        add(FormulaFunction(signature.substringBefore('('), FunctionGroup.TOTAL, signature, example, args, total = body))

    private fun series(signature: String, example: String, args: IntRange, body: FormulaEvaluator.(List<Any?>, Any?) -> List<Any?>) =
        add(FormulaFunction(signature.substringBefore('('), FunctionGroup.ROWS, signature, example, args, series = body))

    private fun math(signature: String, example: String, body: FormulaEvaluator.(BigDecimal) -> BigDecimal?) =
        scalar(FunctionGroup.MATH, signature, example, 1..1) { a -> number(a[0])?.let { body(it) } }

    private fun text(signature: String, example: String, args: IntRange, body: FormulaEvaluator.(String, List<Any?>) -> Any?) =
        scalar(FunctionGroup.TEXT, signature, example, args) { a -> text(a[0])?.let { body(it, a) } }

    private fun dateField(name: String, example: String, body: (LocalDateTime) -> Int) =
        scalar(FunctionGroup.DATE, "$name(date)", example, 1..1) { a -> time(a[0])?.let { BigDecimal(body(it)) } }

    init {
        // The parser turns IF into a choice, COALESCE is calculated by the evaluator: neither reads what it does not need
        scalar(FunctionGroup.LOGIC, "IF(condition, value, else)", "IF([sales] > 1000, 'high', 'low')", 2..60) { null }
        scalar(FunctionGroup.LOGIC, "COALESCE(value, value, ...)", "COALESCE([plan], 0)", 1..30) { null }
        scalar(FunctionGroup.LOGIC, "NULLIF(value, value)", "NULLIF([cost], 0)", 2..2) { a -> if (same(a[0], a[1])) null else a[0] }
        scalar(FunctionGroup.LOGIC, "ISNULL(value)", "ISNULL([plan])", 1..1) { a -> a[0] == null }

        scalar(FunctionGroup.MATH, "ROUND(number, digits = 0)", "ROUND([sales] / [orders], 2)", 1..2) { a ->
            val digits = if (a.size > 1) number(a[1])?.toInt()?.coerceIn(-20, 20) else 0
            if (digits == null) null else number(a[0])?.setScale(digits, RoundingMode.HALF_UP)
        }
        math("CEIL(number)", "CEIL([hours] / 8)") { it.setScale(0, RoundingMode.CEILING) }
        math("FLOOR(number)", "FLOOR([minutes] / 60)") { it.setScale(0, RoundingMode.FLOOR) }
        math("ABS(number)", "ABS([fact] - [plan])") { it.abs() }
        math("SIGN(number)", "SIGN([change])") { BigDecimal(it.signum()) }
        scalar(FunctionGroup.MATH, "MOD(number, divisor)", "MOD([number], 2)", 2..2) { a -> arithmetic("%", a[0], a[1]) }
        scalar(FunctionGroup.MATH, "POWER(number, power)", "POWER([rate], 12)", 2..2) { a -> arithmetic("^", a[0], a[1]) }
        math("SQRT(number)", "SQRT([area])") { real(kotlin.math.sqrt(it.toDouble())) }
        math("EXP(number)", "EXP([x])") { real(kotlin.math.exp(it.toDouble())) }
        math("LN(number)", "LN([x])") { real(kotlin.math.ln(it.toDouble())) }
        scalar(FunctionGroup.MATH, "LOG(number, base = 10)", "LOG([x], 10)", 1..2) { a ->
            val base = if (a.size > 1) number(a[1])?.toDouble() else 10.0
            val x = number(a[0])?.toDouble()
            if (x == null || base == null) null else if (base == 10.0) real(kotlin.math.log10(x)) else real(kotlin.math.log(x, base))
        }
        scalar(FunctionGroup.MATH, "GREATEST(value, value, ...)", "GREATEST([fact] - [plan], 0)", 2..30) { a -> extreme(a, 1) }
        scalar(FunctionGroup.MATH, "LEAST(value, value, ...)", "LEAST([share], 1)", 2..30) { a -> extreme(a, -1) }

        scalar(FunctionGroup.TEXT, "CONCAT(text, text, ...)", "CONCAT([city], ', ', [street])", 1..30) { a -> joined(a) }
        text("UPPER(text)", "UPPER([code])", 1..1) { s, _ -> s.uppercase() }
        text("LOWER(text)", "LOWER([email])", 1..1) { s, _ -> s.lowercase() }
        text("TRIM(text)", "TRIM([name])", 1..1) { s, _ -> s.trim { it.isWhitespace() || it == '\u00a0' } }
        text("LEFT(text, length)", "LEFT([code], 2)", 2..2) { s, a -> number(a[1])?.let { s.take(it.toInt().coerceAtLeast(0)) } }
        text("RIGHT(text, length)", "RIGHT([code], 4)", 2..2) { s, a -> number(a[1])?.let { s.takeLast(it.toInt().coerceAtLeast(0)) } }
        text("SUBSTRING(text, start, length)", "SUBSTRING([code], 3, 2)", 2..3) { s, a ->
            val start = number(a[1])?.toInt()
            val length = if (a.size > 2) number(a[2])?.toInt() else s.length
            if (start == null || length == null) null else s.drop((start - 1).coerceAtLeast(0)).take(length.coerceAtLeast(0))
        }
        text("LENGTH(text)", "LENGTH([comment])", 1..1) { s, _ -> BigDecimal(s.length) }
        text("REPLACE(text, from, to)", "REPLACE([phone], '-', '')", 3..3) { s, a ->
            val from = text(a[1])
            if (from.isNullOrEmpty()) s else replaced(s, from, text(a[2]).orEmpty())
        }
        text("SPLIT_PART(text, separator, number)", "SPLIT_PART([path], '/', 1)", 3..3) { s, a ->
            val separator = text(a[1])
            val index = number(a[2])?.toInt()
            if (separator.isNullOrEmpty() || index == null) null else s.split(separator).getOrNull(index - 1)
        }
        text("CONTAINS(text, part)", "CONTAINS([name], 'pro')", 2..2) { s, a -> text(a[1])?.let { it in s } }
        text("STARTS_WITH(text, part)", "STARTS_WITH([code], 'A')", 2..2) { s, a -> text(a[1])?.let { s.startsWith(it) } }
        text("ENDS_WITH(text, part)", "ENDS_WITH([file], '.csv')", 2..2) { s, a -> text(a[1])?.let { s.endsWith(it) } }
        scalar(FunctionGroup.TEXT, "TEXT(value)", "TEXT([year])", 1..1) { a -> text(a[0]) }
        scalar(FunctionGroup.TEXT, "NUMBER(text)", "NUMBER('1 234,5')", 1..1) { a -> numberFromText(a[0]) }

        scalar(FunctionGroup.DATE, "TODAY()", "DATE_DIFF('day', [created], TODAY())", 0..0) { now.toLocalDate() }
        scalar(FunctionGroup.DATE, "NOW()", "DATE_DIFF('hour', [created], NOW())", 0..0) { now.truncatedTo(ChronoUnit.SECONDS) }
        scalar(FunctionGroup.DATE, "DATE(value)", "DATE('2026-12-31')", 1..1) { a -> day(a[0]) }
        dateField("YEAR", "YEAR([date])") { it.year }
        dateField("QUARTER", "QUARTER([date])") { it.get(IsoFields.QUARTER_OF_YEAR) }
        dateField("MONTH", "MONTH([date])") { it.monthValue }
        dateField("WEEK", "WEEK([date])") { it.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR) }
        dateField("ISO_YEAR", "ISO_YEAR([date])") { it.get(IsoFields.WEEK_BASED_YEAR) }
        dateField("DAY", "DAY([date])") { it.dayOfMonth }
        dateField("WEEKDAY", "IF(WEEKDAY([date]) >= 6, 'weekend', 'workday')") { it.dayOfWeek.value }
        dateField("HOUR", "HOUR([time])") { it.hour }
        scalar(FunctionGroup.DATE, "DATE_TRUNC(unit, date)", "DATE_TRUNC('month', [date])", 2..2, unit = true) { a ->
            val unit = unitOf(a[0])
            time(a[1])?.let { floor(it, unit) }?.let { if (unit == "hour" || unit == "minute") it else it.toLocalDate() }
        }
        scalar(FunctionGroup.DATE, "DATE_ADD(unit, number, date)", "DATE_ADD('month', -1, [date])", 3..3, unit = true) { a ->
            val count = number(a[1])?.toLong()?.takeIf { it in -1_000_000L..1_000_000L }
            val date = if (a[2] is LocalDate) a[2] else date(a[2])
            if (count == null || date == null) null else shifted(date, unitOf(a[0]), count)
        }
        scalar(FunctionGroup.DATE, "DATE_DIFF(unit, from, to)", "DATE_DIFF('day', [ordered], [delivered])", 3..3, unit = true) { a ->
            val from = time(a[1])
            val to = time(a[2])
            if (from == null || to == null) null else BigDecimal(between(unitOf(a[0]), from, to))
        }
        scalar(FunctionGroup.DATE, "FORMAT_DATE(date, format)", "FORMAT_DATE([date], 'GG\"W\"WW')", 2..2) { a ->
            val date = time(a[0])
            val pattern = text(a[1])
            if (date == null || pattern == null) null else formatted(date, pattern)
        }

        total("SUM(number)", "[sales] / SUM([sales] BY [region])") { v -> sum(v) }
        total("AVG(number)", "[sales] - AVG([sales])") { v -> average(v) }
        total("MIN(value)", "MIN([price] BY [product])") { v -> extreme(v, -1) }
        total("MAX(value)", "[sales] = MAX([sales])") { v -> extreme(v, 1) }
        total("COUNT(value)", "COUNT([order] BY [client])", 0..1) { v -> BigDecimal(v.count { it != null }) }
        total("COUNT_DISTINCT(value)", "COUNT_DISTINCT([client])") { v -> BigDecimal(v.mapNotNullTo(HashSet()) { key(it) }.size) }
        total("MEDIAN(number)", "MEDIAN([price])") { v ->
            val sorted = v.mapNotNull { number(it) }.sorted()
            if (sorted.isEmpty()) null else sorted[(sorted.size - 1) / 2].add(sorted[sorted.size / 2]).divide(BigDecimal(2), EXACT)
        }

        series("ROW_NUMBER()", "ROW_NUMBER(BY [region])", 0..0) { v, _ -> v.indices.map { BigDecimal(it + 1) } }
        series("RANK(number)", "RANK([sales] BY [region])", 1..1) { v, _ ->
            val numbers = v.map { number(it) }
            val places = HashMap<BigDecimal, Int>()
            numbers.filterNotNull().sortedDescending().forEachIndexed { i, n -> places.putIfAbsent(n.stripTrailingZeros(), i + 1) }
            numbers.map { n -> n?.let { BigDecimal(places.getValue(it.stripTrailingZeros())) } }
        }
        series("RUNNING_SUM(number)", "RUNNING_SUM([sales] BY [year])", 1..1) { v, _ ->
            var sum: BigDecimal? = null
            v.map { value -> number(value)?.let { sum = (sum ?: BigDecimal.ZERO).add(it, EXACT) }; sum }
        }
        series("MOVING_AVG(number, rows)", "MOVING_AVG([sales], 7)", 2..2) { v, rows ->
            val size = number(rows)?.toInt()?.coerceIn(1, MAX_WINDOW) ?: return@series v.map { null }
            val numbers = v.map { number(it) }
            numbers.indices.map { i -> average(numbers.subList((i - size + 1).coerceAtLeast(0), i + 1)) }
        }
        series("PREVIOUS(value, rows = 1)", "[sales] - PREVIOUS([sales])", 1..2) { v, rows -> shift(v, rows, -1) }
        series("NEXT(value, rows = 1)", "NEXT([date] BY [client])", 1..2) { v, rows -> shift(v, rows, 1) }
        series("FIRST(value)", "[sales] / FIRST([sales])", 1..1) { v, _ -> v.map { v.first() } }
        series("LAST(value)", "[price] / LAST([price])", 1..1) { v, _ -> v.map { v.last() } }
    }

    private fun FormulaEvaluator.shift(values: List<Any?>, rows: Any?, direction: Int): List<Any?> {
        val step = if (rows == null) 1 else number(rows)?.toInt()?.coerceIn(-100_000, 100_000) ?: return values.map { null }
        return values.indices.map { values.getOrNull(it + step * direction) }
    }

    // -- Periods --

    private fun unitOf(value: Any?) = value.toString().lowercase()

    /** The start of the period; a week starts on Monday */
    private fun floor(t: LocalDateTime, unit: String): LocalDateTime {
        val day = t.toLocalDate()
        return when (unit) {
            "year" -> day.withDayOfYear(1).atStartOfDay()
            "quarter" -> day.with(day.month.firstMonthOfQuarter()).withDayOfMonth(1).atStartOfDay()
            "month" -> day.withDayOfMonth(1).atStartOfDay()
            "week" -> day.minusDays(day.dayOfWeek.value - 1L).atStartOfDay()
            "day" -> day.atStartOfDay()
            "hour" -> t.truncatedTo(ChronoUnit.HOURS)
            else -> t.truncatedTo(ChronoUnit.MINUTES)
        }
    }

    private fun chronoUnit(unit: String) = when (unit) {
        "year" -> ChronoUnit.YEARS
        "quarter" -> IsoFields.QUARTER_YEARS
        "month" -> ChronoUnit.MONTHS
        "week" -> ChronoUnit.WEEKS
        "day" -> ChronoUnit.DAYS
        "hour" -> ChronoUnit.HOURS
        else -> ChronoUnit.MINUTES
    }

    private fun shifted(date: Any, unit: String, count: Long): Any = when {
        date is LocalDate && unit != "hour" && unit != "minute" -> date.plus(count, chronoUnit(unit))
        date is LocalDate -> date.atStartOfDay().plus(count, chronoUnit(unit))
        else -> (date as LocalDateTime).plus(count, chronoUnit(unit))
    }

    /** How many starts of a period are between the two moments: from December 31 to January 1 is one year, as in SQL */
    private fun between(unit: String, from: LocalDateTime, to: LocalDateTime) = chronoUnit(unit).between(floor(from, unit), floor(to, unit))

    private val DATE_PARTS = Regex("\"[^\"]*\"|yyyy|YYYY|yy|YY|GGGG|GG|WW|Q|MM|M|dd|DD|d|HH|mm|ss")

    private fun formatted(t: LocalDateTime, pattern: String) = DATE_PARTS.replace(pattern) { part ->
        fun two(n: Int) = (n % 100).toString().padStart(2, '0')
        val isoYear = t.get(IsoFields.WEEK_BASED_YEAR)
        when (part.value) {
            "yyyy", "YYYY" -> t.year.toString().padStart(4, '0')
            "yy", "YY" -> two(t.year)
            "GGGG" -> isoYear.toString().padStart(4, '0')
            "GG" -> two(isoYear)
            "WW" -> two(t.get(IsoFields.WEEK_OF_WEEK_BASED_YEAR))
            "Q" -> t.get(IsoFields.QUARTER_OF_YEAR).toString()
            "MM" -> two(t.monthValue)
            "M" -> t.monthValue.toString()
            "dd", "DD" -> two(t.dayOfMonth)
            "d" -> t.dayOfMonth.toString()
            "HH" -> two(t.hour)
            "mm" -> two(t.minute)
            "ss" -> two(t.second)
            else -> part.value.trim('"')
        }
    }
}
