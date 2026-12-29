package com.datorio.service

import com.datorio.datasource.ConnectionManager
import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.query.ExploreSqlBuilder
import com.datorio.repository.*
import org.slf4j.LoggerFactory
import org.springframework.data.domain.Sort
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.sql.SQLException
import java.time.OffsetDateTime

@Service
class ModelService(
    private val modelRepo: DataModelRepository,
    private val tableRepo: ModelTableRepository,
    private val fieldRepo: ModelFieldRepository,
    private val relationshipRepo: ModelRelationshipRepository,
    private val dataSourceRepo: DataSourceRepository,
    private val connectionManager: ConnectionManager,
    private val schemaService: SchemaService
) {
    private val log = LoggerFactory.getLogger(javaClass)

    // ═══════════════════════════════════════════
    //  Data Model CRUD
    // ═══════════════════════════════════════════

    fun getModels(userId: Long, canEdit: Boolean): List<DataModelResponse> =
        (if (canEdit) modelRepo.findAll(Sort.by("name")) else modelRepo.findAccessibleByUser(userId)).map { it.toListResponse() }

    /** Editors open every model, others their own and the published ones. */
    fun requireOpen(id: Long, userId: Long, canEdit: Boolean) {
        val model = modelRepo.findById(id).orElseThrow { NoSuchElementException("Model not found: $id") }
        if (!canEdit && !model.isPublished && model.ownerId != userId) throw AccessDeniedException("No access to model $id")
    }

    fun getModelDetail(id: Long): DataModelDetailResponse {
        val model = modelRepo.findById(id)
            .orElseThrow { NoSuchElementException("Model not found: $id") }
        val tables = tableRepo.findByModelIdOrderBySortOrder(id)
        val allFields = fieldRepo.findByModelId(id)
        val fieldsByTable = allFields.groupBy { it.modelTableId }
        val relationships = relationshipRepo.findByModelId(id)
        val tableAliases = tables.associate { it.id to it.alias }
        val dsName = dataSourceRepo.findById(model.datasourceId).map { it.name }.orElse(null)

        return DataModelDetailResponse(
            id = model.id, name = model.name, description = model.description,
            datasourceId = model.datasourceId, datasourceName = dsName,
            ownerId = model.ownerId, isPublished = model.isPublished,
            tables = tables.map { t ->
                t.toResponse(fieldsByTable[t.id] ?: emptyList())
            },
            relationships = relationships.map { r ->
                r.toResponse(tableAliases[r.leftTableId], tableAliases[r.rightTableId])
            },
            createdAt = model.createdAt, updatedAt = model.updatedAt
        )
    }

    @Transactional
    fun createModel(userId: Long, req: DataModelCreateRequest): DataModelResponse {
        dataSourceRepo.findById(req.datasourceId)
            .orElseThrow { NoSuchElementException("DataSource not found: ${req.datasourceId}") }
        val model = DataModel(
            name = req.name, description = req.description,
            datasourceId = req.datasourceId, ownerId = userId
        )
        return modelRepo.save(model).toListResponse()
    }

    @Transactional
    fun updateModel(id: Long, req: DataModelUpdateRequest): DataModelResponse {
        val model = modelRepo.findById(id).orElseThrow { NoSuchElementException("Model not found: $id") }
        req.name?.let { model.name = it }
        req.description?.let { model.description = it }
        req.isPublished?.let { model.isPublished = it }
        model.updatedAt = OffsetDateTime.now()
        return modelRepo.save(model).toListResponse()
    }

    @Transactional
    fun deleteModel(id: Long) {
        modelRepo.deleteById(id)
    }

    // ═══════════════════════════════════════════
    //  Model Tables
    // ═══════════════════════════════════════════

    @Transactional
    fun addTable(modelId: Long, req: ModelTableRequest): ModelTableResponse {
        val table = ModelTable(
            modelId = modelId, tableSchema = req.tableSchema,
            tableName = req.tableName, alias = req.alias,
            label = req.label, description = req.description,
            isPrimary = req.isPrimary, sqlExpression = req.sqlExpression,
            sortOrder = req.sortOrder
        )
        val saved = tableRepo.save(table)
        return saved.toResponse(emptyList())
    }

    @Transactional
    fun removeTable(tableId: Long) {
        tableRepo.deleteById(tableId)
    }

    // ═══════════════════════════════════════════
    //  Model Fields
    // ═══════════════════════════════════════════

    @Transactional
    fun addField(tableId: Long, req: ModelFieldRequest): ModelFieldResponse {
        val table = tableRepo.findById(tableId).orElseThrow { NoSuchElementException("Table not found: $tableId") }
        val field = ModelField(
            modelTableId = tableId,
            columnName = req.columnName, fieldRole = req.fieldRole,
            label = req.label, description = req.description,
            dataType = req.dataType, aggregation = req.aggregation,
            expression = req.expression, format = req.format,
            hidden = req.hidden, sortOrder = req.sortOrder
        )
        return fieldRepo.save(field).toResponse(table.alias)
    }

    @Transactional
    fun updateField(fieldId: Long, req: ModelFieldRequest): ModelFieldResponse {
        val field = fieldRepo.findById(fieldId).orElseThrow { NoSuchElementException("Field not found: $fieldId") }
        field.columnName = req.columnName; field.fieldRole = req.fieldRole
        field.label = req.label; field.description = req.description
        field.dataType = req.dataType; field.aggregation = req.aggregation
        field.expression = req.expression; field.format = req.format
        field.hidden = req.hidden; field.sortOrder = req.sortOrder
        val saved = fieldRepo.save(field)
        val table = tableRepo.findById(saved.modelTableId).orElse(null)
        return saved.toResponse(table?.alias)
    }

    @Transactional
    fun removeField(fieldId: Long) { fieldRepo.deleteById(fieldId) }

    // ═══════════════════════════════════════════
    //  Model Relationships
    // ═══════════════════════════════════════════

    @Transactional
    fun addRelationship(modelId: Long, req: ModelRelationshipRequest): ModelRelationshipResponse {
        val rel = ModelRelationship(
            modelId = modelId,
            leftTableId = req.leftTableId, leftColumn = req.leftColumn,
            rightTableId = req.rightTableId, rightColumn = req.rightColumn,
            joinType = req.joinType, label = req.label
        )
        val saved = relationshipRepo.save(rel)
        val tables = tableRepo.findByModelIdOrderBySortOrder(modelId)
        val aliases = tables.associate { it.id to it.alias }
        return saved.toResponse(aliases[saved.leftTableId], aliases[saved.rightTableId])
    }

    @Transactional
    fun removeRelationship(relId: Long) { relationshipRepo.deleteById(relId) }

    // ═══════════════════════════════════════════
    //  Auto-Import from Schema
    // ═══════════════════════════════════════════

    @Transactional
    fun autoImport(modelId: Long, req: AutoImportRequest): DataModelDetailResponse {
        val model = modelRepo.findById(modelId).orElseThrow { NoSuchElementException("Model not found: $modelId") }
        val schema = schemaService.getSchema(model.datasourceId, allSchemas = req.tableSchema != null)

        for (tableName in req.tableNames) {
            val meta = schema.tables.firstOrNull { it.name == tableName && (req.tableSchema == null || it.schema == req.tableSchema) } ?: continue

            // Check if table already exists
            val existing = tableRepo.findByModelIdOrderBySortOrder(modelId)
            if (existing.any { it.tableName == tableName && (it.tableSchema == null || it.tableSchema == meta.schema) }) continue

            val alias = tableName.take(3).lowercase() + (existing.size + 1)
            val isFirst = existing.isEmpty()

            val table = tableRepo.save(
                ModelTable(
                    modelId = modelId, tableSchema = req.tableSchema ?: meta.schema,
                    tableName = tableName, alias = alias,
                    label = humanize(tableName), isPrimary = isFirst,
                    sortOrder = existing.size
                )
            )

            // Import columns as fields
            meta.columns.forEachIndexed { idx, col ->
                val role = guessFieldRole(col.name, col.type)
                val agg = if (role == "MEASURE") guessAggregation(col.type) else null

                fieldRepo.save(
                    ModelField(
                        modelTableId = table.id,
                        columnName = col.name, fieldRole = role,
                        label = humanize(col.name), dataType = mapDataType(col.type),
                        aggregation = agg, sortOrder = idx
                    )
                )
            }
        }

        // Auto-detect relationships (FK naming convention: <table>_id)
        if (req.detectRelationships) {
            detectRelationships(modelId)
        }

        model.updatedAt = OffsetDateTime.now()
        modelRepo.save(model)

        return getModelDetail(modelId)
    }

    private fun detectRelationships(modelId: Long) {
        val tables = tableRepo.findByModelIdOrderBySortOrder(modelId)
        val existingRels = relationshipRepo.findByModelId(modelId)

        for (table in tables) {
            val fields = fieldRepo.findByModelTableIdOrderBySortOrder(table.id)
            for (field in fields) {
                val colName = field.columnName ?: continue
                if (!colName.endsWith("_id")) continue

                // e.g. "product_id" → look for table "products" or "product"
                val refName = colName.removeSuffix("_id")
                val refTable = tables.firstOrNull {
                    it.id != table.id && (it.tableName == refName || it.tableName == "${refName}s" || it.tableName == refName.removeSuffix("s"))
                } ?: continue

                // Check not already exists
                val alreadyExists = existingRels.any {
                    (it.leftTableId == table.id && it.rightTableId == refTable.id && it.leftColumn == colName) ||
                    (it.leftTableId == refTable.id && it.rightTableId == table.id && it.rightColumn == colName)
                }
                if (alreadyExists) continue

                relationshipRepo.save(
                    ModelRelationship(
                        modelId = modelId,
                        leftTableId = table.id, leftColumn = colName,
                        rightTableId = refTable.id, rightColumn = "id",
                        joinType = "LEFT",
                        label = "${table.alias}.${colName} → ${refTable.alias}.id"
                    )
                )
            }
        }
    }

    // ═══════════════════════════════════════════
    //  Export / Import
    // ═══════════════════════════════════════════

    @Transactional(readOnly = true)
    fun exportModel(modelId: Long): ModelExportConfig {
        val model = modelRepo.findById(modelId)
            .orElseThrow { NoSuchElementException("Model not found: $modelId") }
        val tables = tableRepo.findByModelIdOrderBySortOrder(modelId)
        val allFields = fieldRepo.findByModelId(modelId)
        val fieldsByTable = allFields.groupBy { it.modelTableId }
        val relationships = relationshipRepo.findByModelId(modelId)
        val tableAliases = tables.associate { it.id to it.alias }
        val dsName = dataSourceRepo.findById(model.datasourceId).map { it.name }.orElse(null)

        return ModelExportConfig(
            name = model.name,
            description = model.description,
            datasourceName = dsName,
            config = model.config,
            tables = tables.map { t ->
                ModelTableExport(
                    tableSchema = t.tableSchema, tableName = t.tableName,
                    alias = t.alias, label = t.label, description = t.description,
                    isPrimary = t.isPrimary, sqlExpression = t.sqlExpression,
                    sortOrder = t.sortOrder,
                    fields = (fieldsByTable[t.id] ?: emptyList()).sortedBy { it.sortOrder }.map { f ->
                        ModelFieldExport(
                            columnName = f.columnName, fieldRole = f.fieldRole,
                            label = f.label, description = f.description,
                            dataType = f.dataType, aggregation = f.aggregation,
                            expression = f.expression, format = f.format,
                            hidden = f.hidden, sortOrder = f.sortOrder
                        )
                    }
                )
            },
            relationships = relationships.map { r ->
                ModelRelationshipExport(
                    leftTableAlias = tableAliases[r.leftTableId] ?: "",
                    leftColumn = r.leftColumn,
                    rightTableAlias = tableAliases[r.rightTableId] ?: "",
                    rightColumn = r.rightColumn,
                    joinType = r.joinType, label = r.label,
                    isActive = r.isActive
                )
            }
        )
    }

    @Transactional
    fun importModel(userId: Long, req: ImportModelRequest): ImportModelResult {
        val cfg = req.config
        val modelName = req.name ?: cfg.name

        dataSourceRepo.findById(req.datasourceId)
            .orElseThrow { NoSuchElementException("DataSource not found: ${req.datasourceId}") }

        val model = modelRepo.save(DataModel(
            name = modelName, description = cfg.description,
            datasourceId = req.datasourceId, ownerId = userId,
            config = cfg.config
        ))

        val aliasToTableId = mutableMapOf<String, Long>()
        var totalFields = 0

        for (t in cfg.tables) {
            val table = tableRepo.save(ModelTable(
                modelId = model.id, tableSchema = t.tableSchema,
                tableName = t.tableName, alias = t.alias,
                label = t.label, description = t.description,
                isPrimary = t.isPrimary, sqlExpression = t.sqlExpression,
                sortOrder = t.sortOrder
            ))
            aliasToTableId[t.alias] = table.id

            for (f in t.fields) {
                fieldRepo.save(ModelField(
                    modelTableId = table.id,
                    columnName = f.columnName, fieldRole = f.fieldRole,
                    label = f.label, description = f.description,
                    dataType = f.dataType, aggregation = f.aggregation,
                    expression = f.expression, format = f.format,
                    hidden = f.hidden, sortOrder = f.sortOrder
                ))
                totalFields++
            }
        }

        var relCount = 0
        for (r in cfg.relationships) {
            val leftId = aliasToTableId[r.leftTableAlias] ?: continue
            val rightId = aliasToTableId[r.rightTableAlias] ?: continue
            relationshipRepo.save(ModelRelationship(
                modelId = model.id,
                leftTableId = leftId, leftColumn = r.leftColumn,
                rightTableId = rightId, rightColumn = r.rightColumn,
                joinType = r.joinType, label = r.label,
                isActive = r.isActive
            ))
            relCount++
        }

        return ImportModelResult(
            modelId = model.id, name = modelName,
            tableCount = cfg.tables.size, fieldCount = totalFields,
            relationshipCount = relCount
        )
    }

    // ═══════════════════════════════════════════
    //  Explore: Generate SQL and Execute
    // ═══════════════════════════════════════════

    fun explore(req: ExploreRequest): ExploreResponse {
        val model = modelRepo.findById(req.modelId)
            .orElseThrow { NoSuchElementException("Model not found: ${req.modelId}") }
        val ds = dataSourceRepo.findById(model.datasourceId)
            .orElseThrow { NoSuchElementException("DataSource not found: ${model.datasourceId}") }

        // Load all model metadata
        val tables = tableRepo.findByModelIdOrderBySortOrder(req.modelId)
        val allFields = fieldRepo.findByModelId(req.modelId)
        val relationships = relationshipRepo.findByModelIdAndIsActiveTrue(req.modelId)

        val limit = req.limit.coerceIn(1, ExploreSqlBuilder.MAX_ROWS)
        val sql = ExploreSqlBuilder(ds.type, tables, allFields, relationships)
            .build(req.fieldIds, req.filters, req.sorts, limit)

        log.debug("Explore SQL:\n{}", sql)

        // Execute
        val startTime = System.currentTimeMillis()
        val result = try {
            connectionManager.executeQuery(ds, sql, limit)
        } catch (e: SQLException) {
            throw RuntimeException("Query execution failed: ${e.message}", e)
        }
        val elapsed = System.currentTimeMillis() - startTime

        val colNames = result.columns.map { it.name }
        val mappedRows = result.rows

        return ExploreResponse(
            sql = sql,
            columns = colNames,
            rows = mappedRows,
            rowCount = result.rowCount,
            executionMs = elapsed
        )
    }

    // ═══════════════════════════════════════════
    //  Helpers
    // ═══════════════════════════════════════════

    private fun guessFieldRole(colName: String, colType: String): String {
        val typeLower = colType.lowercase()
        val nameLower = colName.lowercase()
        if (nameLower.endsWith("_at") || nameLower.contains("date") || nameLower.contains("time") || typeLower.contains("date") || typeLower.contains("timestamp")) {
            return "TIME_DIMENSION"
        }
        if (nameLower == "id" || nameLower.endsWith("_id") || nameLower.endsWith("_name") || nameLower.endsWith("_code") ||
            nameLower.endsWith("_type") || nameLower == "status" || nameLower == "category" ||
            typeLower.contains("char") || typeLower.contains("text") || typeLower.contains("bool") || typeLower == "uuid") {
            return "DIMENSION"
        }
        if (typeLower.contains("int") || typeLower.contains("float") || typeLower.contains("double") ||
            typeLower.contains("decimal") || typeLower.contains("numeric") || typeLower.contains("real") ||
            typeLower.contains("money")) {
            return "MEASURE"
        }
        return "DIMENSION"
    }

    private fun guessAggregation(colType: String): String {
        return "SUM"
    }

    private fun mapDataType(dbType: String): String {
        val t = dbType.lowercase()
        return when {
            t.contains("int") || t.contains("float") || t.contains("double") || t.contains("decimal") || t.contains("numeric") -> "number"
            t.contains("bool") -> "boolean"
            t.contains("date") && !t.contains("time") -> "date"
            t.contains("timestamp") || t.contains("datetime") -> "timestamp"
            else -> "string"
        }
    }

    private fun humanize(name: String): String =
        name.replace("_", " ").replaceFirstChar { it.uppercase() }

    // ═══════════════════════════════════════════
    //  Mappers
    // ═══════════════════════════════════════════

    private fun DataModel.toListResponse(): DataModelResponse {
        val dsName = dataSourceRepo.findById(datasourceId).map { it.name }.orElse(null)
        val tCount = tableRepo.findByModelIdOrderBySortOrder(id).size
        val fCount = fieldRepo.findByModelId(id).size
        val rCount = relationshipRepo.findByModelId(id).size
        return DataModelResponse(
            id = id, name = name, description = description,
            datasourceId = datasourceId, datasourceName = dsName,
            ownerId = ownerId, isPublished = isPublished,
            tableCount = tCount, fieldCount = fCount, relationshipCount = rCount,
            createdAt = createdAt, updatedAt = updatedAt
        )
    }

    private fun ModelTable.toResponse(fields: List<ModelField>) = ModelTableResponse(
        id = id, modelId = modelId, tableSchema = tableSchema,
        tableName = tableName, alias = alias,
        label = label, description = description,
        isPrimary = isPrimary, sqlExpression = sqlExpression,
        sortOrder = sortOrder,
        fields = fields.map { it.toResponse(alias) },
        createdAt = createdAt
    )

    private fun ModelField.toResponse(tableAlias: String?) = ModelFieldResponse(
        id = id, modelTableId = modelTableId, tableAlias = tableAlias,
        columnName = columnName, fieldRole = fieldRole,
        label = label, description = description,
        dataType = dataType, aggregation = aggregation,
        expression = expression, format = format,
        hidden = hidden, sortOrder = sortOrder,
        createdAt = createdAt
    )

    private fun ModelRelationship.toResponse(leftAlias: String?, rightAlias: String?) = ModelRelationshipResponse(
        id = id, modelId = modelId,
        leftTableId = leftTableId, leftTableAlias = leftAlias, leftColumn = leftColumn,
        rightTableId = rightTableId, rightTableAlias = rightAlias, rightColumn = rightColumn,
        joinType = joinType, label = label, isActive = isActive,
        createdAt = createdAt
    )
}
