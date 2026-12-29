package com.datorio.service

import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import org.springframework.security.core.Authentication
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneOffset

@Service
class TagService(
    private val tagRepo: TagRepository,
    private val objectTagRepo: ObjectTagRepository
) {

    // ─── Tag CRUD ───

    fun listTags(): List<TagDto> {
        val counts = usageCounts()
        return tagRepo.findAllOrdered().map { it.toDto(counts[it.id] ?: 0) }
    }

    fun searchTags(query: String): List<TagDto> {
        val counts = usageCounts()
        return tagRepo.findByNameContainingIgnoreCase(query).map { it.toDto(counts[it.id] ?: 0) }
    }

    private fun usageCounts(): Map<Long, Int> =
        objectTagRepo.countByTag().associate { (it[0] as Long) to (it[1] as Long).toInt() }

    @Transactional
    fun createTag(name: String, color: String?, userId: Long): TagDto {
        val existing = tagRepo.findByNameIgnoreCase(name.trim())
        if (existing != null) return existing.toDto(usageCounts()[existing.id] ?: 0)
        val tag = tagRepo.save(Tag(name = name.trim(), color = color, createdBy = userId))
        return tag.toDto(0)
    }

    @Transactional
    fun updateTag(tagId: Long, request: TagUpdateRequest): TagDto {
        val tag = tagRepo.findById(tagId)
            .orElseThrow { NoSuchElementException("Tag not found: $tagId") }
        request.name?.let { tag.name = it.trim() }
        request.color?.let { tag.color = it }
        return tagRepo.save(tag).toDto(usageCounts()[tagId] ?: 0)
    }

    @Transactional
    fun deleteTag(tagId: Long) {
        tagRepo.deleteById(tagId)
    }

    // ─── Tag assignments ───

    fun getObjectTags(objectType: String, objectId: Long): List<ObjectTagDto> {
        return objectTagRepo.findByObjectTypeAndObjectId(objectType, objectId)
            .map { ObjectTagDto(it.tag.id, it.tag.name, it.tag.color) }
    }

    @Transactional
    fun assignTag(tagId: Long, objectType: String, objectId: Long, userId: Long): ObjectTagDto {
        val existing = objectTagRepo.findByObjectTypeAndObjectIdAndTagId(objectType, objectId, tagId)
        if (existing != null) return ObjectTagDto(existing.tag.id, existing.tag.name, existing.tag.color)

        val tag = tagRepo.findById(tagId)
            .orElseThrow { NoSuchElementException("Tag not found: $tagId") }
        objectTagRepo.save(ObjectTag(tag = tag, objectType = objectType, objectId = objectId, taggedBy = userId))
        return ObjectTagDto(tag.id, tag.name, tag.color)
    }

    @Transactional
    fun removeTag(objectType: String, objectId: Long, tagId: Long) {
        objectTagRepo.deleteByObjectTypeAndObjectIdAndTagId(objectType, objectId, tagId)
    }

    @Transactional
    fun setObjectTags(tagIds: List<Long>, objectType: String, objectId: Long, userId: Long): List<ObjectTagDto> {
        // Only the difference: Hibernate inserts before it deletes, so writing a kept tag again would break the unique key
        val current = objectTagRepo.findByObjectTypeAndObjectId(objectType, objectId)
        objectTagRepo.deleteAll(current.filter { it.tag.id !in tagIds })
        val kept = current.map { it.tag.id }
        return tagIds.distinct().mapNotNull { tagId ->
            val tag = tagRepo.findById(tagId).orElse(null) ?: return@mapNotNull null
            if (tagId !in kept) objectTagRepo.save(ObjectTag(tag = tag, objectType = objectType, objectId = objectId, taggedBy = userId))
            ObjectTagDto(tag.id, tag.name, tag.color)
        }
    }

    private fun Tag.toDto(count: Int) = TagDto(id, name, color, count, createdAt)
}


@Service
class GlobalSearchService(
    private val reportRepo: ReportRepository,
    private val dataSourceRepository: DataSourceRepository,
    private val savedQueryRepo: SavedQueryRepository,
    private val objectTagRepo: ObjectTagRepository,
    private val reportAccess: ReportAccess
) {

    /** Only what the user may open is found: reports by their shares, the rest by the authorities. */
    fun search(request: SearchRequest, auth: Authentication): SearchResponse {
        val q = request.query.lowercase().trim()
        if (q.isBlank()) return SearchResponse(emptyList(), 0, request.query)

        val types = request.types?.map { it.uppercase() } ?: listOf("REPORT", "DATASOURCE", "QUERY")
        fun allowed(type: String, authority: String) = type in types && auth.authorities.any { it.authority == authority }

        val found = mutableListOf<SearchResult>()
        if (allowed("REPORT", "REPORT_VIEW")) {
            reportRepo.findByNameContainingIgnoreCaseOrDescriptionContainingIgnoreCase(q, q)
                .filter { reportAccess.canOpen(it.id, auth) }
                .mapTo(found) { result("REPORT", it.id, it.name, it.description, it.updatedAt.atOffset(ZoneOffset.UTC), q) }
        }
        if (allowed("DATASOURCE", "DATASOURCE_VIEW")) {
            dataSourceRepository.findByNameContainingIgnoreCaseOrDescriptionContainingIgnoreCase(q, q)
                .mapTo(found) { result("DATASOURCE", it.id, it.name, it.description, it.updatedAt, q) }
        }
        if (allowed("QUERY", "QUERY_EXECUTE")) {
            savedQueryRepo.findByNameContainingIgnoreCaseOrDescriptionContainingIgnoreCase(q, q)
                .mapTo(found) { result("QUERY", it.id, it.name, it.description, it.updatedAt, q) }
        }

        val filtered = if (request.tags.isNullOrEmpty()) found else {
            val tagged = request.tags.flatMap { objectTagRepo.findByTagId(it) }.map { it.objectType to it.objectId }.toSet()
            found.filter { (it.objectType to it.objectId) in tagged }
        }

        val page = filtered.sortedWith(compareByDescending<SearchResult> { it.relevance }.thenBy { it.name.lowercase() })
            .drop(request.offset.coerceAtLeast(0)).take(request.limit.coerceIn(1, 200))
            .map { item ->
                item.copy(tags = objectTagRepo.findByObjectTypeAndObjectId(item.objectType, item.objectId)
                    .map { ObjectTagDto(it.tag.id, it.tag.name, it.tag.color) })
            }
        return SearchResponse(page, filtered.size, request.query)
    }

    private fun result(type: String, id: Long, name: String, description: String?, updatedAt: OffsetDateTime?, q: String) =
        SearchResult(
            objectType = type, objectId = id, name = name, description = description,
            updatedAt = updatedAt, relevance = calcRelevance(name, description, q)
        )

    private fun calcRelevance(name: String, description: String?, query: String): Double {
        var score = 0.0
        val nameLower = name.lowercase()
        if (nameLower == query) score += 10.0
        else if (nameLower.startsWith(query)) score += 5.0
        else if (nameLower.contains(query)) score += 3.0
        if (description?.lowercase()?.contains(query) == true) score += 1.0
        return score
    }
}
