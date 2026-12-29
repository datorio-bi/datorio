package com.datorio.service

import com.datorio.datasource.ConnectionManager
import com.datorio.datasource.ColumnInfo
import com.datorio.datasource.TableInfo
import com.datorio.model.DataSource
import com.datorio.model.dto.*
import com.datorio.query.ReadOnlySql
import com.datorio.repository.DataModelRepository
import com.datorio.repository.DataSourceRepository
import com.datorio.repository.ImportSourceRepository
import com.datorio.repository.ReportWidgetRepository
import com.datorio.repository.SavedQueryRepository
import com.datorio.repository.UserRepository
import com.datorio.security.SecretCipher
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager

@Service
class DataSourceService(
    private val dataSourceRepository: DataSourceRepository,
    private val userRepository: UserRepository,
    private val connectionManager: ConnectionManager,
    private val secretCipher: SecretCipher,
    private val savedQueryRepository: SavedQueryRepository,
    private val importSourceRepository: ImportSourceRepository,
    private val modelRepository: DataModelRepository,
    private val widgetRepository: ReportWidgetRepository,
    private val schemaService: SchemaService
) {
    fun findAll(): List<DataSourceResponse> {
        return dataSourceRepository.findByIsActiveTrue().map { it.toResponse() }
    }

    fun findById(id: Long): DataSourceResponse {
        return getEntity(id).toResponse()
    }

    @Transactional
    fun create(request: DataSourceCreateRequest, username: String): DataSourceResponse {
        val user = userRepository.findByUsername(username).orElse(null)
        val ds = DataSource(
            name = request.name,
            description = request.description,
            type = request.type,
            // Trimmed: a pasted host or database name may carry a tab or a space
            host = request.host.trim(),
            port = request.port,
            databaseName = request.databaseName.trim(),
            username = request.username,
            passwordEnc = secretCipher.encrypt(request.password),
            extraParams = request.extraParams ?: emptyMap(),
            createdBy = user
        )
        return dataSourceRepository.save(ds).toResponse()
    }

    @Transactional
    fun update(id: Long, request: DataSourceCreateRequest): DataSourceResponse {
        val ds = getEntity(id)
        ds.name = request.name
        ds.description = request.description
        ds.type = request.type
        ds.host = request.host.trim()
        ds.port = request.port
        ds.databaseName = request.databaseName.trim()
        ds.username = request.username
        // The form does not show the stored password, so an empty field means "keep it"
        if (!request.password.isNullOrEmpty()) {
            ds.passwordEnc = secretCipher.encrypt(request.password)
        } else if (!secretCipher.isEncrypted(ds.passwordEnc)) {
            ds.passwordEnc = secretCipher.encrypt(ds.passwordEnc)
        }
        request.extraParams?.let { ds.extraParams = it }
        ds.updatedAt = java.time.OffsetDateTime.now()

        forgetConnection(id)
        return dataSourceRepository.save(ds).toResponse()
    }

    @Transactional
    fun delete(id: Long) {
        getEntity(id)
        // Saved queries, import sources and data models point at the data source; a foreign key error
        // would be a 500 with no explanation, so name what still uses it
        val queries = savedQueryRepository.findByDatasourceId(id).size
        val sources = importSourceRepository.findAll().count { it.datasource.id == id }
        val models = modelRepository.countByDatasourceId(id)
        val widgets = widgetRepository.countByDatasourceId(id)
        require(queries == 0 && sources == 0 && models == 0L && widgets == 0L) {
            "The data source is still used by $queries saved query(ies), $sources import source(s), $models data model(s) " +
                "and $widgets report widget(s); delete or move them first"
        }
        forgetConnection(id)
        dataSourceRepository.deleteById(id)
    }

    // After the commit: a query running before it would open a new pool with the old settings
    private fun forgetConnection(id: Long) {
        val forget = {
            connectionManager.evictPool(id)
            schemaService.invalidate(id)
        }
        if (!TransactionSynchronizationManager.isSynchronizationActive()) return forget()
        TransactionSynchronizationManager.registerSynchronization(object : TransactionSynchronization {
            override fun afterCommit() = forget()
        })
    }

    fun testConnection(id: Long): ConnectionTestResult {
        val ds = getEntity(id)
        return connectionManager.testConnection(ds)
    }

    fun executeQuery(request: QueryExecuteRequest): QueryResult {
        val ds = getEntity(request.datasourceId)
        ReadOnlySql.requireReadOnly(request.sql)
        return connectionManager.executeQuery(ds, request.sql, request.limit)
    }

    fun getSchema(id: Long): List<TableInfo> = schemaService.getSchema(id).tables.map { table ->
        TableInfo(table.name, table.type, table.columns.map { ColumnInfo(it.name, it.type, it.nullable) })
    }

    private fun getEntity(id: Long): DataSource {
        return dataSourceRepository.findById(id)
            .orElseThrow { NoSuchElementException("DataSource not found: $id") }
    }

    private fun DataSource.toResponse() = DataSourceResponse(
        id = id,
        name = name,
        description = description,
        type = type,
        host = host,
        port = port,
        databaseName = databaseName,
        username = username,
        isActive = isActive,
        createdAt = createdAt.toString()
    )
}
