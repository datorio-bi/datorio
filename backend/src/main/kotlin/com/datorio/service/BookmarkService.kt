package com.datorio.service

import com.datorio.model.Bookmark
import com.datorio.model.dto.*
import com.datorio.repository.BookmarkRepository
import tools.jackson.databind.ObjectMapper
import tools.jackson.module.kotlin.readValue
import org.springframework.security.access.AccessDeniedException
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant

@Service
class BookmarkService(
    private val bookmarkRepo: BookmarkRepository,
    private val objectMapper: ObjectMapper
) {

    /** Who asks: rows written by earlier versions keep the hash of the user name instead of the user id. */
    class Owner(val userId: Long, username: String, val canEditReports: Boolean) {
        val ids: List<Long> = listOf(userId, username.hashCode().toLong())
    }

    @Transactional
    fun create(request: BookmarkCreateRequest, owner: Owner): BookmarkResponse {
        require(request.name.isNotBlank()) { "Bookmark name is required" }
        val bookmark = Bookmark(
            reportId = request.reportId,
            name = request.name,
            description = request.description,
            parameters = objectMapper.writeValueAsString(request.parameters),
            filters = objectMapper.writeValueAsString(request.filters),
            isShared = request.isShared,
            createdBy = owner.userId
        )
        if (request.isDefault) makeDefault(bookmark, owner)
        return toResponse(bookmarkRepo.save(bookmark))
    }

    @Transactional
    fun update(id: Long, request: BookmarkUpdateRequest, owner: Owner): BookmarkResponse {
        val bookmark = findChangeable(id, owner)
        request.name?.let { bookmark.name = it }
        request.description?.let { bookmark.description = it }
        request.parameters?.let { bookmark.parameters = objectMapper.writeValueAsString(it) }
        request.filters?.let { bookmark.filters = objectMapper.writeValueAsString(it) }
        request.isShared?.let { bookmark.isShared = it }
        if (request.isDefault ?: bookmark.isDefault) makeDefault(bookmark, owner) else bookmark.isDefault = false
        bookmark.updatedAt = Instant.now()
        return toResponse(bookmarkRepo.save(bookmark))
    }

    /** A private default is opened for its owner only, a shared one for everybody without an own default. */
    private fun makeDefault(bookmark: Bookmark, owner: Owner) {
        if (bookmark.isShared && !owner.canEditReports) {
            throw AccessDeniedException("Only a report editor may set the default view for everybody")
        }
        bookmarkRepo.findByReportIdAndIsDefaultTrue(bookmark.reportId)
            .filter { it.id != bookmark.id && it.isShared == bookmark.isShared && (it.isShared || it.createdBy in owner.ids) }
            .forEach { it.isDefault = false; bookmarkRepo.save(it) }
        bookmark.isDefault = true
    }

    fun getById(id: Long, owner: Owner): BookmarkResponse {
        val bookmark = find(id)
        if (!bookmark.isShared && bookmark.createdBy !in owner.ids) throw AccessDeniedException("No access to bookmark $id")
        return toResponse(bookmark)
    }

    fun listForReport(reportId: Long, owner: Owner): List<BookmarkResponse> =
        bookmarkRepo.findAccessibleBookmarks(reportId, owner.ids).map { toResponse(it) }

    fun getDefaultBookmark(reportId: Long, owner: Owner): BookmarkResponse? =
        bookmarkRepo.findAccessibleBookmarks(reportId, owner.ids).filter { it.isDefault }
            .minByOrNull { it.isShared }?.let { toResponse(it) }

    @Transactional
    fun delete(id: Long, owner: Owner) = bookmarkRepo.delete(findChangeable(id, owner))

    private fun find(id: Long): Bookmark =
        bookmarkRepo.findById(id).orElseThrow { NoSuchElementException("Bookmark not found: $id") }

    private fun findChangeable(id: Long, owner: Owner): Bookmark {
        val bookmark = find(id)
        val allowed = bookmark.createdBy in owner.ids || (bookmark.isShared && owner.canEditReports)
        if (!allowed) throw AccessDeniedException("Bookmark $id belongs to another user")
        return bookmark
    }

    private fun toResponse(b: Bookmark): BookmarkResponse {
        val params: Map<String, Any?> = try {
            objectMapper.readValue(b.parameters)
        } catch (_: Exception) { emptyMap() }

        val filters: Map<String, Any?> = try {
            objectMapper.readValue(b.filters)
        } catch (_: Exception) { emptyMap() }

        return BookmarkResponse(
            id = b.id, reportId = b.reportId, name = b.name,
            description = b.description, parameters = params, filters = filters,
            isDefault = b.isDefault, isShared = b.isShared,
            createdBy = b.createdBy, createdAt = b.createdAt, updatedAt = b.updatedAt
        )
    }
}
