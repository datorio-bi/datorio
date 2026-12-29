package com.datorio.service

import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.ScriptExecutionRepository
import com.datorio.repository.ScriptRepository
import com.datorio.scripting.ScriptEngine
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import org.slf4j.LoggerFactory
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant

@Service
class ScriptService(
    private val scriptRepo: ScriptRepository,
    private val executionRepo: ScriptExecutionRepository,
    private val scriptEngine: ScriptEngine,
    private val objectMapper: ObjectMapper
) {
    private val log = LoggerFactory.getLogger(javaClass)

    // ── CRUD ──

    @Transactional
    fun create(request: ScriptCreateRequest): ScriptResponse {
        val script = Script(
            name = request.name,
            description = request.description,
            scriptType = request.scriptType,
            code = request.code,
            isLibrary = request.isLibrary,
            tags = objectMapper.writeValueAsString(request.tags),
            config = objectMapper.writeValueAsString(request.config)
        )
        return toResponse(scriptRepo.save(script))
    }

    @Transactional
    fun update(id: Long, request: ScriptUpdateRequest): ScriptResponse {
        val script = scriptRepo.findById(id)
            .orElseThrow { IllegalArgumentException("Script not found: $id") }

        request.name?.let { script.name = it }
        request.description?.let { script.description = it }
        request.scriptType?.let { script.scriptType = it }
        request.code?.let { script.code = it }
        request.isActive?.let { script.isActive = it }
        request.isLibrary?.let { script.isLibrary = it }
        request.tags?.let { script.tags = objectMapper.writeValueAsString(it) }
        request.config?.let { script.config = objectMapper.writeValueAsString(it) }
        script.updatedAt = Instant.now()

        return toResponse(scriptRepo.save(script))
    }

    fun getById(id: Long): ScriptResponse {
        val script = scriptRepo.findById(id)
            .orElseThrow { IllegalArgumentException("Script not found: $id") }
        return toResponse(script)
    }

    fun list(
        search: String? = null,
        type: ScriptType? = null,
        page: Int = 0,
        size: Int = 20
    ): PageResponse<ScriptSummaryResponse> {
        val pageable = PageRequest.of(page, size, Sort.by(Sort.Direction.DESC, "updatedAt"))

        val result = when {
            !search.isNullOrBlank() && type != null ->
                scriptRepo.searchByType(search, type, pageable)
            !search.isNullOrBlank() ->
                scriptRepo.search(search, pageable)
            type != null ->
                scriptRepo.findByScriptTypeAndIsActiveTrue(type, pageable)
            else ->
                scriptRepo.findByIsActiveTrue(pageable)
        }

        return PageResponse(
            content = result.content.map { toSummary(it) },
            totalElements = result.totalElements,
            totalPages = result.totalPages,
            page = page,
            size = size
        )
    }

    fun listLibraries(): List<ScriptSummaryResponse> {
        return scriptRepo.findByIsLibraryTrueAndIsActiveTrue().map { toSummary(it) }
    }

    @Transactional
    fun delete(id: Long) {
        val script = scriptRepo.findById(id)
            .orElseThrow { IllegalArgumentException("Script not found: $id") }
        script.isActive = false
        script.updatedAt = Instant.now()
        scriptRepo.save(script)
    }

    // ── Execution ──

    /**
     * Execute a script by ID or ad-hoc code.
     */
    @Transactional
    fun execute(request: ScriptExecuteRequest, username: String): ScriptExecuteResponse {
        val code: String
        val scriptId: Long?
        val scriptName: String?
        var savedLibraries = emptyList<Long>()

        if (request.scriptId != null) {
            val script = scriptRepo.findById(request.scriptId)
                .orElseThrow { IllegalArgumentException("Script not found: ${request.scriptId}") }
            code = script.code
            scriptId = script.id
            scriptName = script.name
            savedLibraries = librariesOf(script)
        } else if (!request.code.isNullOrBlank()) {
            code = request.code
            scriptId = null
            scriptName = "ad-hoc"
        } else {
            throw IllegalArgumentException("Either scriptId or code must be provided")
        }

        // Build data input
        val dataInput = request.input?.let {
            ScriptEngine.DataInput(
                columns = it.columns,
                rows = it.rows,
                parameters = it.parameters
            )
        }

        // Execute
        val result = scriptEngine.execute(code, dataInput, libraryCode(request.libraries ?: savedLibraries), username)

        // Log execution
        val execution = ScriptExecution(
            scriptId = scriptId,
            scriptName = scriptName,
            contextType = "ADHOC",
            status = execStatus(result),
            executionMs = result.executionMs,
            inputRows = request.input?.rows?.size,
            outputRows = result.rows?.size,
            errorMessage = result.error,
            executedBy = username
        )
        executionRepo.save(execution)

        return ScriptExecuteResponse(
            output = result.output,
            columns = result.columns,
            rows = result.rows,
            logs = result.logs,
            executionMs = result.executionMs,
            status = execStatus(result),
            error = result.error
        )
    }

    private fun execStatus(result: ScriptEngine.ExecutionResult): ScriptExecStatus = when {
        result.success -> ScriptExecStatus.SUCCESS
        result.timedOut -> ScriptExecStatus.TIMEOUT
        else -> ScriptExecStatus.ERROR
    }

    /**
     * The rows of a widget changed by its script (chartConfig.transformScriptId). A script that failed or
     * returned no rows is an error of the widget: the untouched data would look like a result.
     */
    fun transform(scriptId: Long, data: WidgetData, parameters: Map<String, Any?>, username: String): WidgetData {
        val script = scriptRepo.findById(scriptId).filter { it.isActive }
            .orElseThrow { NoSuchElementException("Transformation script not found: $scriptId") }
        val input = ScriptEngine.DataInput(data.columns, data.rows.map { row -> data.columns.map { row[it] } }, parameters)
        val result = scriptEngine.execute(script.code, input, libraryCode(librariesOf(script)), username)
        val error = result.error ?: if (result.columns == null || result.rows == null) "it returned no rows" else null
        if (error != null) {
            // Successful runs are not recorded: there is one for every opening of the report
            executionRepo.save(ScriptExecution(
                scriptId = script.id, scriptName = script.name, contextType = "WIDGET", status = execStatus(result),
                executionMs = result.executionMs, inputRows = data.rows.size, errorMessage = error, executedBy = username
            ))
            throw IllegalArgumentException("Script '${script.name}': $error")
        }
        val columns = result.columns!!
        return data.copy(
            columns = columns, rows = result.rows!!.map { columns.zip(it).toMap() }, rowCount = result.rows.size,
            executionMs = data.executionMs + result.executionMs
        )
    }

    /** Library scripts that the script is saved with. */
    private fun librariesOf(script: Script): List<Long> =
        (parseConfig(script.config)["libraries"] as? List<*>).orEmpty().mapNotNull { (it as? Number)?.toLong() }

    private fun libraryCode(ids: List<Long>): String? =
        if (ids.isEmpty()) null
        else scriptRepo.findAllById(ids).filter { it.isActive && it.isLibrary }.sortedBy { it.id }
            .joinToString("\n\n") { "// Library: ${it.name}\n${it.code}" }

    /**
     * Get execution history for a script.
     */
    fun getExecutions(scriptId: Long, page: Int = 0, size: Int = 20): List<ScriptExecutionResponse> {
        return executionRepo.findByScriptIdOrderByCreatedAtDesc(scriptId, PageRequest.of(page, size))
            .content.map { toExecResponse(it) }
    }

    /**
     * Get recent executions across all scripts.
     */
    fun getRecentExecutions(page: Int = 0, size: Int = 20): List<ScriptExecutionResponse> {
        return executionRepo.findRecent(PageRequest.of(page, size))
            .content.map { toExecResponse(it) }
    }

    // ── Mappers ──

    private fun toResponse(s: Script) = ScriptResponse(
        id = s.id, name = s.name, description = s.description,
        scriptType = s.scriptType, code = s.code,
        isActive = s.isActive, isLibrary = s.isLibrary,
        tags = parseTags(s.tags), config = parseConfig(s.config),
        createdBy = s.createdBy, updatedBy = s.updatedBy,
        createdAt = s.createdAt, updatedAt = s.updatedAt
    )

    private fun toSummary(s: Script) = ScriptSummaryResponse(
        id = s.id, name = s.name, description = s.description,
        scriptType = s.scriptType, isActive = s.isActive,
        isLibrary = s.isLibrary, tags = parseTags(s.tags),
        updatedAt = s.updatedAt
    )

    private fun toExecResponse(e: ScriptExecution) = ScriptExecutionResponse(
        id = e.id, scriptId = e.scriptId, scriptName = e.scriptName,
        contextType = e.contextType, contextId = e.contextId,
        status = e.status, executionMs = e.executionMs,
        inputRows = e.inputRows, outputRows = e.outputRows,
        errorMessage = e.errorMessage, executedBy = e.executedBy,
        createdAt = e.createdAt
    )

    private fun parseTags(json: String): List<String> = try {
        objectMapper.readValue(json)
    } catch (e: Exception) { emptyList() }

    private fun parseConfig(json: String): Map<String, Any?> = try {
        objectMapper.readValue(json)
    } catch (e: Exception) { emptyMap() }
}
