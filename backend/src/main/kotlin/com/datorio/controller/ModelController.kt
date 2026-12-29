package com.datorio.controller

import com.datorio.model.dto.*
import com.datorio.repository.UserRepository
import com.datorio.service.ModelService
import jakarta.validation.Valid
import org.springframework.http.ResponseEntity
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.security.core.userdetails.UserDetails
import org.springframework.web.bind.annotation.*
import org.springframework.security.access.prepost.PreAuthorize

@RestController
@RequestMapping("/modeling")
class ModelController(
    private val modelService: ModelService,
    private val userRepository: UserRepository
) {

    private fun getUserId(user: UserDetails): Long =
        userRepository.findByUsername(user.username)
            .orElseThrow { NoSuchElementException("User not found") }.id

    private fun canEdit(user: UserDetails) = user.authorities.any { it.authority == "REPORT_EDIT" || it.authority == "SYSTEM_ADMIN" }

    private fun requireOpen(id: Long, user: UserDetails) = modelService.requireOpen(id, getUserId(user), canEdit(user))

    // ─── Models ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/models")
    fun list(@AuthenticationPrincipal user: UserDetails): ResponseEntity<List<DataModelResponse>> =
        ResponseEntity.ok(modelService.getModels(getUserId(user), canEdit(user)))

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/models/{id}")
    fun detail(@PathVariable id: Long, @AuthenticationPrincipal user: UserDetails): ResponseEntity<DataModelDetailResponse> {
        requireOpen(id, user)
        return ResponseEntity.ok(modelService.getModelDetail(id))
    }

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/models")
    fun create(
        @Valid @RequestBody request: DataModelCreateRequest,
        @AuthenticationPrincipal user: UserDetails
    ): ResponseEntity<DataModelResponse> =
        ResponseEntity.ok(modelService.createModel(getUserId(user), request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PutMapping("/models/{id}")
    fun update(
        @PathVariable id: Long,
        @Valid @RequestBody request: DataModelUpdateRequest
    ): ResponseEntity<DataModelResponse> =
        ResponseEntity.ok(modelService.updateModel(id, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/models/{id}")
    fun delete(@PathVariable id: Long): ResponseEntity<Void> {
        modelService.deleteModel(id)
        return ResponseEntity.noContent().build()
    }

    // ─── Tables ───

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/models/{modelId}/tables")
    fun addTable(
        @PathVariable modelId: Long,
        @Valid @RequestBody request: ModelTableRequest
    ): ResponseEntity<ModelTableResponse> =
        ResponseEntity.ok(modelService.addTable(modelId, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/tables/{tableId}")
    fun removeTable(@PathVariable tableId: Long): ResponseEntity<Void> {
        modelService.removeTable(tableId)
        return ResponseEntity.noContent().build()
    }

    // ─── Fields ───

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/tables/{tableId}/fields")
    fun addField(
        @PathVariable tableId: Long,
        @Valid @RequestBody request: ModelFieldRequest
    ): ResponseEntity<ModelFieldResponse> =
        ResponseEntity.ok(modelService.addField(tableId, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PutMapping("/fields/{fieldId}")
    fun updateField(
        @PathVariable fieldId: Long,
        @Valid @RequestBody request: ModelFieldRequest
    ): ResponseEntity<ModelFieldResponse> =
        ResponseEntity.ok(modelService.updateField(fieldId, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/fields/{fieldId}")
    fun removeField(@PathVariable fieldId: Long): ResponseEntity<Void> {
        modelService.removeField(fieldId)
        return ResponseEntity.noContent().build()
    }

    // ─── Relationships ───

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/models/{modelId}/relationships")
    fun addRelationship(
        @PathVariable modelId: Long,
        @Valid @RequestBody request: ModelRelationshipRequest
    ): ResponseEntity<ModelRelationshipResponse> =
        ResponseEntity.ok(modelService.addRelationship(modelId, request))

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @DeleteMapping("/relationships/{relId}")
    fun removeRelationship(@PathVariable relId: Long): ResponseEntity<Void> {
        modelService.removeRelationship(relId)
        return ResponseEntity.noContent().build()
    }

    // ─── Export / Import ───

    @PreAuthorize("hasAuthority('REPORT_VIEW')")
    @GetMapping("/models/{id}/export")
    fun exportModel(@PathVariable id: Long, @AuthenticationPrincipal user: UserDetails): ResponseEntity<ModelExportConfig> {
        requireOpen(id, user)
        return ResponseEntity.ok(modelService.exportModel(id))
    }

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/models/import")
    fun importModel(
        @Valid @RequestBody request: ImportModelRequest,
        @AuthenticationPrincipal user: UserDetails
    ): ResponseEntity<ImportModelResult> =
        ResponseEntity.ok(modelService.importModel(getUserId(user), request))

    // ─── Auto-Import ───

    @PreAuthorize("hasAuthority('REPORT_EDIT')")
    @PostMapping("/models/{modelId}/auto-import")
    fun autoImport(
        @PathVariable modelId: Long,
        @Valid @RequestBody request: AutoImportRequest
    ): ResponseEntity<DataModelDetailResponse> =
        ResponseEntity.ok(modelService.autoImport(modelId, request))

    // ─── Explore (query via model) ───

    @PreAuthorize("hasAuthority('QUERY_EXECUTE')")
    @PostMapping("/explore")
    fun explore(
        @Valid @RequestBody request: ExploreRequest,
        @AuthenticationPrincipal user: UserDetails
    ): ResponseEntity<ExploreResponse> {
        requireOpen(request.modelId, user)
        return ResponseEntity.ok(modelService.explore(request))
    }
}
