package com.datorio.service

import com.datorio.model.Bookmark
import com.datorio.model.dto.BookmarkCreateRequest
import com.datorio.model.dto.BookmarkUpdateRequest
import com.datorio.repository.BookmarkRepository
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.mockito.kotlin.*
import org.springframework.security.access.AccessDeniedException
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.util.*

class BookmarkServiceTest {

    private val stored = mutableListOf<Bookmark>()
    private val repo = mock<BookmarkRepository> {
        on { findById(any()) } doAnswer { inv -> Optional.ofNullable(stored.firstOrNull { it.id == inv.getArgument<Long>(0) }) }
        on { save(any<Bookmark>()) } doAnswer { inv -> inv.getArgument<Bookmark>(0) }
        on { findByReportIdAndIsDefaultTrue(any()) } doAnswer { stored.filter { it.isDefault } }
        on { findAccessibleBookmarks(any(), any()) } doAnswer { inv ->
            val ids = inv.getArgument<Collection<Long>>(1)
            stored.filter { it.isShared || it.createdBy in ids }
        }
    }
    private val service = BookmarkService(repo, jacksonObjectMapper())
    private val ann = BookmarkService.Owner(1, "ann", canEditReports = false)
    private val editor = BookmarkService.Owner(2, "ed", canEditReports = true)

    private fun stored(id: Long, owner: Long, shared: Boolean = false, default: Boolean = false) =
        Bookmark(id = id, reportId = 9, name = "b$id", isShared = shared, isDefault = default, createdBy = owner).also { stored += it }

    @Test
    fun `a private bookmark is seen and changed by its owner only`() {
        stored(1, owner = 2)
        assertThrows<AccessDeniedException> { service.getById(1, ann) }
        assertThrows<AccessDeniedException> { service.update(1, BookmarkUpdateRequest(name = "x"), ann) }
        assertThrows<AccessDeniedException> { service.delete(1, ann) }
        assertEquals("x", service.update(1, BookmarkUpdateRequest(name = "x"), editor).name)
    }

    @Test
    fun `a shared bookmark is changed by its owner or a report editor`() {
        stored(1, owner = 3, shared = true)
        assertEquals("b1", service.getById(1, ann).name)
        assertThrows<AccessDeniedException> { service.delete(1, ann) }
        service.delete(1, editor)
        verify(repo).delete(any<Bookmark>())
    }

    @Test
    fun `an own default wins over the shared one and does not replace it`() {
        val shared = stored(1, owner = 2, shared = true, default = true)
        assertEquals(1, service.getDefaultBookmark(9, ann)!!.id)
        val own = stored(2, owner = 1)
        service.update(2, BookmarkUpdateRequest(isDefault = true), ann)
        assertTrue(own.isDefault && shared.isDefault)
        assertEquals(2, service.getDefaultBookmark(9, ann)!!.id)
        assertEquals(1, service.getDefaultBookmark(9, editor)!!.id)
    }

    @Test
    fun `only an editor sets the default view for everybody`() {
        val request = BookmarkCreateRequest(reportId = 9, name = "d", isShared = true, isDefault = true)
        assertThrows<AccessDeniedException> { service.create(request, ann) }
        val old = stored(1, owner = 2, shared = true, default = true)
        assertTrue(service.create(request, editor).isDefault)
        assertFalse(old.isDefault)
    }

    @Test
    fun `bookmarks written with the hash of the user name still belong to the user`() {
        stored(1, owner = "ann".hashCode().toLong())
        assertEquals("y", service.update(1, BookmarkUpdateRequest(name = "y"), ann).name)
    }
}
