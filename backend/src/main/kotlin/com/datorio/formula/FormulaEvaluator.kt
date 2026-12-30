package com.datorio.formula

import java.math.BigDecimal
import java.math.MathContext
import java.math.RoundingMode
import java.time.DateTimeException
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.IdentityHashMap

/** A value that a formula could not use, and how many times it met one; the result is empty there */
class FormulaNote(val code: String, val sample: String, var count: Int)

/**
 * Calculates a formula for the rows of a table. Values are BigDecimal, String, Boolean, LocalDate, LocalDateTime or null.
 * An operation with an empty value is empty; data that does not fit (a text in arithmetic, a zero divisor) makes the
 * result empty and is noted, so that one bad row does not take the whole table away.
 */
class FormulaEvaluator(
    private val rowCount: Int,
    private val column: (String) -> Array<Any?>,
    /** The total of a column, for the total of the formula */
    private val columnTotal: (String) -> Any?,
    private val parameters: Map<String, Any?>,
    val now: LocalDateTime
) {
    val notes = LinkedHashMap<String, FormulaNote>()
    private var quiet = false
    private val overRows = IdentityHashMap<Node.Call, Array<Any?>>()

    fun rows(root: Node): Array<Any?> = Array(rowCount) { value(root, it) }

    /**
     * The formula over the totals: every column is replaced by its total, SUM and the others are taken over all rows.
     * So [profit] / [sales] gives the profitability of the whole table, not a sum of percents.
     */
    fun total(root: Node): Any? {
        quiet = true
        return try { value(root, TOTAL) } finally { quiet = false }
    }

    private fun value(node: Node, row: Int): Any? = when (node) {
        is Node.Constant -> node.value
        is Node.Column -> if (row == TOTAL) columnTotal(node.name) else column(node.name)[row]
        is Node.Parameter -> parameter(parameters[node.name])
        is Node.Negation -> number(value(node.arg, row))?.negate()
        is Node.Not -> !isTrue(value(node.arg, row))
        is Node.IsNull -> value(node.arg, row) == null
        is Node.InList -> value(node.value, row).let { v ->
            node.options.any { option -> if (option is Node.Parameter) isAmong(v, parameters[option.name]) else same(v, value(option, row)) }
        }
        is Node.Choice -> (node.branches.firstOrNull { isTrue(value(it.first, row)) }?.second ?: node.otherwise)?.let { value(it, row) }
        is Node.Binary -> binary(node, row)
        is Node.Call -> call(node, row)
    }

    private fun binary(node: Node.Binary, row: Int): Any? {
        if (node.op == "AND") return isTrue(value(node.left, row)) && isTrue(value(node.right, row))
        if (node.op == "OR") return isTrue(value(node.left, row)) || isTrue(value(node.right, row))
        val a = value(node.left, row)
        val b = value(node.right, row)
        return when (node.op) {
            "=" -> same(a, b)
            "!=" -> !same(a, b)
            "&" -> joined(listOf(a, b))
            "<", "<=", ">", ">=" -> {
                if (a == null || b == null) return false
                val order = compare(a, b)
                when (node.op) { "<" -> order < 0; "<=" -> order <= 0; ">" -> order > 0; else -> order >= 0 }
            }
            else -> arithmetic(node.op, a, b)
        }
    }

    private fun call(node: Node.Call, row: Int): Any? {
        val function = node.function
        if (function.name == "COALESCE") {
            for (arg in node.args) value(arg, row)?.let { return it }
            return null
        }
        function.scalar?.let { return it(node.args.map { arg -> value(arg, row) }) }
        if (row == TOTAL) return function.total?.let { it(arguments(node, (0 until rowCount).toList())) }
        val known = overRows[node] ?: calculated(node).also { overRows[node] = it }
        return known[row]
    }

    private fun arguments(node: Node.Call, rows: List<Int>): List<Any?> =
        node.args.firstOrNull()?.let { arg -> rows.map { value(arg, it) } } ?: rows.map { true }

    /** The results of a total or of a function over the rows, for every row at once */
    private fun calculated(node: Node.Call): Array<Any?> {
        val all = (0 until rowCount).toList()
        val groups = if (node.by.isEmpty()) listOf(all) else all.groupBy { row -> node.by.map { key(value(it, row)) } }.values
        val result = arrayOfNulls<Any?>(rowCount)
        for (rows in groups) {
            if (rows.isEmpty()) continue
            val values = arguments(node, rows)
            val total = node.function.total
            if (total != null) {
                val one = total(values)
                rows.forEach { result[it] = one }
            } else {
                val each = node.function.series!!(values, node.args.getOrNull(1)?.let { value(it, rows.first()) })
                rows.forEachIndexed { i, row -> result[row] = each[i] }
            }
        }
        return result
    }

    // -- Values as a function needs them --

    private fun <T> unusable(code: String, value: Any?): T? {
        if (!quiet) notes.getOrPut(code) { FormulaNote(code, value.toString().take(60), 0) }.count++
        return null
    }

    fun number(value: Any?): BigDecimal? = when (value) {
        null -> null
        is BigDecimal -> value
        is Boolean -> if (value) BigDecimal.ONE else BigDecimal.ZERO
        is String -> if (value.isBlank()) null else parseNumber(value) ?: unusable("not_number", value)
        else -> unusable("not_number", textOf(value))
    }

    /** NUMBER(): also "1 234,5" with spaces between the thousands and a comma before the decimals */
    fun numberFromText(value: Any?): BigDecimal? {
        if (value !is String) return number(value)
        val compact = value.filterNot { it.isWhitespace() || it == '\u00a0' || it == '\u202f' }
        if (compact.isEmpty()) return null
        val plain = if (compact.count { it == ',' } == 1 && '.' !in compact) compact.replace(',', '.') else compact.replace(",", "")
        return parseNumber(plain) ?: unusable("not_number", value)
    }

    fun text(value: Any?): String? = value?.let(::textOf)

    fun isTrue(value: Any?): Boolean = when (value) {
        null -> false
        is Boolean -> value
        is BigDecimal -> value.signum() != 0
        is String -> value.lowercase() in TRUE
        else -> true
    }

    /** A LocalDate or a LocalDateTime */
    fun date(value: Any?): Any? = when (value) {
        null -> null
        is LocalDate, is LocalDateTime -> value
        is String -> if (value.isBlank()) null else parseDate(value) ?: unusable("not_date", value)
        else -> unusable("not_date", textOf(value))
    }

    fun time(value: Any?): LocalDateTime? = date(value)?.let(::moment)

    /** DATE(): the day of a moment; also of the texts 31.12.2026 and 20261231 */
    fun day(value: Any?): LocalDate? {
        val source = if (value is BigDecimal) textOf(value) else value
        val other = (source as? String)?.trim()?.let { s ->
            DAY_FIRST.matchEntire(s)?.destructured?.let { (d, m, y) -> "$y-$m-$d" }
                ?: COMPACT_DATE.matchEntire(s)?.destructured?.let { (y, m, d) -> "$y-$m-$d" }
        }
        return time(other ?: source)?.toLocalDate()
    }

    /** The value of a filter comes as a text */
    private fun parameter(value: Any?): Any? = when (value) {
        null, is Boolean -> value
        is Number -> parseNumber(value.toString())
        else -> value.toString().trim().let { s -> if (s.isEmpty()) null else if (PLAIN_NUMBER.matches(s)) s.toBigDecimal() else parseDate(s) ?: s }
    }

    /** [column] IN (:filter): a filter with several values gives them as "a,b" */
    private fun isAmong(value: Any?, filter: Any?): Boolean {
        val options = if (filter is Collection<*>) filter else listOf(filter) + filter?.toString()?.split(',').orEmpty()
        return options.any { it != null && it.toString().isNotBlank() && same(value, parameter(it)) }
    }

    // -- Operations --

    fun same(a: Any?, b: Any?): Boolean = if (a == null || b == null) a == null && b == null else compare(a, b) == 0

    fun compare(a: Any, b: Any): Int {
        if (a is String && b is String) return a.compareTo(b)
        if (isDate(a) || isDate(b)) {
            val x = if (a is String) parseDate(a) else a.takeIf(::isDate)
            val y = if (b is String) parseDate(b) else b.takeIf(::isDate)
            if (x != null && y != null) return moment(x).compareTo(moment(y))
        } else {
            val x = if (a is String) parseNumber(a) else number(a)
            val y = if (b is String) parseNumber(b) else number(b)
            if (x != null && y != null) return x.compareTo(y)
        }
        return textOf(a).compareTo(textOf(b))
    }

    fun extreme(values: List<Any?>, sign: Int): Any? =
        values.filterNotNull().reduceOrNull { best, v -> if (compare(v, best) * sign > 0) v else best }

    fun sum(values: List<Any?>): BigDecimal? = values.fold(null as BigDecimal?) { sum, v -> number(v)?.let { (sum ?: BigDecimal.ZERO).add(it, EXACT) } ?: sum }

    fun average(values: List<Any?>): BigDecimal? = values.mapNotNull { number(it) }.let { if (it.isEmpty()) null else sum(it)!!.divide(BigDecimal(it.size), EXACT) }

    fun arithmetic(op: String, a: Any?, b: Any?): Any? {
        if (a == null || b == null) return null
        if (op == "-" && isDate(a) && (isDate(b) || b is String && parseDate(b) != null)) return daysBetween(date(b)!!, a)
        if (isDate(a) && (op == "+" || op == "-")) return number(b)?.let { plusDays(a, if (op == "+") it else it.negate()) }
        if (isDate(b) && op == "+") return number(a)?.let { plusDays(b, it) }
        val x = number(a) ?: return null
        val y = number(b) ?: return null
        if (y.signum() == 0 && (op == "/" || op == "%")) return unusable("division_by_zero", plain(x))
        return when (op) {
            "+" -> x.add(y, EXACT)
            "-" -> x.subtract(y, EXACT)
            "*" -> x.multiply(y, EXACT)
            "/" -> x.divide(y, EXACT)
            "%" -> x.remainder(y)
            else -> power(x, y)
        }?.takeIf { it.fits() }
    }

    private fun power(x: BigDecimal, y: BigDecimal): BigDecimal? {
        val whole = y.stripTrailingZeros().takeIf { it.scale() <= 0 && it.abs() <= MAX_WHOLE_POWER }?.toInt()
        if (whole == null) return real(Math.pow(x.toDouble(), y.toDouble()))
        if (whole >= 0) return x.pow(whole, EXACT)
        return if (x.signum() == 0) unusable("division_by_zero", plain(x)) else BigDecimal.ONE.divide(x.pow(-whole, EXACT), EXACT)
    }

    fun real(value: Double): BigDecimal? = if (value.isFinite()) BigDecimal.valueOf(value) else null

    private fun plusDays(date: Any, days: BigDecimal): Any? {
        if (days.abs() > MAX_DAYS) return null
        val seconds = days.multiply(SECONDS_IN_DAY).setScale(0, RoundingMode.HALF_UP).toLong()
        val whole = seconds % 86_400L == 0L
        return if (date is LocalDate && whole) date.plusDays(seconds / 86_400L) else moment(date).plusSeconds(seconds)
    }

    private fun daysBetween(from: Any, to: Any): BigDecimal =
        if (from is LocalDate && to is LocalDate) BigDecimal(ChronoUnit.DAYS.between(from, to))
        else BigDecimal(ChronoUnit.SECONDS.between(moment(from), moment(to))).divide(SECONDS_IN_DAY, EXACT)

    fun joined(values: List<Any?>): String? =
        values.filterNotNull().let { parts -> if (parts.isEmpty()) null else parts.joinToString("") { textOf(it) }.take(MAX_TEXT) }

    fun replaced(source: String, from: String, to: String): String {
        val result = StringBuilder()
        var start = 0
        while (result.length < MAX_TEXT) {
            val at = source.indexOf(from, start)
            if (at < 0) break
            result.append(source, start, at).append(to)
            start = at + from.length
        }
        return result.append(source, start, source.length).toString().take(MAX_TEXT)
    }

    /** Equal values have equal keys: 1 and 1.0, a day and its midnight */
    fun key(value: Any?): Any? = when (value) {
        is BigDecimal -> value.stripTrailingZeros()
        is LocalDate -> value.atStartOfDay()
        else -> value
    }

    companion object {
        val EXACT: MathContext = MathContext.DECIMAL128
        private const val TOTAL = -1
        private const val MAX_TEXT = 10_000
        private const val FRACTION = 12
        private val MAX_WHOLE_POWER = BigDecimal(100)
        private val MAX_DAYS = BigDecimal(3_000_000)
        private val SECONDS_IN_DAY = BigDecimal(86_400)
        internal val TRUE = setOf("true", "t", "1")
        internal val PLAIN_NUMBER = Regex("-?(0|[1-9]\\d*)(\\.\\d+)?([eE][+-]?\\d{1,3})?")
        private val DATE = Regex("(\\d{4})-(\\d{2})-(\\d{2})(?:[T ](\\d{2}):(\\d{2})(?::(\\d{2})(?:\\.\\d+)?)?)?(?:Z|[+-]\\d{2}(?::?\\d{2})?)?")
        private val DAY_FIRST = Regex("(\\d{2})\\.(\\d{2})\\.(\\d{4})")
        private val COMPACT_DATE = Regex("(\\d{4})(\\d{2})(\\d{2})")
        private val MOMENT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")

        private fun isDate(value: Any?) = value is LocalDate || value is LocalDateTime
        private fun moment(date: Any): LocalDateTime = if (date is LocalDate) date.atStartOfDay() else date as LocalDateTime

        internal fun parseNumber(text: String): BigDecimal? = text.trim().toBigDecimalOrNull()?.takeIf { it.fits() }

        /** The day, or the moment when the text has a time. A time zone is left out: the database gives its local time */
        internal fun parseDate(text: String): Any? {
            val (year, month, day, hour, minute, second) = DATE.matchEntire(text.trim())?.destructured ?: return null
            return try {
                val date = LocalDate.of(year.toInt(), month.toInt(), day.toInt())
                if (hour.isEmpty()) date else date.atTime(hour.toInt(), minute.toInt(), second.ifEmpty { "0" }.toInt())
            } catch (_: DateTimeException) { null }
        }

        /** The value as the database would print it */
        internal fun textOf(value: Any): String = when (value) {
            is BigDecimal -> plain(value)
            is LocalDateTime -> value.format(MOMENT)
            else -> value.toString()
        }

        /** Without an exponent and without the endless tail of 1/3; a value below one keeps as many significant digits */
        private fun plain(number: BigDecimal): String {
            val zeros = (number.scale() - number.precision()).coerceAtLeast(0)
            val rounded = if (number.scale() > FRACTION + zeros) number.setScale(FRACTION + zeros, RoundingMode.HALF_UP) else number
            return if (rounded.signum() == 0) "0" else rounded.stripTrailingZeros().toPlainString()
        }
    }
}
