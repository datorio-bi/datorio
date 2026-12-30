package com.datorio.service

import com.datorio.formula.*
import com.datorio.model.dto.*
import org.springframework.stereotype.Service
import tools.jackson.core.JacksonException
import tools.jackson.databind.ObjectMapper

/** Fields that a widget calculates from the rows of its query. They are kept in its settings: chartConfig.calculatedFields */
@Service
class CalculatedFieldService(private val objectMapper: ObjectMapper) {

    /**
     * The rows with the fields of the widget as their last columns. The [types] of the columns are those of the database.
     * A field with an error is an error of the widget: without the column it would look complete.
     */
    fun addTo(data: WidgetData, chartConfig: String, types: Map<String, String>, parameters: Map<String, Any?>): WidgetData {
        val fields = fieldsOf(chartConfig)
        if (fields.isEmpty()) return data
        val calculator = FieldCalculator(data.columns.map { FormulaColumn(it, types[it].orEmpty()) }, data.rows.size, { column, row -> data.rows[row][column] }, parameters)
        val results = calculator.calculate(fields)
        // The cause comes before the fields that use the broken one
        results.filter { it.error != null }.minByOrNull { it.error!!.code == "broken_field" }?.let {
            throw IllegalArgumentException("Calculated field '${it.name}': ${it.error!!.message}")
        }
        return data.copy(
            columns = data.columns + results.map { it.name },
            rows = data.rows.mapIndexed { i, row -> row + results.map { it.name to it.values!![i] } },
            fieldTotals = results.associate { it.name to it.total }
        )
    }

    /** The results of the editor: errors are part of the answer */
    fun evaluate(request: EvaluateFieldsRequest): List<EvaluatedField> {
        require(request.rows.size <= MAX_ROWS) { "At most $MAX_ROWS rows can be sent" }
        val index = request.columns.withIndex().associate { (i, column) -> column.name to i }
        val calculator = FieldCalculator(
            request.columns.map { FormulaColumn(it.name, it.type.orEmpty()) }, request.rows.size,
            { column, row -> request.rows[row].getOrNull(index.getValue(column)) }, request.parameters, request.parameters.keys
        )
        return calculator.calculate(request.fields.map { CalculatedField(it.name, it.formula) }).map { result ->
            EvaluatedField(
                result.name, result.values, result.total, result.additive, result.notes.map { FormulaNoteDto(it.code, it.sample, it.count) },
                result.error?.let { FormulaErrorDto(it.code, it.message.orEmpty(), it.args, it.from, it.to) }
            )
        }
    }

    fun functions(): List<FormulaFunctionDto> = FormulaFunctions.all.map { FormulaFunctionDto(it.name, it.group.name, it.signature, it.example) }

    private fun fieldsOf(chartConfig: String): List<CalculatedField> {
        val list = try { objectMapper.readTree(chartConfig)?.get("calculatedFields") } catch (_: JacksonException) { null }
        if (list == null || !list.isArray) return emptyList()
        return list.values().map { CalculatedField(it.path("name").asString(""), it.path("formula").asString("")) }
    }

    private companion object { const val MAX_ROWS = 10_000 }
}
