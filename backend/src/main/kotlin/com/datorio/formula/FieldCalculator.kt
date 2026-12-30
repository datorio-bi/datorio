package com.datorio.formula

import java.math.BigDecimal
import java.time.LocalDateTime

class CalculatedField(val name: String, val formula: String)

/** A column of a table and its type as the database names it; empty when it is not known */
class FormulaColumn(val name: String, val type: String = "")

class FieldResult(
    val name: String,
    /** Values by row as texts, as the drivers give the columns of a query; null when the formula has an error */
    val values: List<String?>?,
    /** The formula over the totals of the table */
    val total: String? = null,
    /** The sum of the values is the total too: not so for a share, a ratio or an average */
    val additive: Boolean = true,
    val notes: List<FormulaNote> = emptyList(),
    val error: FormulaException? = null
)

/** Calculated fields of one table. A field may use the columns and the other fields, in any order of the list. */
class FieldCalculator(
    private val columns: List<FormulaColumn>,
    private val rowCount: Int,
    private val cell: (column: String, row: Int) -> Any?,
    private val parameters: Map<String, Any?> = emptyMap(),
    /** Names that :name may have; null when they are not checked, then an unknown one is empty */
    private val knownParameters: Set<String>? = null,
    private val now: LocalDateTime = LocalDateTime.now()
) {
    private val types = columns.associate { it.name to it.type }
    private val values = HashMap<String, Array<Any?>>()
    private val totals = HashMap<String, Any?>()

    fun calculate(fields: List<CalculatedField>): List<FieldResult> {
        if (fields.size > MAX_FIELDS) throw FormulaException("too_many", "more than $MAX_FIELDS calculated fields")
        val results = HashMap<CalculatedField, FieldResult>()
        val open = HashSet<CalculatedField>()

        fun result(field: CalculatedField): FieldResult = results[field] ?: run {
            open += field
            val made = try {
                val name = mapOf("name" to field.name)
                if (field.name.isBlank()) throw FormulaException("name_empty", "the field has no name")
                if (field.name in types || fields.any { it !== field && it.name == field.name }) {
                    throw FormulaException("name_taken", "there is already a column [${field.name}]", args = name)
                }
                val root = FormulaParser.parse(field.formula)
                root.walk().forEach { node ->
                    if (node is Node.Parameter && knownParameters != null && node.name !in knownParameters) {
                        throw FormulaException("unknown_parameter", "the report has no filter :${node.name}", node.from, node.to, mapOf("name" to node.name))
                    }
                    if (node !is Node.Column || node.name in types) return@forEach
                    val used = fields.find { it.name == node.name }
                        ?: throw FormulaException("unknown_column", "the data has no column [${node.name}]", node.from, node.to, mapOf("name" to node.name))
                    if (used in open) throw FormulaException("cycle", "[${node.name}] refers to this field", node.from, node.to, mapOf("name" to node.name))
                    if (result(used).error != null) throw FormulaException("broken_field", "the field [${node.name}] has an error", node.from, node.to, mapOf("name" to node.name))
                }
                val evaluator = FormulaEvaluator(rowCount, ::valuesOf, ::totalOf, parameters, now)
                val rows = evaluator.rows(root)
                values[field.name] = rows
                val total = evaluator.total(root)
                totals[field.name] = total
                FieldResult(field.name, rows.map { v -> v?.let(FormulaEvaluator::textOf) }, total?.let(FormulaEvaluator::textOf), isAdditive(root), evaluator.notes.values.toList())
            } catch (e: FormulaException) {
                FieldResult(field.name, null, error = e)
            }
            open -= field
            results[field] = made
            made
        }
        return fields.map(::result)
    }

    private fun valuesOf(name: String): Array<Any?> = values.getOrPut(name) {
        val raw = Array(rowCount) { cell(name, it) }
        convert(raw, types[name].orEmpty())
    }

    /** The sum of a column of numbers; other columns have no total */
    private fun totalOf(name: String): Any? {
        if (name !in totals) {
            val all = valuesOf(name)
            totals[name] = if (all.all { it == null || it is BigDecimal }) all.fold(null as BigDecimal?) { sum, v -> if (v == null) sum else (sum ?: BigDecimal.ZERO).add(v as BigDecimal, FormulaEvaluator.EXACT) } else null
        }
        return totals[name]
    }

    companion object {
        const val MAX_FIELDS = 50

        private val WRAPPER = Regex("(?:nullable|lowcardinality|simpleaggregatefunction\\([^,]+,)\\(?(.*)\\)")
        private val NUMBER = Regex("u?int\\d*|integer|bigint|smallint|tinyint|bfloat16|float\\d*|double.*|real|decimal.*|numeric.*|(small|big)?serial")
        private val TIME = Regex("date|date32|datetime.*|timestamp.*")

        /** The drivers give every value as a text; its type says what it is. Without a type (a column of a script) the values do */
        private fun convert(raw: Array<Any?>, databaseType: String): Array<Any?> {
            var type = databaseType.trim().lowercase()
            while (true) type = WRAPPER.matchEntire(type)?.groupValues?.get(1)?.trim() ?: break
            val texts = raw.filterIsInstance<String>().filter { it.isNotEmpty() }
            val parse: (String) -> Any? = when {
                NUMBER.matches(type) -> FormulaEvaluator::parseNumber
                TIME.matches(type) -> FormulaEvaluator::parseDate
                type == "bool" || type == "boolean" -> { s -> s.lowercase() in FormulaEvaluator.TRUE }
                type.isNotEmpty() || texts.isEmpty() -> { s -> s }
                texts.all { FormulaEvaluator.PLAIN_NUMBER.matches(it) } -> FormulaEvaluator::parseNumber
                texts.all { FormulaEvaluator.parseDate(it) != null } -> FormulaEvaluator::parseDate
                else -> { s -> s }
            }
            return Array(raw.size) { i ->
                when (val v = raw[i]) {
                    null, is Boolean -> v
                    is Number -> FormulaEvaluator.parseNumber(v.toString())
                    else -> parse(v.toString())
                }
            }
        }

        /** Is the sum of the values also the total of the field */
        private fun isAdditive(node: Node): Boolean = when (node) {
            is Node.Negation -> isAdditive(node.arg)
            is Node.Choice -> (node.branches.map { it.second } + listOfNotNull(node.otherwise)).all(::isAdditive)
            is Node.Call -> when {
                node.function.total != null -> false
                node.function.name in setOf("ROUND", "ABS", "COALESCE", "NULLIF", "CEIL", "FLOOR") -> isAdditive(node.args[0])
                else -> true
            }
            is Node.Binary -> when (node.op) {
                "/" -> !dependsOnData(node.right) && isAdditive(node.left)
                "+", "-" -> isAdditive(node.left) && isAdditive(node.right)
                // A price by a quantity adds up, a share by 100 does not
                "*" -> isAdditive(node.left) && isAdditive(node.right) || dependsOnData(node.left) && dependsOnData(node.right) && (isAdditive(node.left) || isAdditive(node.right))
                else -> true
            }
            else -> true
        }

        private fun dependsOnData(node: Node) = node.walk().any { it is Node.Column || it is Node.Call && it.function.scalar == null }
    }
}
