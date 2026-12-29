package com.datorio.service

import com.datorio.model.*
import com.datorio.model.dto.*
import com.datorio.repository.*
import org.springframework.data.domain.PageRequest
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.core.Authentication
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.OffsetDateTime

@Service
class WorkspaceService(
    private val favoriteRepo: FavoriteRepository,
    private val recentItemRepo: RecentItemRepository,
    private val folderRepo: FolderRepository,
    private val folderItemRepo: FolderItemRepository,
    private val reportRepo: ReportRepository,
    private val reportAccess: ReportAccess
) {

    // ═══════════════════════════════════════════
    //  Favorites
    // ═══════════════════════════════════════════

    @Transactional
    fun toggleFavorite(userId: Long, objectType: String, objectId: Long): Boolean {
        val existing = favoriteRepo.findByUserIdAndObjectTypeAndObjectId(userId, objectType, objectId)
        return if (existing != null) {
            favoriteRepo.delete(existing)
            false // unfavorited
        } else {
            favoriteRepo.save(Favorite(userId = userId, objectType = objectType, objectId = objectId))
            true // favorited
        }
    }

    // Lists skip reports that were deleted or are no longer shared with the user
    fun getFavorites(userId: Long, auth: Authentication, objectType: String? = null): List<FavoriteItem> {
        val favs = if (objectType != null) {
            favoriteRepo.findByUserIdAndObjectType(userId, objectType)
        } else {
            favoriteRepo.findByUserId(userId)
        }
        val names = reportNames(favs.map { it.objectType to it.objectId }, auth)
        return favs.mapNotNull { fav ->
            val name = nameOf(fav.objectType, fav.objectId, names) ?: return@mapNotNull null
            FavoriteItem(
                id = fav.id,
                objectType = fav.objectType,
                objectId = fav.objectId,
                objectName = name,
                createdAt = fav.createdAt
            )
        }
    }

    fun isFavorite(userId: Long, objectType: String, objectId: Long): Boolean {
        return favoriteRepo.existsByUserIdAndObjectTypeAndObjectId(userId, objectType, objectId)
    }

    // ═══════════════════════════════════════════
    //  Recent Items
    // ═══════════════════════════════════════════

    @Transactional
    fun trackView(userId: Long, objectType: String, objectId: Long) {
        val existing = recentItemRepo.findByUserIdAndObjectTypeAndObjectId(userId, objectType, objectId)
        if (existing != null) {
            existing.viewedAt = OffsetDateTime.now()
            existing.viewCount += 1
            recentItemRepo.save(existing)
        } else {
            recentItemRepo.save(
                RecentItem(userId = userId, objectType = objectType, objectId = objectId)
            )
        }
    }

    fun getRecentItems(userId: Long, auth: Authentication, limit: Int = 20): List<RecentItemDto> {
        val items = recentItemRepo.findByUserIdOrderByViewedAtDesc(
            userId, PageRequest.of(0, limit.coerceIn(1, 200))
        )
        val favoriteSet = favoriteRepo.findByUserId(userId)
            .map { "${it.objectType}:${it.objectId}" }
            .toSet()

        val names = reportNames(items.map { it.objectType to it.objectId }, auth)
        return items.mapNotNull { item ->
            val name = nameOf(item.objectType, item.objectId, names) ?: return@mapNotNull null
            RecentItemDto(
                objectType = item.objectType,
                objectId = item.objectId,
                objectName = name,
                viewedAt = item.viewedAt,
                viewCount = item.viewCount,
                isFavorite = "${item.objectType}:${item.objectId}" in favoriteSet
            )
        }
    }

    // ═══════════════════════════════════════════
    //  Folders
    // ═══════════════════════════════════════════

    @Transactional
    fun createFolder(userId: Long, request: FolderCreateRequest): FolderDto {
        request.parentId?.let { getOwnedFolder(it, userId) }
        val folder = Folder(
            name = request.name,
            parentId = request.parentId,
            ownerId = userId,
            icon = request.icon,
            color = request.color
        )
        val saved = folderRepo.save(folder)
        return saved.toDto(0)
    }

    @Transactional
    fun updateFolder(folderId: Long, userId: Long, request: FolderUpdateRequest): FolderDto {
        val folder = getOwnedFolder(folderId, userId)
        request.name?.let { folder.name = it }
        if (request.moveToRoot) folder.parentId = null
        else request.parentId?.let { parentId ->
            requireNoCycle(folderId, getOwnedFolder(parentId, userId))
            folder.parentId = parentId
        }
        request.icon?.let { folder.icon = it }
        request.color?.let { folder.color = it }
        request.isShared?.let { folder.isShared = it }
        request.sortOrder?.let { folder.sortOrder = it }
        folder.updatedAt = OffsetDateTime.now()
        val saved = folderRepo.save(folder)
        val itemCount = folderItemRepo.countByFolderId(folderId).toInt()
        return saved.toDto(itemCount)
    }

    @Transactional
    fun deleteFolder(folderId: Long, userId: Long) {
        val folder = getOwnedFolder(folderId, userId)
        folderRepo.delete(folder)
    }

    private fun requireNoCycle(folderId: Long, parent: Folder) {
        val passed = mutableSetOf<Long>()
        var next: Folder? = parent
        while (next != null && passed.add(next.id)) {
            require(next.id != folderId) { "A folder cannot be moved into itself" }
            next = next.parentId?.let { folderRepo.findById(it).orElse(null) }
        }
    }

    /** The user's own folders and the ones shared by others, with everything inside them. */
    fun getFolderTree(userId: Long): List<FolderDto> {
        val visible = visibleFolders(userId)
        val byParent = visible.values.groupBy { folder -> folder.parentId?.takeIf { it in visible } }
        fun build(parentId: Long?): List<FolderDto> =
            (byParent[parentId] ?: emptyList()).sortedWith(compareBy({ it.sortOrder }, { it.name.lowercase() })).map {
                it.toDto(folderItemRepo.countByFolderId(it.id).toInt()).copy(children = build(it.id))
            }
        return build(null)
    }

    private fun visibleFolders(userId: Long): Map<Long, Folder> {
        val all = folderRepo.findAll().associateBy { it.id }
        fun pathUp(folder: Folder): Set<Folder> {
            val path = linkedSetOf(folder)
            while (true) if (!path.add(all[path.last().parentId] ?: break)) break
            return path
        }
        return all.filterValues { folder -> folder.ownerId == userId || pathUp(folder).any { it.isShared } }
    }

    fun getFolderContents(folderId: Long, userId: Long, auth: Authentication): List<FolderItemDto> {
        if (folderId !in visibleFolders(userId)) throw AccessDeniedException("No access to folder $folderId")
        val items = folderItemRepo.findByFolderIdOrderBySortOrder(folderId)
        val names = reportNames(items.map { it.objectType to it.objectId }, auth)
        return items.mapNotNull { item -> nameOf(item.objectType, item.objectId, names)?.let { item.toDto(it) } }
    }

    @Transactional
    fun addToFolder(folderId: Long, userId: Long, objectType: String, objectId: Long): FolderItemDto {
        getOwnedFolder(folderId, userId)
        val existing = folderItemRepo.findByFolderIdAndObjectTypeAndObjectId(folderId, objectType, objectId)
        if (existing != null) {
            return existing.toDto(objectName(objectType, objectId))
        }
        val item = FolderItem(
            folderId = folderId,
            objectType = objectType,
            objectId = objectId
        )
        val saved = folderItemRepo.save(item)
        return saved.toDto(objectName(objectType, objectId))
    }

    @Transactional
    fun removeFromFolder(folderId: Long, userId: Long, objectType: String, objectId: Long) {
        getOwnedFolder(folderId, userId)
        folderItemRepo.deleteByFolderIdAndObjectTypeAndObjectId(folderId, objectType, objectId)
    }

    // ═══════════════════════════════════════════
    //  Workspace Overview
    // ═══════════════════════════════════════════

    fun getOverview(userId: Long, auth: Authentication): WorkspaceOverview {
        return WorkspaceOverview(
            favorites = getFavorites(userId, auth),
            recentItems = getRecentItems(userId, auth, 10),
            folders = getFolderTree(userId)
        )
    }

    // ═══════════════════════════════════════════
    //  Helpers
    // ═══════════════════════════════════════════

    private fun reportNames(objects: List<Pair<String, Long>>, auth: Authentication): Map<Long, String> =
        reportAccess.openReportNames(objects.filter { it.first == "REPORT" }.map { it.second }, auth)

    private fun nameOf(objectType: String, objectId: Long, reportNames: Map<Long, String>): String? =
        if (objectType == "REPORT") reportNames[objectId] else "$objectType #$objectId"

    private fun objectName(objectType: String, objectId: Long): String =
        nameOf(objectType, objectId, reportRepo.findById(objectId).map { mapOf(it.id to it.name) }.orElse(emptyMap())) ?: ""

    private fun getOwnedFolder(folderId: Long, userId: Long): Folder {
        val folder = folderRepo.findById(folderId)
            .orElseThrow { NoSuchElementException("Folder not found: $folderId") }
        if (folder.ownerId != userId) throw AccessDeniedException("Folder $folderId belongs to another user")
        return folder
    }

    private fun Folder.toDto(itemCount: Int) = FolderDto(
        id = id, name = name, parentId = parentId,
        ownerId = ownerId, isShared = isShared,
        icon = icon, color = color, sortOrder = sortOrder,
        itemCount = itemCount,
        createdAt = createdAt, updatedAt = updatedAt
    )

    private fun FolderItem.toDto(objectName: String) = FolderItemDto(
        id = id, folderId = folderId,
        objectType = objectType, objectId = objectId,
        objectName = objectName,
        sortOrder = sortOrder, addedAt = addedAt
    )
}
