package com.datorio.service

import com.datorio.datasource.ConnectionManager
import com.datorio.model.DataSource
import com.datorio.model.DataSourceType
import com.datorio.model.dto.*
import com.datorio.query.SqlIdentifiers
import com.datorio.repository.DataSourceRepository
import com.github.benmanes.caffeine.cache.Caffeine
import org.springframework.stereotype.Service
import java.time.Duration
import java.time.OffsetDateTime

/** Tables and columns of the data sources, for the SQL editor, the data models and the imports. */
@Service
class SchemaService(
    private val dataSourceRepository: DataSourceRepository,
    private val connectionManager: ConnectionManager
) {
    private class Catalog(val tables: List<TableMetadata>, val readAt: OffsetDateTime = OffsetDateTime.now())

    private val cache = Caffeine.newBuilder()
        .expireAfterWrite(Duration.ofMinutes(15)).maximumSize(20)
        .build<Long, Catalog>()

    /**
     * The tables of the schema the data source is connected to; with [allSchemas] also of the other
     * schemas (databases) its account may read.
     */
    fun getSchema(datasourceId: Long, forceRefresh: Boolean = false, allSchemas: Boolean = false): SchemaInfoResponse {
        val ds = find(datasourceId)
        if (forceRefresh) cache.invalidate(datasourceId)
        val catalog = cache.get(datasourceId) { Catalog(connectionManager.readCatalog(ds)) }
        return SchemaInfoResponse(
            datasourceId = ds.id,
            datasourceName = ds.name,
            tables = if (allSchemas) catalog.tables else catalog.tables.filter { it.schema == defaultSchema(ds) },
            cachedAt = catalog.readAt.toString(),
            defaultSchema = defaultSchema(ds)
        )
    }

    fun getTableColumns(datasourceId: Long, tableName: String, schema: String? = null): List<ColumnMetadata> =
        getSchema(datasourceId, allSchemas = schema != null).tables
            .firstOrNull { it.name == tableName && (schema == null || it.schema == schema) }
            ?.columns
            ?: throw NoSuchElementException("Table '$tableName' not found in datasource $datasourceId")

    /** The first rows of a table. */
    fun previewTable(request: TablePreviewRequest): QueryResult {
        val ds = find(request.datasourceId)
        val name = listOfNotNull(request.schema, request.table).joinToString(".") { SqlIdentifiers.quote(ds.type, it) }
        return connectionManager.executeQuery(ds, "SELECT * FROM $name", request.limit.coerceIn(1, 500))
    }

    /** After a change of the connection settings. */
    fun invalidate(datasourceId: Long) = cache.invalidate(datasourceId)

    private fun defaultSchema(ds: DataSource): String = when (ds.type) {
        DataSourceType.POSTGRESQL -> "public"
        DataSourceType.CLICKHOUSE -> ds.databaseName.trim().ifBlank { "default" }
    }

    private fun find(id: Long): DataSource =
        dataSourceRepository.findById(id).orElseThrow { NoSuchElementException("DataSource not found: $id") }
}
