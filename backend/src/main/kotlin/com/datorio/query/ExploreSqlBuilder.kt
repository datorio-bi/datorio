package com.datorio.query

import com.datorio.model.DataSourceType
import com.datorio.model.ModelField
import com.datorio.model.ModelRelationship
import com.datorio.model.ModelTable
import com.datorio.model.dto.ExploreFilter
import com.datorio.model.dto.ExploreSort

/** The query of the Explore page: chosen fields of a data model, joined by its relationships. */
class ExploreSqlBuilder(
    private val type: DataSourceType,
    private val tables: List<ModelTable>,
    fields: List<ModelField>,
    private val relationships: List<ModelRelationship>
) {
    private val fieldById = fields.associateBy { it.id }
    private val tableById = tables.associateBy { it.id }

    fun build(fieldIds: List<Long>, filters: List<ExploreFilter>, sorts: List<ExploreSort>, limit: Int): String {
        val selected = fieldIds.distinct().mapNotNull { fieldById[it] }
        require(selected.isNotEmpty()) { "No valid fields selected" }
        // Dimensions first, then measures, as the columns of the result
        val ordered = selected.filterNot(::isMeasure) + selected.filter(::isMeasure)
        val aliases = columnAliases(ordered)
        val grouped = ordered.any(::isMeasure)

        val used = LinkedHashSet<Long>()
        selected.forEach { used.add(it.modelTableId) }
        filters.forEach { used.add(field(it.fieldId).modelTableId) }
        sorts.forEach { used.add(field(it.fieldId).modelTableId) }
        val primary = tables.firstOrNull { it.isPrimary && it.id in used }
            ?: tableById[used.first()]
            ?: throw IllegalArgumentException("No tables found")

        val where = filters.filterNot { isMeasure(field(it.fieldId)) }
        val having = filters.filter { isMeasure(field(it.fieldId)) }

        val lines = mutableListOf<String>()
        lines += "SELECT " + ordered.joinToString(", ") { "${selectExpression(it)} AS ${quote(aliases.getValue(it.id))}" }
        lines += "FROM ${source(primary)}"
        lines += joins(primary, used)
        if (where.isNotEmpty()) lines += "WHERE " + where.joinToString(" AND ") { condition(expression(field(it.fieldId)), field(it.fieldId), it) }
        if (grouped && ordered.any { !isMeasure(it) }) {
            lines += "GROUP BY " + ordered.filterNot(::isMeasure).joinToString(", ") { expression(it) }
        }
        if (having.isNotEmpty()) lines += "HAVING " + having.joinToString(" AND ") { condition(selectExpression(field(it.fieldId)), field(it.fieldId), it) }
        if (sorts.isNotEmpty()) lines += "ORDER BY " + sorts.joinToString(", ") { sort(it, aliases, grouped) }
        lines += "LIMIT ${limit.coerceIn(1, MAX_ROWS)}"
        return lines.joinToString("\n")
    }

    private fun field(id: Long): ModelField = fieldById[id] ?: throw IllegalArgumentException("Field not found in the model: $id")

    private fun isMeasure(f: ModelField) = f.fieldRole == "MEASURE"

    private fun quote(name: String) = SqlIdentifiers.quote(type, name)

    private fun expression(f: ModelField): String = f.expression?.takeIf { it.isNotBlank() } ?: run {
        val table = tableById[f.modelTableId] ?: throw IllegalArgumentException("Table of the field ${f.label} not found")
        val column = f.columnName?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Field ${f.label} has no column")
        "${quote(table.alias)}.${quote(column)}"
    }

    private fun selectExpression(f: ModelField): String {
        if (!isMeasure(f)) return expression(f)
        val aggregation = f.aggregation?.uppercase()?.takeIf { it.isNotBlank() } ?: "SUM"
        require(aggregation in AGGREGATIONS) { "Unknown aggregation: $aggregation" }
        return if (aggregation == "COUNT_DISTINCT") "COUNT(DISTINCT ${expression(f)})" else "$aggregation(${expression(f)})"
    }

    /** Two fields may have one label: the rows are keyed by the column name, so the names must differ. */
    private fun columnAliases(fields: List<ModelField>): Map<Long, String> {
        val taken = HashSet<String>()
        return fields.associate { f ->
            var name = f.label
            if (!taken.add(name)) {
                name = "${f.label} (${tableById[f.modelTableId]?.alias})"
                var n = 2
                while (!taken.add(name)) name = "${f.label} (${n++})"
            }
            f.id to name
        }
    }

    private fun source(t: ModelTable): String {
        val alias = quote(t.alias)
        val sql = t.sqlExpression?.trim()?.trimEnd(';')?.takeIf { it.isNotEmpty() }
        if (sql == null) {
            val name = listOfNotNull(t.tableSchema?.takeIf { it.isNotBlank() }, t.tableName).joinToString(".") { quote(it) }
            return "$name AS $alias"
        }
        if (SUBQUERY.containsMatchIn(sql)) return "($sql) AS $alias"
        // ClickHouse takes FINAL after the alias only
        val final = FINAL.find(sql)
        if (type == DataSourceType.CLICKHOUSE && final != null) return "${sql.substring(0, final.range.first)} AS $alias FINAL"
        return "$sql AS $alias"
    }

    /** Joins every used table by the shortest chain of relationships, with the tables between them. */
    private fun joins(primary: ModelTable, used: Set<Long>): List<String> {
        val parent = HashMap<Long, Long>()
        val queue = ArrayDeque(listOf(primary.id))
        val order = mutableListOf(primary.id)
        while (queue.isNotEmpty()) {
            val current = queue.removeFirst()
            relationships.forEach { r ->
                val next = when (current) {
                    r.leftTableId -> r.rightTableId
                    r.rightTableId -> r.leftTableId
                    else -> return@forEach
                }
                if (next !in order && next in tableById) {
                    parent[next] = current
                    order += next
                    queue += next
                }
            }
        }
        val needed = HashSet<Long>()
        used.forEach { id ->
            require(id in order) {
                "Tables ${primary.alias} and ${tableById[id]?.alias} have no relationship: add one to the model"
            }
            var current: Long? = id
            while (current != null && needed.add(current)) current = parent[current]
        }
        return order.filter { it in needed && it != primary.id }.map { id -> join(tableById.getValue(id), parent.getValue(id)) }
    }

    /** All relationships of a pair of tables form one condition: a composite key has a relationship per column. */
    private fun join(table: ModelTable, parentId: Long): String {
        val parentTable = tableById.getValue(parentId)
        val pair = relationships.filter {
            (it.leftTableId == parentId && it.rightTableId == table.id) || (it.leftTableId == table.id && it.rightTableId == parentId)
        }
        val first = pair.first()
        val declared = first.joinType.uppercase().ifBlank { "LEFT" }
        require(declared in JOIN_TYPES) { "Unknown join type: $declared" }
        val joinType = when {
            first.leftTableId == parentId -> declared
            declared == "LEFT" -> "RIGHT"
            declared == "RIGHT" -> "LEFT"
            else -> declared
        }
        val on = pair.joinToString(" AND ") { r ->
            val (own, other) = if (r.leftTableId == parentId) r.leftColumn to r.rightColumn else r.rightColumn to r.leftColumn
            "${quote(parentTable.alias)}.${quote(own)} = ${quote(table.alias)}.${quote(other)}"
        }
        return "$joinType JOIN ${source(table)} ON $on"
    }

    private fun sort(s: ExploreSort, aliases: Map<Long, String>, grouped: Boolean): String {
        val f = field(s.fieldId)
        val direction = if (s.direction.equals("DESC", ignoreCase = true)) "DESC" else "ASC"
        aliases[f.id]?.let { return "${quote(it)} $direction" }
        require(!grouped || isMeasure(f)) { "Select the field ${f.label} to sort by it" }
        require(grouped || !isMeasure(f)) { "Select the field ${f.label} to sort by it" }
        return "${selectExpression(f)} $direction"
    }

    private fun condition(expr: String, f: ModelField, filter: ExploreFilter): String {
        val value = filter.value.orEmpty()
        val values = filter.values ?: value.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        return when (val op = filter.operator.uppercase()) {
            "EQ" -> "$expr = ${literal(value, f)}"
            "NEQ" -> "$expr <> ${literal(value, f)}"
            "GT" -> "$expr > ${literal(value, f)}"
            "GTE" -> "$expr >= ${literal(value, f)}"
            "LT" -> "$expr < ${literal(value, f)}"
            "LTE" -> "$expr <= ${literal(value, f)}"
            "LIKE" -> "$expr LIKE ${text(if ('%' in value || '_' in value) value else "%$value%")}"
            "IN" -> {
                require(values.isNotEmpty()) { "The filter by ${f.label} has no values" }
                "$expr IN (${values.joinToString(", ") { literal(it, f) }})"
            }
            "BETWEEN" -> {
                require(values.size == 2) { "The filter by ${f.label} needs two values" }
                "$expr BETWEEN ${literal(values[0], f)} AND ${literal(values[1], f)}"
            }
            "IS_NULL" -> "$expr IS NULL"
            "IS_NOT_NULL" -> "$expr IS NOT NULL"
            else -> throw IllegalArgumentException("Unknown filter operator: $op")
        }
    }

    private fun literal(value: String, f: ModelField): String =
        if ((isMeasure(f) || f.dataType == "number") && NUMBER.matches(value.trim())) value.trim() else text(value)

    private fun text(value: String): String {
        val escaped = if (type == DataSourceType.CLICKHOUSE) value.replace("\\", "\\\\") else value
        return "'" + escaped.replace("'", "''") + "'"
    }

    companion object {
        const val MAX_ROWS = 10_000
        private val AGGREGATIONS = setOf("SUM", "COUNT", "COUNT_DISTINCT", "AVG", "MIN", "MAX")
        private val JOIN_TYPES = setOf("LEFT", "RIGHT", "INNER", "FULL")
        private val SUBQUERY = Regex("^(SELECT|WITH)\\s", RegexOption.IGNORE_CASE)
        private val FINAL = Regex("\\s+FINAL$", RegexOption.IGNORE_CASE)
        private val NUMBER = Regex("-?\\d+(\\.\\d+)?")
    }
}
